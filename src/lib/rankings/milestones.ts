import { MIN_COHORT_SIZE } from "./percentile";

/**
 * Pure constants + helpers for the "Meilenstein-Tempo" (Youngest-to-X) record
 * boards (docs/plans/rankings-milestone-records.md). No DB access — the SQL
 * captures/queries live in capture-milestone-crossings.ts /
 * backfill-milestone-crossings.ts / milestone-query.ts; the age and pace maths
 * are mirrored here so unit tests can pin the exact conventions the SQL uses.
 */

/**
 * The rating thresholds whose FIRST crossing is recorded. Same list for DWZ and
 * all three FIDE types (per-type lists are an open question in the plan — the
 * empty state speaks for a permanently-empty FIDE 1200 board). Frozen so a
 * stray push can't silently change the boards; the capture/backfill/query SQL
 * carry the same VALUES list and MUST stay in lockstep.
 */
export const MILESTONE_THRESHOLDS: readonly number[] = Object.freeze([
  1200, 1400, 1600, 1800, 2000, 2200,
]);

/** True iff `threshold` is one of the six recorded milestones. */
export function isMilestoneThreshold(threshold: number): boolean {
  return MILESTONE_THRESHOLDS.includes(threshold);
}

/** Seconds in a Julian year (365.25 days) — the divisor the age SQL uses. */
const SECONDS_PER_JULIAN_YEAR = 31557600; // 365.25 * 86400

/**
 * Age at crossing under the July-1 convention: sources carry the birth YEAR
 * only, so we anchor every birthday to 1 July of that year and measure the gap
 * to the crossing's observation date, rounded to one decimal. True precision is
 * ±0.5 y plus the import cadence — the UI documents this. Mirrors the Postgres
 *   round(extract(epoch FROM (observedAt - make_timestamptz(birthYear,7,1,…,'UTC')))
 *         / 31557600.0, 1)
 * expression in the capture/backfill so the TS twin and SQL never disagree.
 */
export function ageAtCrossing(observedAt: Date, birthYear: number): number {
  const july1Utc = Date.UTC(birthYear, 6, 1, 0, 0, 0); // month 6 = July
  const seconds = (observedAt.getTime() - july1Utc) / 1000;
  const years = seconds / SECONDS_PER_JULIAN_YEAR;
  return Math.round(years * 10) / 10;
}

/**
 * Pace percentile for the profile chip: of everyone who ever (uncensored)
 * crossed the same threshold, what share crossed it OLDER than this subject —
 * i.e. this subject was faster than `pace` % of them.
 *
 *   pace = round(100 × |{ a' ∈ cohort : a' > age }| / |cohort|)
 *
 * Strictly greater (`>`), so a subject is NOT counted as faster than another
 * who crossed at the identical displayed age. Returns null when the uncensored
 * pool is smaller than MIN_COHORT_SIZE (a "faster than 97 %" among a dozen kids
 * would be noise), mirroring the percentile tiny-cohort guard. Censored ages
 * (upper bounds) must be excluded by the caller before passing `cohortAges`.
 */
export function pacePercentile(
  age: number,
  cohortAges: readonly number[],
): number | null {
  const valid = cohortAges.filter((a) => a != null && Number.isFinite(a));
  if (valid.length < MIN_COHORT_SIZE) return null;
  const older = valid.filter((a) => a > age).length;
  return Math.round((100 * older) / valid.length);
}
