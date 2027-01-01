/**
 * The 1-against-1 match (docs/plans/match-formats.md): a knockout tournament
 * of exactly two players and one round (`Tournament.isMatch`).
 */
import { shuffled } from "@/lib/shuffle";

/** The most players a match has. */
export const MATCH_PLAYERS = 2;

/** White of game 1 first: the first or second by starting rank, or drawn by lot. */
export function matchOrder(byStartingRank: readonly string[], firstWhite: string): string[] {
  if (firstWhite === "DRAW") return shuffled([...byStartingRank]);
  return firstWhite === "SECOND" ? [...byStartingRank].reverse() : [...byStartingRank];
}
