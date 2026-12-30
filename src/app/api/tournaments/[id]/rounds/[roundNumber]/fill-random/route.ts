import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, blocked, exit, parseRoundNumber, route, validate } from "@/lib/api/route";
import { createAutoBackup, createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { isTeamTournament } from "@/lib/tournament-types";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { isStruckMatch, loadStruckTeamsOf } from "@/lib/league/struck-matches";
import { matchAwaitsLineups, matchAwaitsReport } from "@/lib/league/match-decided";
import {
  applyIndividualResults,
  applyTeamBoardResults,
  loadRoundBoardPairings,
  loadRoundPairings,
  lockRoundForResultWrite,
  recomputeAffectedTeamMatchScores,
  writeRoundStatus,
} from "@/lib/results/apply";
import { individualRoundStatusAfterEntry, teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { canSimulateRounds, fillRandomNotTestCopyBlock, isPracticeTournament } from "@/lib/test-copy";
import { fillRandomSchema } from "@/lib/validations/fill-random";
import { fillRandomResults, type RandomWrite } from "@/lib/simulation/random-results";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { fillRandomEncounters } from "@/lib/simulation/fill-encounters";
import { individualRandomGames, isBracketRound, teamRandomGames } from "@/lib/simulation/fill-round";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; roundNumber: string };

const RATED = {
  select: {
    ratingNational: true,
    ratingInternational: true,
    ratingNationalAtStart: true,
    ratingInternationalAtStart: true,
  },
} as const;

/** Results that are entered (not open, not a bye): what `overwrite` would replace. */
const ENTERED: { notIn: GameResult[] } = { notIn: ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] };

/**
 * Fill a round of a TEST COPY with random results
 * (docs/plans/arbiter-flexibility.md, Phase 6).
 *
 * The guard comes first: a tournament that is not a test copy (nor in a
 * local test app) — unless an administrator says `realTournament: true`,
 * then a backup is always taken first — answers the explained FILL_RANDOM_NOT_TEST_COPY block (class ii,
 * never overridable). It is decided from the tournament row alone, before
 * the round is looked up or the body is read, so no acknowledgement, `?ack=`,
 * `force=1`, `breakGlass` or other spelling can reach anything else.
 *
 * Then exactly the path of normal result entry (rounds PATCH): the same
 * writers (`src/lib/results/apply.ts`), the round lock first, the games re-read
 * under it (a result entered meanwhile is kept), the same round-status rule
 * per type, the tournament status synced afterwards. Only open games are
 * filled unless `overwrite`; byes never. Knockout rounds avoid level matches
 * by default (`avoidTies`). `overwrite` takes the override auto-backup first
 * and, like the PATCH, refuses (409) an override only the lock shows.
 * Audited as RESULT_ENTERED / RESULT_OVERRIDDEN with `meta.randomFill`.
 * Answers `{ seed, filled, roundNumber, status }`.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/rounds/[roundNumber]/fill-random",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, name: true, type: true, ...KO_GAMES_SELECT, isTestCopy: true, leagueLineups: true, ...ENCOUNTER_SELECT },
    });
    if (!tournament) {
      const tE = await getTranslations("apiError");
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }
    const practice = isPracticeTournament(tournament);
    if (!canSimulateRounds(tournament, session.user.role)) blocked(fillRandomNotTestCopyBlock(tournament.name), id);
    const body: unknown = (await request.json().catch(() => null)) ?? {};
    if (!practice && (body as { realTournament?: unknown }).realTournament !== true) {
      blocked(fillRandomNotTestCopyBlock(tournament.name), id);
    }

    const tApi = await getTranslations("tournamentApi");
    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      select: {
        id: true,
        status: true,
        pairingSystem: true,
        koRoundIndex: true,
        koTiebreakStage: true,
        koBracketType: true,
        wamPhase: true,
        stageId: true,
      },
    });
    if (!round) return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    if (round.status === "PENDING") {
      return NextResponse.json({ error: tApi("roundNotPaired", { roundNumber }) }, { status: 400 });
    }
    if (round.status === "COMPLETED") {
      return NextResponse.json({ error: tApi("roundAlreadyCompleted") }, { status: 400 });
    }

    const options = validate(fillRandomSchema, body, {
      ns: "common",
      key: "validationFailed",
    });
    const seed = options.seed ?? randomInt(0, 2 ** 31);
    const overwrite = options.overwrite === true;
    // The round's own system (else its stage's) decides, as in result entry.
    const roundSystem = { ...round, stagePairingSystem: await loadStagePairingSystem(db, round) };
    const bracket = isBracketRound(roundSystem, tournament.type);
    const fill = {
      seed,
      drawRate: options.drawRate,
      forfeitRate: options.forfeitRate,
      avoidTies: bracket && options.avoidTies !== false,
      stopWhenDecided: bracket && !isTeamTournament(tournament.type) && (!tournament.koPlayAllGames || round.koTiebreakStage !== null),
      overwrite,
    };
    const team = isTeamTournament(tournament.type);

    // Overrides snapshot the tournament first, as in the rounds PATCH; the
    // backup stays before the transaction.
    const enteredBefore = overwrite
      ? team
        ? await db.boardPairing.count({ where: { teamPairing: { roundId: round.id }, result: ENTERED } })
        : await db.pairing.count({ where: { roundId: round.id, result: ENTERED } })
      : 0;
    if (!practice) await createRestoreSafetyBackup(id, "RESULT_OVERRIDDEN");
    else if (enteredBefore > 0) await createAutoBackup(id, "RESULT_OVERRIDDEN", roundNumber);

    const writes = await db.$transaction(async (tx) => {
      // First: the round lock (src/lib/rounds/lock.ts), then the games as
      // they are under it.
      const lockedStatus = await lockRoundForResultWrite(tx, round.id);
      if (lockedStatus === null) exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      if (lockedStatus === "COMPLETED") {
        exit(NextResponse.json({ error: tApi("roundAlreadyCompleted") }, { status: 400 }));
      }

      let written: RandomWrite[];
      let overrides: number;
      if (team) {
        const teamPairings = await tx.teamPairing.findMany({
          where: { roundId: round.id },
          // Input order decides the seeded draws: the round's match order.
          orderBy: TEAM_MATCH_ORDER,
          include: {
            boardPairings: { include: { whitePlayer: RATED, blackPlayer: RATED } },
            homeTeam: { include: { members: { select: { playerId: true } } } },
            awayTeam: { include: { members: { select: { playerId: true } } } },
          },
        });
        // League WTO port, phase 5: a struck team's matches get no result and
        // hold the round open for nobody (struck-matches.ts).
        const struck = await loadStruckTeamsOf(tx, id, teamPairings);
        const games = teamRandomGames(
          teamPairings.filter((tp) => !isStruckMatch(tp, struck)),
          bracket,
        );
        written = fillRandomResults(games, fill);
        overrides = countOverrides(games, written);
        if (overrides > 0 && enteredBefore === 0) exit(await overrideSeenUnderLock());
        const boardResults = written.map((w) => ({ boardPairingId: w.id, result: w.result }));
        await applyTeamBoardResults(tx, boardResults);
        await recomputeAffectedTeamMatchScores(tx, teamPairings, boardResults);
        const boards = await loadRoundBoardPairings(tx, round.id, struck);
        // League mode (review finding M1): the matches still waiting for
        // their lineups get no results and keep the round open; so does a
        // captain's report waiting for its answer (Phase 5 review M1).
        const lineupDivision = isLineupDivision(tournament);
        const counted = teamPairings.filter((tp) => !isStruckMatch(tp, struck));
        const awaitingLineups = counted.filter((tp) => matchAwaitsLineups(tp, lineupDivision)).length;
        const awaitingReport = counted.filter((tp) => matchAwaitsReport(tp, lineupDivision)).length;
        await writeRoundStatus(tx, round.id, teamRoundStatusAfterEntry(lockedStatus, boards, { awaitingLineups, awaitingReport }));
      } else {
        const pairings = await tx.pairing.findMany({
          where: { roundId: round.id },
          include: { whitePlayer: RATED, blackPlayer: RATED },
        });
        const games = individualRandomGames(pairings, bracket);
        // Encounters (docs/plans/swiss-encounters.md): every single game is drawn.
        const encounter = encounterConfigOfRound(tournament, roundSystem);
        const stored = new Map(pairings.map((p) => [p.id, p.encounterResults]));
        const rowWrites = encounter
          ? fillRandomEncounters(games.map((g) => ({ ...g, encounterResults: stored.get(g.id) })), fill, encounter)
          : fillRandomResults(games, fill).map((w) => ({ pairingId: w.id, result: w.result }));
        written = rowWrites.map((w) => ({ id: w.pairingId, result: w.result }));
        overrides = countOverrides(games, written);
        if (overrides > 0 && enteredBefore === 0) exit(await overrideSeenUnderLock());
        await applyIndividualResults(tx, rowWrites);
        const updated = await loadRoundPairings(tx, round.id);
        await writeRoundStatus(
          tx,
          round.id,
          individualRoundStatusAfterEntry({ ...roundSystem, status: lockedStatus }, tournament, updated),
        );
      }

      if (written.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: overrides > 0 ? "RESULT_OVERRIDDEN" : "RESULT_ENTERED",
            entity: { type: "round", id: String(roundNumber) },
            meta: {
              roundNumber,
              count: written.length,
              overrideCount: overrides,
              ...(team ? { teamPlay: true } : {}),
              randomFill: {
                seed,
                drawRate: options.drawRate ?? null,
                forfeitRate: options.forfeitRate ?? null,
                avoidTies: fill.avoidTies,
                overwrite,
              },
            },
          },
          tx,
        );
      }
      return written;
    }, ROUND_WRITE_TX);

    // The final round's results can finish the tournament (no-op for knockout).
    await syncTournamentStatus(id);
    await syncKoTiebreaks(id, roundNumber);

    const after = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      select: { status: true },
    });
    return NextResponse.json({ seed, filled: writes.length, roundNumber, status: after?.status ?? null });
  },
);

function countOverrides(
  games: readonly { id: string; result: string }[],
  written: readonly RandomWrite[],
): number {
  const before = new Map(games.map((g) => [g.id, g.result]));
  return written.filter((w) => before.get(w.id) !== "NOT_PLAYED").length;
}

/** The rounds PATCH's 409 for an override the pre-transaction read did not see (no backup taken). */
async function overrideSeenUnderLock() {
  const tE = await getTranslations("apiError");
  return NextResponse.json({ error: tE("resultAlreadyEntered") }, { status: 409 });
}
