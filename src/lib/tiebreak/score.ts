// src/lib/tiebreak/score.ts
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";

export type GameOutcome = "win" | "draw" | "loss";

/**
 * Single source of truth for the WIN / DRAW / LOSS → points mapping.
 *
 * Mirrors `computeTeamScore` in `src/lib/pairing/converter.ts` (which works on
 * homeScore vs awayScore directly). Use this helper whenever you've already
 * categorised a result as win / draw / loss.
 *
 * Falls back to chess-classic 1/0.5/0 when `pairingsAccordingTo` is
 * null/undefined so DWZ and other callers that don't (and shouldn't) know about
 * the points-scoring system keep working.
 */
export function pointsForOutcome(
  outcome: GameOutcome,
  pairingsAccordingTo: PairingsAccordingTo | null | undefined,
): number {
  switch (pairingsAccordingTo ?? "GAME_POINTS_1_HALF_0") {
    case "MATCH_POINTS_2_1_0":
      if (outcome === "win") return 2;
      if (outcome === "draw") return 1;
      return 0;
    case "GAME_POINTS_3_1_0":
      if (outcome === "win") return 3;
      if (outcome === "draw") return 1;
      return 0;
    case "GAME_POINTS_1_HALF_0":
    default:
      if (outcome === "win") return 1;
      if (outcome === "draw") return 0.5;
      return 0;
  }
}

/** Categorise a GameResult from white's perspective. */
function outcomeForWhite(result: GameResult): GameOutcome {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
    case "BYE":
      return "win";
    case "DRAW":
    case "DRAW_FORFEIT":
    case "HALF_POINT_BYE":
      return "draw";
    default:
      return "loss";
  }
}

/** Categorise a GameResult from black's perspective. */
function outcomeForBlack(result: GameResult): GameOutcome {
  switch (result) {
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return "win";
    case "DRAW":
    case "DRAW_FORFEIT":
    case "HALF_POINT_BYE":
      return "draw";
    default:
      return "loss";
  }
}

/**
 * Score from white's perspective.
 *
 * On the default scale equal to pairing/converter.ts `gameResultToScore`, but
 * not merged with it: the black variants differ on HALF_POINT_BYE (draw value
 * here, 0 in the converter). See src/lib/__tests__/score-equivalence.test.ts.
 *
 * The optional `pairingsAccordingTo` selects the points-scoring system:
 * - `GAME_POINTS_1_HALF_0` (default / null / undefined): 1 / 0.5 / 0
 * - `MATCH_POINTS_2_1_0`:                                 2 / 1   / 0
 * - `GAME_POINTS_3_1_0`:                                  3 / 1   / 0
 */
export function getScoreForWhite(
  result: GameResult,
  pairingsAccordingTo?: PairingsAccordingTo | null,
): number {
  return pointsForOutcome(outcomeForWhite(result), pairingsAccordingTo);
}

/**
 * Score from black's perspective. See `getScoreForWhite` for the mapping.
 * HALF_POINT_BYE gives black the draw value, unlike
 * pairing/converter.ts `gameResultToBlackScore` (0); see
 * src/lib/__tests__/score-equivalence.test.ts.
 */
export function getScoreForBlack(
  result: GameResult,
  pairingsAccordingTo?: PairingsAccordingTo | null,
): number {
  return pointsForOutcome(outcomeForBlack(result), pairingsAccordingTo);
}

/** Score for the given player color. See `getScoreForWhite` for the mapping. */
export function getPlayerScore(
  result: GameResult,
  isWhite: boolean,
  pairingsAccordingTo?: PairingsAccordingTo | null,
): number {
  return isWhite
    ? getScoreForWhite(result, pairingsAccordingTo)
    : getScoreForBlack(result, pairingsAccordingTo);
}

/**
 * True if the game was decided by forfeit, i.e. NOT played over the board.
 * Includes the forfeit draw (`DRAW_FORFEIT`, "kampfloses Remis"): it awards
 * the draw value to both players but is excluded wherever forfeits are
 * (Buchholz / SB virtual opponent, performance, DWZ, FIDE report, norms).
 */
export function isForfeit(result: GameResult): boolean {
  return (
    result === "WHITE_WIN_FORFEIT" ||
    result === "BLACK_WIN_FORFEIT" ||
    result === "DOUBLE_FORFEIT" ||
    result === "DRAW_FORFEIT"
  );
}

/**
 * True if a row with two players was not played at the board: any forfeit
 * (`isForfeit`) or a game still `NOT_PLAYED` in a closed round — the
 * remaining games of a knockout match decided early stay NOT_PLAYED
 * (`knockout/match-status.ts`). The tiebreaks treat both alike: a virtual
 * opponent for Buchholz / Sonneborn-Berger, no game for the performance,
 * opponents' ratings, games with black and the rating previews.
 */
export function isGameNotPlayed(result: GameResult): boolean {
  return isForfeit(result) || result === "NOT_PLAYED";
}

/** True if this is a non-forfeit win for the given player color */
export function isNonForfeitWin(result: GameResult, isWhite: boolean): boolean {
  if (isWhite) return result === "WHITE_WIN";
  return result === "BLACK_WIN";
}
