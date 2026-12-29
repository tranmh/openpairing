import {
  AGE_BRACKETS,
  birthYearRangeFor,
  type AgeBracket,
} from "./age-brackets";

/**
 * Percentile semantics for the ranking directory. Two cohort definitions
 * coexist by design (see docs/plans/player-percentiles-over-time.md):
 *
 *  - CURRENT percentile (badge, directory column): within the player's
 *    narrowest current bracket — computed set-based in refresh-rankings.ts;
 *    `narrowestBracket` is the TS mirror of that SQL CASE ladder so tests can
 *    pin both implementations to each other.
 *  - HISTORICAL percentile (profile chart, talent finder): within the exact
 *    birth year (Jahrgang) — the only cohort that is immutable at compute
 *    time, so stored PercentileSnapshot rows never go stale as players age
 *    across brackets.
 *
 * Everywhere: percentile = 100 × cume_dist (share of cohort with rating ≤
 * mine), one decimal. Cohorts smaller than MIN_COHORT_SIZE yield NULL — a
 * "Top 1%" among 12 kids would be noise, not signal.
 */

/** Below this cohort size no percentile is stored/shown. */
export const MIN_COHORT_SIZE = 30;

/** The cohort a current percentile is computed against. */
export type PercentileCohort = AgeBracket | "ALL";

/**
 * The narrowest bracket containing a birth year in `referenceYear`, DSB
 * calendar-year convention: U<N> = turns at most N−1, S<N> = turns at least N.
 * Ages 25–49 and unknown birth years compare against ALL active players.
 */
export function narrowestBracket(
  birthYear: number | null | undefined,
  referenceYear: number,
): PercentileCohort {
  if (birthYear == null) return "ALL";
  // AGE_BRACKETS lists U-brackets ascending, so the first hit is the narrowest.
  for (const bracket of AGE_BRACKETS) {
    if (!bracket.startsWith("U")) continue;
    const { minBirthYear } = birthYearRangeFor(bracket, referenceYear);
    if (minBirthYear !== undefined && birthYear >= minBirthYear) return bracket;
  }
  const s65 = birthYearRangeFor("S65", referenceYear);
  if (s65.maxBirthYear !== undefined && birthYear <= s65.maxBirthYear)
    return "S65";
  const s50 = birthYearRangeFor("S50", referenceYear);
  if (s50.maxBirthYear !== undefined && birthYear <= s50.maxBirthYear)
    return "S50";
  return "ALL";
}

/**
 * Badge-ready share: percentile 97.3 → "Top 3 %". Clamped so the strongest
 * player of a cohort (percentile 100) reads "Top 1 %", never "Top 0 %".
 */
export function topSharePercent(percentile: number): number {
  return Math.max(1, Math.ceil(100 - percentile));
}
