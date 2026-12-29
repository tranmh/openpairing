/**
 * The persistence sink of a team tournament import (`TeamImportInput`, see
 * `./team-import.ts`; today the SwissChess `.SWT` team files). Same contract
 * as `persistTrfImportInput` (`./persist.ts`): one transaction creates the
 * owned tournament with everything in it, then the status is reconciled, the
 * implicit stage (with its team slots) is created and the chief-arbiter
 * alias upserted — all three best-effort, the import has already succeeded.
 */
import { db } from "@/lib/db";
import type { Prisma, RoundStatus } from "@/generated/prisma/client";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { healStagesAfterRestore } from "@/lib/backup";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { plannedRound, writePlannedRows, type PlannedTeamMatch } from "@/lib/pairing/round-generation/plan";
import { teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import { createManyInChunks, newRowId } from "@/lib/row-id";
import { recommendedTiebreaksFor } from "@/lib/tiebreak/types";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import {
  createImportedTournament,
  importPlayerData,
  validateImportTournament,
  type IngestContext,
  type PersistResult,
} from "./persist";
import type { TeamImportInput, TeamImportRound } from "./team-import";

/**
 * The status a round is stored with: the app's team rule after a result
 * entry (`teamRoundStatusAfterEntry`) applied as if from PAIRED to the boards
 * that take an entry — every board both teams staff decided → COMPLETED,
 * some → IN_PROGRESS, none → PAIRED. Bye boards and boards won by forfeit (no
 * black player) need no entry and are left out: the rule would count their
 * preset result as an entered one, and a generated round with a team bye
 * starts PAIRED too.
 */
export function importedTeamRoundStatus(round: TeamImportRound): RoundStatus {
  const boards = round.matches
    .flatMap((m) => m.boards)
    .filter((b) => b.blackPairingNumber !== null)
    .map((b) => ({ result: b.result, blackPlayerId: String(b.blackPairingNumber) }));
  return teamRoundStatusAfterEntry("PAIRED", boards) ?? "PAIRED";
}

/**
 * Persist a team import as a new owned tournament: players, teams and
 * rosters (`TeamMember.boardNumber` = roster place), the rounds with their
 * team matches and boards (`writePlannedRows`; each match's stored
 * `homeScore` / `awayScore` from its boards, a bye's `boardCount ×
 * pointsForBye` as the generators write it), and the recommended tiebreaks
 * of the type. After the commit: `syncTournamentStatus`, the implicit stage
 * (`healStagesAfterRestore`: the stage and one slot per team, the rounds
 * stamped) and the chief-arbiter alias.
 */
export async function persistTeamImportInput(input: TeamImportInput, ctx: IngestContext): Promise<PersistResult> {
  const validatedTournament = validateImportTournament(input.tournament);
  const boardCount = validatedTournament.boardCount ?? 1;
  const pointsForBye = validatedTournament.pointsForBye;

  const created = await db.$transaction(
    async (tx) => {
      const tournament = await createImportedTournament(tx, validatedTournament, input.inferredStatus, ctx, {
        allBoardsSameColor: input.allBoardsSameColor,
      });

      // Players, teams and rosters in batches (ids made here so the rows
      // below can name them).
      const playerId = new Map<number, string>();
      const players = input.players.map((p) => {
        const id = newRowId();
        playerId.set(p.pairingNumber, id);
        return { id, ...importPlayerData(p), tournamentId: tournament.id };
      });
      await createManyInChunks((args) => tx.player.createMany(args), players);

      const teamId = new Map<number, string>();
      const memberIds = new Map<number, Set<string>>();
      const teams: Prisma.TeamCreateManyInput[] = [];
      const members: Prisma.TeamMemberCreateManyInput[] = [];
      for (const t of input.teams) {
        const id = newRowId();
        teamId.set(t.startingRank, id);
        teams.push({ id, name: t.name, startingRank: t.startingRank, tournamentId: tournament.id });
        const ids = t.members.map((pn) => playerId.get(pn)!);
        memberIds.set(t.startingRank, new Set(ids));
        ids.forEach((pid, i) => members.push({ teamId: id, playerId: pid, boardNumber: i + 1 }));
      }
      await createManyInChunks((args) => tx.team.createMany(args), teams);
      await createManyInChunks((args) => tx.teamMember.createMany(args), members);

      for (const r of input.rounds) {
        const round = await tx.round.create({
          data: { roundNumber: r.roundNumber, status: importedTeamRoundStatus(r), tournamentId: tournament.id },
        });
        const matches: PlannedTeamMatch[] = r.matches.map((m) => {
          const boards = m.boards.map((b) => ({
            boardNumber: b.boardNumber,
            whitePlayerId: playerId.get(b.whitePairingNumber)!,
            blackPlayerId: b.blackPairingNumber === null ? null : playerId.get(b.blackPairingNumber)!,
            result: b.result,
            whiteIsHome: b.whiteIsHome,
          }));
          const score =
            m.awayTeam === null
              ? { homeScore: boardCount * pointsForBye, awayScore: 0 }
              : calculateTeamMatchScore(boards, memberIds.get(m.homeTeam)!, memberIds.get(m.awayTeam)!);
          return {
            homeTeamId: teamId.get(m.homeTeam)!,
            awayTeamId: m.awayTeam === null ? null : teamId.get(m.awayTeam)!,
            ...score,
            boards,
          };
        });
        await writePlannedRows(tx, round.id, plannedRound(r.roundNumber, {}, [], matches));
      }

      await tx.tiebreakConfig.createMany({
        data: recommendedTiebreaksFor(validatedTournament.type).map((tiebreakType, i) => ({
          tournamentId: tournament.id,
          tiebreakType,
          priority: i + 1,
        })),
      });

      return tournament;
    },
    TOURNAMENT_WRITE_TX,
  );

  // Best-effort from here: the import has already succeeded.
  // An import is not a finish: no completion clock, no completion hook.
  const status = await syncTournamentStatus(created.id, db, { imported: true }).catch((e) => {
    console.warn("syncTournamentStatus failed after team import:", e);
    return null;
  });
  await healStagesAfterRestore({
    id: created.id,
    type: created.type,
    status: status ?? created.status,
    rounds: created.rounds,
  });

  if (validatedTournament.chiefArbiter) {
    await upsertArbiterAlias(validatedTournament.chiefArbiter).catch((e) => {
      console.warn("upsertArbiterAlias failed for team import:", e);
    });
  }

  return { id: created.id, publicSlug: created.publicSlug, warnings: input.warnings };
}
