/**
 * Result entry of `PATCH /api/tournaments/[id]/rounds/[roundNumber]`: the
 * transaction bodies (docs/plans/entropy-refactoring-round-2.md, Issue 3).
 *
 * Each service takes the transaction client and issues exactly the
 * statements the route issued inline before, in the same order: the round
 * lock first, then the rows it decides on as they are under the lock, the
 * writers of ./apply.ts, the round-status rule. A refusal is returned as a
 * `RoundEntryRefusal`, which the route answers (an exit inside the
 * transaction rolls back what was written). The route keeps the pre-checks,
 * the auto-backup, the transaction opener, the audit entry, the status sync
 * and the response.
 */
import type { KoGamesConfig } from "@/lib/knockout/round-games";
import { closeRequestsOfDecidedMatches } from "@/lib/league/postponement-apply";
import type { GameResult, KoTiebreakStage, Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "./ko-later-round";
import type { RecalculateRequest } from "./ko-recalculate";
import {
  applyIndividualResults,
  applyTeamBoardResults,
  boardsWithOfficialScore,
  loadRoundBoardPairings,
  loadRoundPairings,
  lockRoundForResultWrite,
  recomputeAffectedTeamMatchScores,
  writeRoundStatus,
} from "./apply";
import { encounterConfigOfRound, type EncounterColumns } from "@/lib/encounter/config";
import { planResultEntries, type ResultEntry, type ResultEntryChange } from "./encounter-entry";
import { matchAwaitsLineups, matchAwaitsReport } from "@/lib/league/match-decided";
import { isStruckMatch, loadStruckTeamsOf, struckMatchBlock } from "@/lib/league/struck-matches";
import { individualRoundStatusAfterEntry, roundCompletedBy, teamRoundStatusAfterEntry } from "./round-status";
import type { RoundSystemShape } from "./round-system";
import {
  classifyChanges,
  validateIndividualResults,
  validateTeamBoardResults,
  type ResultValidationError,
} from "./validate";

type Tx = Prisma.TransactionClient;

/**
 * Why a write under the round lock refuses; the route's answer in brackets.
 *
 * - `ROUND_GONE`: the round row is gone once the lock is granted — a
 *   concurrent deletion removed it with its games (404 roundNotFound).
 * - `ROUND_COMPLETED`: the round is COMPLETED under the lock (400
 *   roundAlreadyCompleted).
 * - `INVALID`: the validator refuses the rows as they are under the lock (400,
 *   the validator's key).
 * - `OVERRIDE_SEEN_UNDER_LOCK`: an override only the read under the lock
 *   shows — another writer entered a result on one of these games while this
 *   request waited, and the pre-transaction read classified it as a first
 *   entry, so no auto-backup was taken (409 apiError.resultAlreadyEntered).
 * - `BLOCKED`: an explained block (409, `blocked()`).
 */
export type RoundEntryRefusal =
  | { ok: false; code: "ROUND_GONE" }
  | { ok: false; code: "ROUND_COMPLETED" }
  | { ok: false; code: "INVALID"; error: ResultValidationError }
  | { ok: false; code: "OVERRIDE_SEEN_UNDER_LOCK" }
  | { ok: false; code: "BLOCKED"; block: BlockInstance };

/**
 * First statement of every PATCH transaction that writes the round's games:
 * takes the round lock (`lockRoundForResultWrite`) and answers the COMPLETED
 * guard again on the status it returns. The guard above the transaction read
 * the round before a concurrent writer could complete it; under the lock the
 * status cannot change until commit, so this check is the authoritative one.
 * Returns the locked status for the round-status rule.
 */
export async function lockRoundForEntry(
  tx: Tx,
  roundId: string,
): Promise<{ ok: true; status: RoundStatus } | RoundEntryRefusal> {
  const status = await lockRoundForResultWrite(tx, roundId);
  if (status === null) return { ok: false, code: "ROUND_GONE" };
  if (status === "COMPLETED") return { ok: false, code: "ROUND_COMPLETED" };
  return { ok: true, status };
}

/** The changes a result entry wrote, classified on the rows as locked (for the audit entry). */
export type EnteredResults = {
  ok: true;
  overrideCount: number;
  changes: ResultEntryChange[];
  /** This entry completed the round (`roundCompletedBy`): the next round of a schedule is announced. */
  completed: boolean;
};

/** The round of an individual result entry, as the route read it before the transaction. */
export type IndividualEntryRound = { id: string; koTiebreakStage: KoTiebreakStage | null } & RoundSystemShape;

/**
 * Individual tournaments (SWISS, ROUND_ROBIN, WAM, KNOCKOUT): enter or
 * override game results, under the round lock.
 *
 * `overridesBefore` is the override count of the pre-transaction read (the
 * one that decided the auto-backup). `stagePairingSystem` is the round's
 * stage system (`loadStagePairingSystem`): a knockout stage of a Swiss
 * pipeline keeps tournament.type SWISS, the round's own system decides the
 * completion rule (round-system.ts).
 */
export async function enterIndividualResultsTx(
  tx: Tx,
  input: {
    round: IndividualEntryRound;
    stagePairingSystem: string | null;
    /** With the encounter columns (`ENCOUNTER_SELECT`) where the round may hold encounters. */
    tournament: ({ type: TournamentType } & KoGamesConfig & Partial<EncounterColumns>) | null;
    results: readonly ResultEntry[];
    overridesBefore: number;
    /** Double elimination: whether the arbiter accepted that played matches are lost (KO_RESULT_RECALCULATE). */
    recalculate?: RecalculateRequest;
  },
): Promise<EnteredResults | RoundEntryRefusal> {
  const { round, stagePairingSystem, tournament, results, overridesBefore } = input;
  // First: serialize with concurrent result writers of this round, so the
  // status below is derived from committed games, and re-check the
  // COMPLETED guard on the locked status (lockRoundForEntry).
  const locked = await lockRoundForEntry(tx, round.id);
  if (!locked.ok) return locked;
  const lockedStatus = locked.status;
  // The games as they are under the lock: a concurrent writer may have
  // entered a result on one of them (or a regenerate replaced them) while
  // this PATCH waited. Validation, classification and the audit decide on
  // these; an override the read above did not see answers 409.
  const lockedGames = await tx.pairing.findMany({
    where: { roundId: round.id, id: { in: results.map((r) => r.pairingId) } },
  });
  const lockedResultError = validateIndividualResults(lockedGames, results);
  if (lockedResultError) return { ok: false, code: "INVALID", error: lockedResultError };
  // An encounter's single game is entered into the games as locked, so two
  // devices entering different games of it both count.
  const planned = planResultEntries(lockedGames, results, encounterConfigOfRound(tournament, { ...round, stagePairingSystem }));
  if (!planned.ok) return { ok: false, code: "INVALID", error: planned.error };
  const { writes, ...lockedChanges } = planned;
  if (lockedChanges.overrideCount > 0 && overridesBefore === 0) {
    return { ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" };
  }
  // A changed result may give a decided knockout match another winner
  // after a later round was paired from it (FINDING-05): refused, rolled back.
  const koSnapshot = lockedChanges.overrideCount > 0 ? await snapshotKoOutcome(tx, round.id) : null;
  await applyIndividualResults(tx, writes);
  const koBlock = await koOutcomeChangeBlock(tx, koSnapshot, input.recalculate);
  if (koBlock) return { ok: false, code: "BLOCKED", block: koBlock };

  // Re-fetch pairings to see current state after updates; the status rule
  // is KO-aware (see individualRoundStatusAfterEntry) and reads the status
  // as locked, not as read before the transaction.
  const updatedPairings = await loadRoundPairings(tx, round.id);
  const status = individualRoundStatusAfterEntry({ ...round, stagePairingSystem, status: lockedStatus }, tournament, updatedPairings);
  await writeRoundStatus(tx, round.id, status);
  return { ...lockedChanges, completed: roundCompletedBy(lockedStatus, status) };
}

/**
 * Team pairings with boards and rosters, as the result and lineup validators
 * and the score recomputation read them (the rosters only for a board without
 * a recorded side, `BoardPairing.whiteIsHome`).
 */
export const TEAM_RESULT_PAIRING_INCLUDE = {
  boardPairings: true,
  homeTeam: { include: { members: { select: { playerId: true } } } },
  awayTeam: { include: { members: { select: { playerId: true } } } },
} as const satisfies Prisma.TeamPairingInclude;

/**
 * The lineup edit's read: the result entry's, with each board's online game
 * (a started game locks its board's lineup like a result, `validateLineupUpdates`).
 */
export const LINEUP_PAIRING_INCLUDE = {
  ...TEAM_RESULT_PAIRING_INCLUDE,
  boardPairings: { include: { onlineGame: { select: { status: true } } } },
} as const satisfies Prisma.TeamPairingInclude;

/**
 * Team tournaments: enter or override board results, under the round lock.
 * `overridesBefore` is the override count of the pre-transaction read (the
 * one that decided the auto-backup).
 */
export async function enterTeamResultsTx(
  tx: Tx,
  input: {
    roundId: string;
    boardResults: readonly { boardPairingId: string; result: GameResult }[];
    overridesBefore: number;
    /**
     * The division is in league mode (`isLineupDivision`): a match without
     * boards waits for its lineups and keeps the round open (review finding M1).
     */
    lineupDivision?: boolean;
    /**
     * League mode, Phase 5 review M1: the report status the caller writes on
     * the matches of the written boards after this entry — `ENTERED` for a
     * captain's entry (the match waits for the other side's answer and keeps
     * the round open; `CONFIRMED` for a captain's entry standing by rule in a
     * DIRECT division — league WTO port, phase 4: it holds nothing), absent for the director's own entry (it approves a
     * complete match or reopens it: either way it waits for nobody). The
     * other matches of the round are counted as locked (`matchAwaitsReport`).
     */
    writtenMatchesReport?: "ENTERED" | "CONFIRMED";
  },
): Promise<EnteredResults | RoundEntryRefusal> {
  const { roundId, boardResults, overridesBefore } = input;
  // First: serialize with concurrent result writers of this round, so the
  // status below is derived from committed boards, and re-check the
  // COMPLETED guard on the locked status (lockRoundForEntry).
  const locked = await lockRoundForEntry(tx, roundId);
  if (!locked.ok) return locked;
  const lockedStatus = locked.status;
  // The boards as they are under the lock: a concurrent writer may have
  // entered a result on one of them (or a regenerate replaced them) while
  // this PATCH waited. Validation, classification and the audit decide on
  // these; an override the read above did not see answers 409.
  const lockedTeamPairings = await tx.teamPairing.findMany({
    where: { roundId },
    include: TEAM_RESULT_PAIRING_INCLUDE,
  });
  const lockedBoardResultError = validateTeamBoardResults(lockedTeamPairings, boardResults);
  if (lockedBoardResultError) return { ok: false, code: "INVALID", error: lockedBoardResultError };
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's matches take
  // no result and hold the round open for nobody. Read only when a withdrawn
  // team plays in this round.
  const tournamentId = lockedTeamPairings[0]?.homeTeam.tournamentId;
  const struck = tournamentId ? await loadStruckTeamsOf(tx, tournamentId, lockedTeamPairings) : new Set<string>();
  const writtenIds = new Set(boardResults.map((r) => r.boardPairingId));
  const struckWrite = lockedTeamPairings.find((tp) => isStruckMatch(tp, struck) && tp.boardPairings.some((bp) => writtenIds.has(bp.id)));
  if (struckWrite) {
    return { ok: false, code: "BLOCKED", block: struckMatchBlock({ home: struckWrite.homeTeam.name, away: struckWrite.awayTeam?.name ?? "" }) };
  }
  const lockedChanges = classifyChanges(
    new Map(lockedTeamPairings.flatMap((tp) => tp.boardPairings.map((bp) => [bp.id, bp.result] as const))),
    boardResults.map((r) => ({ id: r.boardPairingId, result: r.result })),
  );
  if (lockedChanges.overrideCount > 0 && overridesBefore === 0) {
    return { ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" };
  }
  // A changed board result may give a decided knockout match another
  // winner after a later round was paired from it (FINDING-05).
  const koSnapshot = lockedChanges.overrideCount > 0 ? await snapshotKoOutcome(tx, roundId) : null;
  await applyTeamBoardResults(tx, boardResults, boardsWithOfficialScore(lockedTeamPairings));
  await recomputeAffectedTeamMatchScores(tx, lockedTeamPairings, boardResults);
  const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
  if (koBlock) return { ok: false, code: "BLOCKED", block: koBlock };

  const allBoardPairings = await loadRoundBoardPairings(tx, roundId, struck);
  // A result write never adds or removes boards: the matches as locked tell
  // which wait for their lineups (league mode only), and — with the report
  // status this entry leads to on its own matches — which wait for the
  // answer to a captain's report (Phase 5 review M1).
  const lineupDivision = input.lineupDivision === true;
  const counted = lockedTeamPairings.filter((tp) => !isStruckMatch(tp, struck));
  const awaitingLineups = counted.filter((tp) => matchAwaitsLineups(tp, lineupDivision)).length;
  const awaitingReport = lineupDivision
    ? counted.filter((tp) => {
        const written = tp.boardPairings.some((bp) => writtenIds.has(bp.id));
        return matchAwaitsReport(written ? { awayTeamId: tp.awayTeamId, reportStatus: input.writtenMatchesReport ?? "APPROVED" } : tp, true);
      }).length
    : 0;
  const status = teamRoundStatusAfterEntry(
    lockedStatus,
    allBoardPairings,
    lineupDivision ? { awaitingLineups, awaitingReport } : { awaitingLineups },
  );
  await writeRoundStatus(tx, roundId, status);
  // Team leagues: a postponement request of a match decided now is closed.
  await closeRequestsOfDecidedMatches(tx, roundId, status ?? lockedStatus);
  return { ok: true, ...lockedChanges, completed: roundCompletedBy(lockedStatus, status) };
}
