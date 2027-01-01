/**
 * Round-status rules applied after results change
 * (docs/plans/maintainability-refactoring.md, Issue 4, steps D1/D3).
 *
 * Five writers decide a round's status after a result write, and they have
 * never agreed with each other. Each rule below reproduces one writer exactly
 * and is deliberately NOT unified with the others (unifying them is a recorded
 * follow-up, not part of a behaviour-preserving refactor):
 *
 * - `individualRoundStatusAfterEntry` — rounds PATCH, individual results.
 *   KO-aware; promotes to IN_PROGRESS only from PAIRED; never back to PAIRED.
 * - `teamRoundStatusAfterEntry` — rounds PATCH, team results. Not KO-aware:
 *   every non-bye board decided completes the round, so a tied KO-team match
 *   completes it too.
 * - `submissionRoundStatus` — result-submission approval. Reads neither the
 *   current status nor the tournament type: all games decided -> COMPLETED,
 *   any result -> IN_PROGRESS (even over COMPLETED), none -> no write.
 * - `disputeTeamRoundStatus` — team dispute resolution. Like the team rule,
 *   plus it reopens a COMPLETED round that has an undecided board again.
 * - `disputeIndividualRoundStatus` — individual dispute resolution. The
 *   individual rule (KO-aware), plus it reopens a COMPLETED round that has an
 *   open game again: a round with an open game is not complete.
 *
 * Common to all: only a result of a game between two players starts a round
 * (PAIRED -> IN_PROGRESS); a bye row is decided from the pairing on and does
 * not count.
 *
 * Every rule returns the status to write, or `null` for "no write". The caller
 * performs the `round.update` — even when the status equals the current one,
 * because that is what the routes have always done.
 *
 * The games a rule reads must be the committed state of the whole round, so
 * every caller's transaction starts with `lockRoundForResultWrite` (apply.ts):
 * without it, two writers on different games of one round can each miss the
 * other's write and leave a fully resulted round IN_PROGRESS. A new result
 * writer takes the same lock first.
 */
import { koGamesOfRound, type KoGamesConfig } from "@/lib/knockout/round-games";
import type { GameResult, KoTiebreakStage, RoundStatus, TournamentType } from "@/generated/prisma/client";
import { hasEncounterGames } from "@/lib/encounter/games";
import { gamesForStage, summarizeKoRoundStatus } from "@/lib/knockout";
import { isBracketRound, type RoundSystemShape } from "./round-system";

/** The status a rule asks the caller to write; `null` means no write. */
export type RoundStatusWrite = Extract<RoundStatus, "COMPLETED" | "IN_PROGRESS"> | null;

/**
 * Whether a result write completed the round: its status before the write
 * (read under the round lock) was not COMPLETED and the rule's status is
 * COMPLETED. `before` null / undefined = the round row was not found. Used to
 * announce the next round of a schedule (src/lib/push/next-round.ts).
 */
export function roundCompletedBy(before: RoundStatus | null | undefined, written: RoundStatusWrite): boolean {
  return before != null && before !== "COMPLETED" && written === "COMPLETED";
}

/** A game as the KO slot classifier and the individual rule read it. */
export interface IndividualGameRow {
  result: GameResult;
  koBracketSlot: number | null;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koMatchNumber: number | null;
  gameWeight?: number | null;
  /** Encounters: the single games entered so far (an open encounter's `result` is NOT_PLAYED). */
  encounterResults?: unknown;
}

/**
 * Whether a game between two players (a black player is seated) has a
 * result. Bye rows and boards without an opponent carry their result from
 * the pairing on, so they are not "a result entered": a round with only those
 * decided has not started. An encounter counts from its first game on.
 */
function hasGameResult(
  rows: readonly { result: GameResult; blackPlayerId: string | null; encounterResults?: unknown }[],
): boolean {
  return rows.some((r) => r.blackPlayerId !== null && (r.result !== "NOT_PLAYED" || hasEncounterGames(r)));
}

/** A team board as the team rules read it. */
export interface TeamBoardRow {
  result: GameResult;
  blackPlayerId: string | null;
}

/**
 * Rounds PATCH, individual results (SWISS, ROUND_ROBIN, WAM, KNOCKOUT), and
 * force-complete / fill-random.
 *
 * A bracket round — decided by the round's own system (`isBracketRound`:
 * the bracket columns, the stamped system, the stage's, then the tournament
 * type; a knockout stage of a Swiss pipeline is one): a match is "decided early" once one side's lead exceeds the games
 * remaining — the round is COMPLETED when every bracket slot is decided or
 * tied (no slot still ongoing). Every other type: COMPLETED when every game
 * has a result. Otherwise IN_PROGRESS, but only from PAIRED and only when at
 * least one game between two players has a result (a bye does not count).
 *
 * `pairings` are the round's games AFTER the write.
 */
export function individualRoundStatusAfterEntry(
  round: { status: RoundStatus; koTiebreakStage: KoTiebreakStage | null } & RoundSystemShape,
  tournament: ({ type: TournamentType } & KoGamesConfig) | null,
  pairings: readonly IndividualGameRow[],
): RoundStatusWrite {
  let isCompleted: boolean;
  if (tournament && isBracketRound(round, tournament.type)) {
    // Tiebreak rounds use a stage-specific games count (RAPID/BLITZ=2,
    // ARMAGEDDON=1) regardless of the tournament's games per match.
    // Without this branch, a 2-game Rapid tiebreak with all results
    // entered would still be treated as "ongoing with 3 games left"
    // and stay IN_PROGRESS forever.
    const gamesPerMatchForRound = round.koTiebreakStage
      ? gamesForStage(round.koTiebreakStage)
      : koGamesOfRound(tournament, round);
    const summary = summarizeKoRoundStatus(
      pairings,
      gamesPerMatchForRound,
      { playAll: tournament.koPlayAllGames === true && !round.koTiebreakStage },
    );
    isCompleted = summary.isCompleted;
  } else {
    const hasUnplayed = pairings.some((p) => p.result === "NOT_PLAYED");
    isCompleted = !hasUnplayed;
  }
  // A round starts with the first result of a game between two players: a
  // bye carries its result from the moment the round is paired, so it alone
  // never moves PAIRED -> IN_PROGRESS.
  const hasAnyResult = hasGameResult(pairings);

  if (isCompleted) return "COMPLETED";
  if (round.status === "PAIRED" && hasAnyResult) return "IN_PROGRESS";
  return null;
}

/**
 * Team leagues: the round's matches that are open although their boards may
 * all carry a result — both read by `countOpenLeagueMatches`
 * (src/lib/league/awaiting-lineups.ts; 0 outside league mode, no query).
 *
 * - `awaitingLineups` (Phase 4 review finding M1): still waiting for their
 *   lineups (`matchAwaitsLineups`, src/lib/league/match-decided.ts). Such a
 *   match has no board rows, so the board rules alone would not see it.
 * - `awaitingReport` (Phase 5 review finding M1): a captain's entry the other
 *   side has not answered, or has disputed (`matchAwaitsReport`). A single
 *   captain's unconfirmed entry never completes a round.
 *
 * A round with either is not complete.
 */
export interface TeamRoundOpenMatches {
  awaitingLineups?: number;
  awaitingReport?: number;
}

function openCount(open: TeamRoundOpenMatches): number {
  return (open.awaitingLineups ?? 0) + (open.awaitingReport ?? 0);
}

/**
 * Rounds PATCH, team results (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM). Bye boards
 * (no black player) are ignored. Not KO-aware. A league round with a match
 * still waiting for its lineups (`open.awaitingLineups`) or for its report's
 * answer (`open.awaitingReport`) is not completed.
 *
 * `boards` are all of the round's boards AFTER the write.
 */
export function teamRoundStatusAfterEntry(
  currentStatus: RoundStatus,
  boards: readonly TeamBoardRow[],
  open: TeamRoundOpenMatches = {},
): RoundStatusWrite {
  const hasUnplayed = boards.some(
    (bp) => bp.result === "NOT_PLAYED" && bp.blackPlayerId !== null,
  );
  if (!hasUnplayed && openCount(open) === 0) return "COMPLETED";
  if (currentStatus === "PAIRED") {
    if (hasGameResult(boards)) return "IN_PROGRESS";
  }
  return null;
}

/**
 * Result-submission approval. Reads neither the current round status nor the
 * tournament type; bye games count as results like any other.
 *
 * `pairings` are the round's games AFTER the write.
 */
export function submissionRoundStatus(
  pairings: readonly { result: GameResult }[],
): RoundStatusWrite {
  const allDone = pairings.every((p) => p.result !== "NOT_PLAYED");
  const someHaveResults = pairings.some((p) => p.result !== "NOT_PLAYED");
  if (allDone) return "COMPLETED";
  if (someHaveResults) return "IN_PROGRESS";
  return null;
}

/**
 * Team dispute resolution. `currentStatus` is `undefined` when the round row
 * was not found. Bye boards (no black player) are ignored for completion. A
 * league match still waiting for its lineups (`open.awaitingLineups`) or for
 * the answer / approval of its report (`open.awaitingReport`) keeps a round
 * not completed open; in a COMPLETED round such a match was decided by forcing
 * the round (the director's decision) and does not reopen it.
 *
 * `boards` are all of the round's boards AFTER the write.
 */
export function disputeTeamRoundStatus(
  currentStatus: RoundStatus | undefined,
  boards: readonly TeamBoardRow[],
  open: TeamRoundOpenMatches = {},
): RoundStatusWrite {
  const hasUnplayed = boards.some(
    (bp) => bp.result === "NOT_PLAYED" && bp.blackPlayerId !== null,
  );
  const awaiting = currentStatus === "COMPLETED" ? 0 : openCount(open);
  if (!hasUnplayed && awaiting === 0) return "COMPLETED";
  if (currentStatus === "PAIRED") {
    return hasGameResult(boards) ? "IN_PROGRESS" : null;
  }
  if (currentStatus === "COMPLETED") {
    // A dispute resolved to NOT_PLAYED (or otherwise leaves a board
    // unplayed) on a previously-COMPLETED round reopens it, mirroring
    // the rounds route's explicit reopen action.
    return "IN_PROGRESS";
  }
  return null;
}

/**
 * Individual dispute resolution (SWISS, ROUND_ROBIN, WAM, KNOCKOUT). The
 * individual entry rule decides completion (KO-aware); on top of it a
 * COMPLETED round whose resolved result left an open game (a dispute resolved
 * to NOT_PLAYED, or a knockout match no longer decided) goes back to
 * IN_PROGRESS, like a reopened round. An already COMPLETED round that stays
 * complete is not written again.
 *
 * `pairings` are the round's games AFTER the write.
 */
export function disputeIndividualRoundStatus(
  round: { status: RoundStatus; koTiebreakStage: KoTiebreakStage | null } & RoundSystemShape,
  tournament: ({ type: TournamentType } & KoGamesConfig) | null,
  pairings: readonly IndividualGameRow[],
): RoundStatusWrite {
  const after = individualRoundStatusAfterEntry(round, tournament, pairings);
  if (after === "COMPLETED") return round.status === "COMPLETED" ? null : "COMPLETED";
  if (round.status === "COMPLETED") return "IN_PROGRESS";
  return after;
}
