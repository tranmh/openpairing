// src/lib/dwz/official/performance.ts
//
// Port of portal64godwz `internal/utils/rating.go` — CalculatePerformanceRating.
//
// Distinct from `performanceRating()` in the unofficial preview engine
// (`src/lib/dwz/formulas.ts`), which solves We(R) = W by binary search and
// applies the §3.4 floor. This one is the Go engine's cheap variant:
// average opponent ± the table's PE value, with a flat ±400 for clean sweeps.

import { goRound } from "./go-numerics";
import { getOfficialPERating } from "./lookup-table";
import type { OfficialGameData, OfficialRatingLookupTable } from "./types";

/**
 * Thrown instead of Go's `error` return. The messages are the Go strings
 * verbatim ("no games provided" / "no valid games") — callers and tests match
 * on them.
 */
export class OfficialPerformanceRatingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfficialPerformanceRatingError";
  }
}

/**
 * Port of Go `CalculatePerformanceRating(games, lookupTable)`.
 *
 * @throws OfficialPerformanceRatingError when `games` is empty, or when no
 *         game has a rated opponent.
 */
export function calculateOfficialPerformanceRating(
  games: OfficialGameData[] | null | undefined,
  lookupTable: OfficialRatingLookupTable,
): number {
  const list = games ?? [];
  if (list.length === 0) {
    throw new OfficialPerformanceRatingError("no games provided");
  }

  let totalScore = 0.0;
  let totalOpponentRating = 0;
  let validGames = 0;

  for (const game of list) {
    if (game.opponentRating > 0) {
      totalScore += game.result;
      totalOpponentRating += game.opponentRating;
      validGames++;
    }
  }

  if (validGames === 0) {
    throw new OfficialPerformanceRatingError("no valid games");
  }

  const averageOpponentRating = totalOpponentRating / validGames;
  const scorePercentage = totalScore / validGames;

  let performanceRating: number;
  if (scorePercentage === 1.0) {
    performanceRating = averageOpponentRating + 400;
  } else if (scorePercentage === 0.0) {
    performanceRating = averageOpponentRating - 400;
  } else {
    performanceRating =
      averageOpponentRating + getOfficialPERating(lookupTable, scorePercentage);
  }

  return goRound(performanceRating);
}
