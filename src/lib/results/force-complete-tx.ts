/**
 * The transaction body of forcing a stuck round complete, `PATCH
 * /api/tournaments/[id]/rounds/[n]` `{ action: "forceComplete" }`
 * (docs/plans/arbiter-flexibility.md, Phase 1; moved out of the route in
 * docs/plans/entropy-refactoring-round-2.md, Issue 3).
 *
 * Same writers and lock as result entry: the round lock first, the open
 * games re-read under it (a result entered meanwhile is kept, not
 * overwritten). The route keeps the pre-checks, the auto-backup, the
 * transaction opener, the ROUND_STATUS_FORCED / BLOCK_OVERRIDDEN audit
 * entries, the status sync and the response.
 */
import type { KoGamesConfig } from "@/lib/knockout/round-games";
import { closeRequestsOfDecidedMatches } from "@/lib/league/postponement-apply";
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import {
  applyIndividualResults,
  applyTeamBoardResults,
  loadRoundBoardPairings,
  loadRoundPairings,
  recomputeAffectedTeamMatchScores,
  writeRoundStatus,
} from "./apply";
import {
  lockRoundForEntry,
  TEAM_RESULT_PAIRING_INCLUDE,
  type IndividualEntryRound,
  type RoundEntryRefusal,
} from "./entry";
import {
  forceCompleteBlock,
  forceCompleteMissingLineupsBlock,
  forceCompleteNeedsAck,
  forceCompleteNeedsLineupAck,
  forcedWrites,
  openIndividualGames,
  openTeamBoards,
  type ForceCompleteResult,
} from "./force-complete";
import { encounterConfigOfRound, type EncounterColumns } from "@/lib/encounter/config";
import { awaitingMatchNames } from "@/lib/league/awaiting-lineups";
import { matchAwaitsLineups } from "@/lib/league/match-decided";
import { individualRoundStatusAfterEntry, teamRoundStatusAfterEntry } from "./round-status";
import { countedBoardsOf, isStruckMatch, loadStruckTeamsOf, NO_STRUCK } from "@/lib/league/struck-matches";

/** What the forcing did, for the audit entries. */
export type ForcedRound = {
  ok: true;
  /** The round's status under the lock (before). */
  lockedStatus: RoundStatus;
  /** The round's status after the forcing (re-read; the locked one when the row is gone). */
  afterStatus: RoundStatus;
  /** The pairing ids (individual) or board pairing ids (team) that got the forced result. */
  forcedIds: string[];
  /** League mode: the matches without lineups the forcing decided as double no-shows (review finding M1); absent when none. */
  awaitingLineupMatchIds?: string[];
};

/**
 * Locks the round, re-reads its games, writes `forcedResult` to every game
 * still open and stores the round status of the type's rule. Refusals: the
 * round gone / COMPLETED under the lock, and a game open now that nobody
 * accepted to force (a result cleared meanwhile) — the FORCE_COMPLETE_ROUND
 * block, like an unacknowledged request (the route's exit rolls back).
 *
 * `round` carries its stage system (`stagePairingSystem`; null for a team
 * tournament): a knockout stage of a Swiss pipeline keeps tournament.type
 * SWISS, the round's own system decides which games are open.
 * `individualTournament` is `forceCompleteTournament(tournament)`; the
 * round-status rule reads `tournament` itself.
 */
export async function forceCompleteRoundTx(
  tx: Prisma.TransactionClient,
  input: {
    round: IndividualEntryRound;
    roundNumber: number;
    team: boolean;
    tournament: ({ type: TournamentType } & KoGamesConfig & Partial<EncounterColumns>) | null;
    individualTournament: { type: TournamentType } & KoGamesConfig;
    forcedResult: ForceCompleteResult;
    acks: ReadonlySet<string>;
    resultLabel: string;
    /** The division is in league mode (`isLineupDivision`): its matches without boards wait for their lineups. */
    lineupDivision?: boolean;
  },
): Promise<ForcedRound | RoundEntryRefusal> {
  const { round, roundNumber, team, tournament, individualTournament, forcedResult, acks, resultLabel } = input;
  // First: the round lock (src/lib/rounds/lock.ts), then the games as they
  // are under it. A result entered while this request waited is kept; a
  // result cleared meanwhile makes a game open that nobody accepted to
  // force — refused like an unacknowledged request (rolls back).
  const locked = await lockRoundForEntry(tx, round.id);
  if (!locked.ok) return locked;
  const lockedStatus = locked.status;
  const refusal = (openGames: number): RoundEntryRefusal => ({
    ok: false,
    code: "BLOCKED",
    block: forceCompleteBlock(roundNumber, openGames, resultLabel),
  });

  let forcedIds: string[];
  let awaitingLineupMatchIds: string[] = [];
  if (team) {
    const lockedTeamPairings = await tx.teamPairing.findMany({
      where: { roundId: round.id },
      include: TEAM_RESULT_PAIRING_INCLUDE,
    });
    // League WTO port, phase 5: a struck team's matches are neither open nor
    // forced (struck-matches.ts); read only when a withdrawn team plays here.
    const tournamentId = lockedTeamPairings[0]?.homeTeam.tournamentId;
    const struck = tournamentId ? await loadStruckTeamsOf(tx, tournamentId, lockedTeamPairings) : NO_STRUCK;
    forcedIds = openTeamBoards(countedBoardsOf(lockedTeamPairings, struck));
    if (forceCompleteNeedsAck(forcedIds.length, acks)) return refusal(forcedIds.length);
    // League mode: the matches still waiting for their lineups, as locked. A
    // lineup submitted meanwhile took its match out; one withdrawn meanwhile
    // puts a match in that nobody accepted — the block again (rolls back).
    const awaiting = lockedTeamPairings.filter((tp) => !isStruckMatch(tp, struck) && matchAwaitsLineups(tp, input.lineupDivision === true));
    if (forceCompleteNeedsLineupAck(awaiting.length, acks)) {
      return {
        ok: false,
        code: "BLOCKED",
        block: forceCompleteMissingLineupsBlock(
          roundNumber,
          awaiting.length,
          awaitingMatchNames(awaiting.map((tp) => ({ id: tp.id, home: tp.homeTeam.name, away: tp.awayTeam?.name ?? "" }))),
        ),
      };
    }
    awaitingLineupMatchIds = awaiting.map((tp) => tp.id);
    const writes = forcedIds.map((boardPairingId) => ({ boardPairingId, result: forcedResult }));
    await applyTeamBoardResults(tx, writes);
    await recomputeAffectedTeamMatchScores(tx, lockedTeamPairings, writes);
    const allBoardPairings = await loadRoundBoardPairings(tx, round.id, struck);
    // The accepted matches without lineups are decided by the forcing (as
    // they stand: 0–0, a double no-show), so they no longer keep the round open.
    const status = teamRoundStatusAfterEntry(lockedStatus, allBoardPairings);
    await writeRoundStatus(tx, round.id, status);
    // Team leagues: a postponement request of a match decided now is closed.
    await closeRequestsOfDecidedMatches(tx, round.id, status ?? lockedStatus);
  } else {
    const lockedGames = await loadRoundPairings(tx, round.id);
    forcedIds = openIndividualGames(lockedGames, round, individualTournament);
    if (forceCompleteNeedsAck(forcedIds.length, acks)) return refusal(forcedIds.length);
    const forced = forcedWrites(lockedGames, forcedIds, forcedResult, encounterConfigOfRound(tournament, round));
    if (!forced.ok) return { ok: false, code: "INVALID", error: forced.error };
    await applyIndividualResults(tx, forced.writes);
    const updatedPairings = await loadRoundPairings(tx, round.id);
    await writeRoundStatus(
      tx,
      round.id,
      individualRoundStatusAfterEntry({ ...round, status: lockedStatus }, tournament, updatedPairings),
    );
  }

  const after = await tx.round.findUnique({ where: { id: round.id }, select: { status: true } });
  return {
    ok: true,
    lockedStatus,
    afterStatus: after?.status ?? lockedStatus,
    forcedIds,
    ...(awaitingLineupMatchIds.length > 0 ? { awaitingLineupMatchIds } : {}),
  };
}
