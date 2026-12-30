/**
 * Transaction writers for result entry
 * (docs/plans/maintainability-refactoring.md, Issue 4, steps D2/D3).
 *
 * Each writer takes the transaction client and issues exactly the statements
 * the route handlers issued inline before, in the same order and with the
 * same arguments: the routes' statement order is pinned by characterization
 * tests. No audit, no backup, no status sync — the route keeps those.
 */
import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { countOpenLeagueMatches } from "@/lib/league/awaiting-lineups";
import { loadStruckTeamsOfRound, NO_STRUCK, notStruckMatchWhere } from "@/lib/league/struck-matches";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { Prisma, type GameResult, type RoundStatus } from "@/generated/prisma/client";
import type { ResultWrite } from "./encounter-entry";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { lockRound } from "@/lib/rounds/lock";
import {
  disputeIndividualRoundStatus,
  disputeTeamRoundStatus,
  roundCompletedBy,
  type RoundStatusWrite,
} from "./round-status";
import { loadStagePairingSystem } from "./round-system";

type Tx = Prisma.TransactionClient;

/**
 * Serializes the result writers of one round. Must be the first statement of
 * every transaction that writes a game / board result of the round or derives
 * the round's status from its games (rounds PATCH results, lineup edits and
 * reopen; submission approval; dispute resolution; portal submissions and
 * confirm; colour swap).
 *
 * Why: each writer updates its own game(s) and then reads "all games of the
 * round" to decide the round status. Under Postgres' READ COMMITTED two such
 * transactions on DIFFERENT games of the same round cannot see each other's
 * uncommitted write, so both could conclude "one game still open" and leave
 * the round IN_PROGRESS with every result in (write skew; it lost the knockout
 * "Generate Next Round" button). With the round row locked first, the second
 * transaction waits until the first commits, and its later statements (each
 * taking a fresh READ COMMITTED snapshot) see the committed result.
 *
 * Lock: `FOR NO KEY UPDATE` on the single Round row — the same row lock the
 * writer's own `round.update` takes anyway, only acquired at the start of the
 * transaction instead of at its end. It blocks only other lockers/updaters of
 * that round row until commit or rollback (milliseconds: a handful of
 * statements); plain reads (MVCC) and foreign-key checks of rows inserted
 * under the round (`FOR KEY SHARE`) are not blocked. No migration.
 *
 * Returns the round's status as committed when the lock was granted (`null`
 * if the row is gone): guards and status rules inside the transaction read
 * it instead of the status read before the transaction, which a concurrent
 * writer may have changed while this one waited. The global lock order and
 * the lock itself live in `@/lib/rounds/lock` (`lockRound`).
 */
export async function lockRoundForResultWrite(tx: Tx, roundId: string): Promise<RoundStatus | null> {
  return lockRound(tx, roundId);
}

/**
 * Writes each individual result, one `pairing.update` per entry, in request
 * order. An encounter (`encounterResults` present) stores its single games
 * with the outcome.
 */
export async function applyIndividualResults(tx: Tx, results: readonly ResultWrite[]): Promise<void> {
  for (const r of results) {
    await tx.pairing.update({
      where: { id: r.pairingId },
      data:
        r.encounterResults === undefined
          ? { result: r.result }
          : { result: r.result, encounterResults: r.encounterResults ?? Prisma.DbNull },
    });
  }
}

/**
 * Writes each board result, one `boardPairing.update` per entry, in request
 * order. A cleared board (NOT_PLAYED) that carries an official score loses it
 * too (team leagues, Phase 5 review m17): an official score overlays a result
 * played, and an open board has none — the match would keep a score nobody
 * played. `withOfficialScore`: the boards (ids) that carry one as read under
 * the round lock; the write of every other board is unchanged.
 */
export async function applyTeamBoardResults(
  tx: Tx,
  boardResults: readonly { boardPairingId: string; result: GameResult }[],
  withOfficialScore: ReadonlySet<string> = new Set(),
): Promise<void> {
  for (const r of boardResults) {
    await tx.boardPairing.update({
      where: { id: r.boardPairingId },
      data: r.result === "NOT_PLAYED" && withOfficialScore.has(r.boardPairingId) ? { result: r.result, officialResult: null } : { result: r.result },
    });
  }
}

/** The boards of `pairings` that carry an official score (team leagues, Phase 5). */
export function boardsWithOfficialScore(pairings: readonly { boardPairings: readonly { id: string; officialResult?: GameResult | null }[] }[]): Set<string> {
  const ids = new Set<string>();
  for (const tp of pairings) for (const bp of tp.boardPairings) if (bp.officialResult != null) ids.add(bp.id);
  return ids;
}

/** Writes each lineup change, one `boardPairing.update` per entry, in request order. */
export async function applyLineupUpdates(
  tx: Tx,
  updates: readonly { boardPairingId: string; whitePlayerId: string; blackPlayerId: string }[],
): Promise<void> {
  for (const update of updates) {
    await tx.boardPairing.update({
      where: { id: update.boardPairingId },
      data: {
        whitePlayerId: update.whitePlayerId,
        blackPlayerId: update.blackPlayerId,
      },
    });
  }
}

/**
 * Re-reads one team pairing's boards and stores the recomputed match score
 * (`boardPairing.findMany` then `teamPairing.update`). Each board counts for
 * the side recorded on it when it was seated (`BoardPairing.whiteIsHome`);
 * the rosters are asked only for a board without one (altbach-day
 * FINDING-15: a roster change after a played board must not move its point).
 */
async function recomputeTeamMatchScore(
  tx: Tx,
  teamPairingId: string,
  homePlayerIds: ReadonlySet<string>,
  awayPlayerIds: ReadonlySet<string>,
): Promise<void> {
  const updatedBoardPairings = await tx.boardPairing.findMany({
    where: { teamPairingId },
  });

  const { homeScore, awayScore } = calculateTeamMatchScore(
    updatedBoardPairings,
    homePlayerIds,
    awayPlayerIds,
  );

  await tx.teamPairing.update({
    where: { id: teamPairingId },
    data: { homeScore, awayScore },
  });
}

/** A team pairing as the score recomputation reads it. */
export interface ScoredTeamPairing {
  id: string;
  boardPairings: readonly { id: string }[];
  homeTeam: { members: readonly { playerId: string }[] };
  awayTeam?: { members: readonly { playerId: string }[] } | null;
}

/** The current rosters of a match: the fallback for a board without a recorded side. */
function rosterSets(tp: Pick<ScoredTeamPairing, "homeTeam" | "awayTeam">): [Set<string>, Set<string>] {
  return [
    new Set(tp.homeTeam.members.map((m) => m.playerId)),
    new Set(tp.awayTeam?.members.map((m) => m.playerId) ?? []),
  ];
}

/**
 * Recomputes the match score of every team pairing that owns at least one of
 * the written boards, in order of first appearance in `boardResults`.
 */
export async function recomputeAffectedTeamMatchScores(
  tx: Tx,
  teamPairings: readonly ScoredTeamPairing[],
  boardResults: readonly { boardPairingId: string }[],
): Promise<void> {
  const affectedTeamPairingIds = new Set<string>();
  for (const r of boardResults) {
    const tp = teamPairings.find((tp) =>
      tp.boardPairings.some((bp) => bp.id === r.boardPairingId),
    );
    if (tp) affectedTeamPairingIds.add(tp.id);
  }

  for (const tpId of affectedTeamPairingIds) {
    const tp = teamPairings.find((t) => t.id === tpId)!;
    await recomputeTeamMatchScore(tx, tpId, ...rosterSets(tp));
  }
}

/**
 * All games of a round, re-read after a write (`pairing.findMany` by round).
 * Shared by the rounds PATCH and result-submission approval, whose recorded
 * query shape must stay identical.
 */
export function loadRoundPairings(tx: Tx, roundId: string) {
  return tx.pairing.findMany({
    where: { roundId },
  });
}

/**
 * All boards of a team round, re-read after a write (`boardPairing.findMany`
 * by round). Shared by the rounds PATCH team path and `applyDisputeFinalResult`.
 */
export function loadRoundBoardPairings(tx: Tx, roundId: string, struck: ReadonlySet<string> = NO_STRUCK) {
  // League WTO port, phase 5: the boards of a struck team's matches are no
  // open boards (struck-matches.ts); without a struck team the query is the
  // one it always was.
  return tx.boardPairing.findMany({
    where: { teamPairing: struck.size > 0 ? { roundId, ...notStruckMatchWhere(struck) } : { roundId } },
  });
}

/**
 * Stores the status a round-status rule decided; `null` writes nothing. Shared
 * by every writer that applies one of the round-status rules.
 */
export async function writeRoundStatus(
  tx: Tx,
  roundId: string,
  status: RoundStatusWrite,
): Promise<void> {
  if (status) {
    await tx.round.update({
      where: { id: roundId },
      data: { status },
    });
  }
}

/** Revokes every still-active highlight of a player (a disputed result changed). */
async function revokeOpenHighlights(tx: Tx, playerId: string): Promise<void> {
  await tx.highlight.updateMany({
    where: { playerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** A dispute as `applyDisputeFinalResult` reads it. */
export interface DisputeTarget {
  pairingId: string | null;
  boardPairingId: string | null;
  /** Null: a dispute a team official raised (team leagues, Phase 5) — no player's highlights to revoke. */
  raisedByPlayerId: string | null;
  boardPairing: { teamPairingId: string; officialResult?: GameResult | null; teamPairing: { roundId: string } } | null;
}

/**
 * Writes the final result of a RESOLVED dispute. The caller holds the round
 * lock: `lockRoundForResultWrite` is the first statement of the dispute
 * transaction (before the dispute row is updated), so the write serializes
 * with every other result writer of the round.
 *
 * Individual game: the result, then the raiser's highlights are revoked,
 * then the round's status (`disputeIndividualRoundStatus`): a completed round
 * left with an open game goes back to IN_PROGRESS, the dispute that decides
 * the last open game completes it.
 *
 * Team board: the result, the raiser's highlights, then the parent team
 * pairing's score and the round's status (`disputeTeamRoundStatus`) — so
 * standings, tiebreaks and public views, which read the stored scores, stay
 * correct. The team pairing is loaded again (with its boards, which are
 * then read a second time by the recomputation) and the round status is read
 * AFTER the boards: that sequence is pinned and kept.
 *
 * A dispute on neither (or on a board whose relation did not load) writes
 * nothing.
 *
 * Returns whether the write completed the round (`roundCompletedBy`).
 */
export async function applyDisputeFinalResult(
  tx: Tx,
  dispute: DisputeTarget,
  finalResult: GameResult,
): Promise<boolean> {
  if (dispute.pairingId) {
    await applyIndividualResults(tx, [{ pairingId: dispute.pairingId, result: finalResult }]);
    // Revoke any prior highlights for the affected player
    if (dispute.raisedByPlayerId) await revokeOpenHighlights(tx, dispute.raisedByPlayerId);
    return writeIndividualDisputeRoundStatus(tx, dispute.pairingId);
  } else if (dispute.boardPairingId && dispute.boardPairing) {
    await applyTeamBoardResults(
      tx,
      [{ boardPairingId: dispute.boardPairingId, result: finalResult }],
      dispute.boardPairing.officialResult != null ? new Set([dispute.boardPairingId]) : undefined,
    );
    if (dispute.raisedByPlayerId) await revokeOpenHighlights(tx, dispute.raisedByPlayerId);

    const teamPairingId = dispute.boardPairing.teamPairingId;
    const roundId = dispute.boardPairing.teamPairing.roundId;

    const tp = await tx.teamPairing.findMany({
      where: { id: teamPairingId },
      include: {
        boardPairings: true,
        homeTeam: { include: { members: { select: { playerId: true } } } },
        awayTeam: { include: { members: { select: { playerId: true } } } },
      },
    });
    const teamPairing = tp[0];
    if (teamPairing) {
      await recomputeTeamMatchScore(tx, teamPairingId, ...rosterSets(teamPairing));
    }

    const allBoardPairings = await loadRoundBoardPairings(tx, roundId);
    const round = await tx.round.findUnique({
      where: { id: roundId },
      select: { status: true, tournament: { select: { type: true, leagueLineups: true, leagueStrikeWithdrawnPercent: true } } },
    });
    // League WTO port, phase 5: a struck team's matches hold nothing open
    // (struck-matches.ts); read only in a division with a strike threshold.
    const struck = round?.tournament?.leagueStrikeWithdrawnPercent ? await loadStruckTeamsOfRound(tx, roundId) : NO_STRUCK;
    const countedBoards = struck.size > 0 ? await loadRoundBoardPairings(tx, roundId, struck) : allBoardPairings;
    // League mode (Phase 4 review finding M1; Phase 5 review M1): a match
    // still waiting for its lineups, or for the answer to / approval of a
    // disputed captain report, keeps the round open (no query outside league
    // mode). The disputes route settles the match's report after this rule
    // (`settleReportOfDispute`) and then completes the round when that was
    // the last thing open (`completeRoundAfterReport`).
    const open = await countOpenLeagueMatches(tx, roundId, round?.tournament ? isLineupDivision(round.tournament) : false, struck);
    const status = disputeTeamRoundStatus(round?.status, countedBoards, open);
    await writeRoundStatus(tx, roundId, status);
    return roundCompletedBy(round?.status, status);
  }
  return false;
}

/**
 * The round status after an individual dispute's result was written: the
 * game's round, its system (a bracket round is KO-aware), every game of it
 * re-read. Under the round lock the caller took first. Returns whether this
 * write completed the round.
 */
async function writeIndividualDisputeRoundStatus(tx: Tx, pairingId: string): Promise<boolean> {
  const game = await tx.pairing.findUnique({ where: { id: pairingId }, select: { roundId: true } });
  if (!game) return false;
  const round = await tx.round.findUnique({
    where: { id: game.roundId },
    select: {
      status: true,
      tournamentId: true,
      stageId: true,
      pairingSystem: true,
      koRoundIndex: true,
      koTiebreakStage: true,
      koBracketType: true,
      wamPhase: true,
    },
  });
  if (!round) return false;
  const tournament = await tx.tournament.findUnique({
    where: { id: round.tournamentId },
    select: { type: true, ...KO_GAMES_SELECT },
  });
  const stagePairingSystem = await loadStagePairingSystem(tx, round);
  const games = await loadRoundPairings(tx, game.roundId);
  const status = disputeIndividualRoundStatus(
    { ...round, stagePairingSystem },
    tournament,
    games,
  );
  await writeRoundStatus(tx, game.roundId, status);
  return roundCompletedBy(round.status, status);
}
