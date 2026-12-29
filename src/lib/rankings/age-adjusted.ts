/**
 * The **age-adjusted rating** — a player's rating minus the median rating of
 * their birth-year cohort (same rating type, active players only):
 *
 *   ageAdjusted = round(rating − medianRatingOfSameBirthYearCohort)
 *
 * `+120` = 120 points stronger than a typical peer of the same age; `0` =
 * exactly average for the age; negative = below. Unlike the old linear
 * `rating − 100 × age` heuristic (which only made sense for juniors and
 * produced nonsense for adults), subtracting the empirical cohort median
 * self-calibrates against the real age curve, so the metric is meaningful for
 * EVERY age — steep-improving juniors and plateaued adults alike.
 *
 * Pool caveat worth surfacing in the UI: the DWZ cohort is German peers, the
 * FIDE cohorts are world peers, so the same badge means slightly different
 * comparisons for a DSB player vs. a FIDE-only player.
 *
 * This module is the pure-TS source of truth for the metric. The set-based SQL
 * in refresh-rankings.ts mirrors it 1:1 (cohort median via
 * `percentile_cont(0.5)` rounded to an integer, then `rating − median`), and
 * the rebuild integration test pins the two together — the role
 * narrowestBracket() plays for the bracket-percentile ladder.
 */

/** Rating types the age-adjusted score is computed for. */
export type AgeAdjustedType =
  | "DWZ"
  | "FIDE_STANDARD"
  | "FIDE_RAPID"
  | "FIDE_BLITZ";

/**
 * Age-adjusted rating = `round(rating − cohortMedian)`, or null when either
 * input is missing. `cohortMedian` is the (already integer-rounded) median
 * rating of the player's same-birth-year, same-type, active cohort; callers
 * pass null when the cohort is smaller than the minimum size (see
 * MIN_COHORT_SIZE) or the player has no birth year. A rating of 0 is filtered
 * upstream as "unrated"; only null/undefined are treated as missing here.
 */
export function ageAdjustedRating(
  rating: number | null | undefined,
  cohortMedian: number | null | undefined,
): number | null {
  if (rating == null || cohortMedian == null) return null;
  return Math.round(rating - cohortMedian);
}

/**
 * Display form of an age-adjusted score: an explicit `+` on gains so the sign
 * reads as "vs. peers" (`+120`, `0`, `-80`); em-dash for a missing score.
 */
export function formatAgeAdjusted(score: number | null | undefined): string {
  if (score == null) return "—";
  return score > 0 ? `+${score}` : String(score);
}
