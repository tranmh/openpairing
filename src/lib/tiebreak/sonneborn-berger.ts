import { sonnebornBergerContributions } from "./unplayed-rounds";
import type { TournamentContext } from "./types";

/**
 * Sonneborn-Berger (FIDE C.07 art. 9.1): for each round, the opponent's final
 * score × the points scored against them (the tournament's scale: a win is
 * 1, 2 or 3 points).
 *
 * Unplayed rounds follow FIDE C.07 art. 15 / 16 (`unplayed-rounds.ts`): in a
 * Swiss round an unplayed round is a game against a dummy whose score is the
 * player's own (capped by the scheduled opponent's score for a forfeit, by
 * draw × rounds otherwise), with the result the points awarded — a full-point
 * bye or forfeit win counts as a win, a half-point bye as a draw, a zero-point
 * bye or forfeit loss as a loss (0); opponents' scores are read with a
 * requested bye in the final rounds as a draw. In a round of a schedule
 * (round robin) a forfeit counts as the game it was scheduled as, and the
 * bye of an odd round robin adds nothing.
 */
export function calculateSonnebornBerger(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  return sonnebornBergerContributions(ctx, playerId).reduce((sum, c) => sum + c.value, 0);
}
