/**
 * Import-based rating-history chain — pure function that turns a subject's
 * RatingHistorySnapshot rows into a chronologically-ordered series for chart +
 * table rendering. Mirrors `buildCareerDwzSeries` (src/lib/profile/career-dwz.ts)
 * but keyed on `observedAt` (rating-list import dates) instead of tournaments.
 *
 * Snapshots are already a change-log (one row per actual change — see
 * capture-rating-history.ts), so this function does NOT dedup; it only sorts and
 * computes deltas. `cumulativeDelta` runs from the earliest point's rating.
 */

export interface RatingHistoryInput {
  observedAt: Date;
  rating: number;
  /** DWZ evaluation index; null for FIDE. */
  dwzIndex: number | null;
  /** Raw source period (DWZ "YYYYWW", FIDE "YYYY-MM") for the label. */
  validityPeriod: string | null;
  /**
   * When the DSB retroactively recomputed this evaluation index (the row holds
   * the corrected rating in place — see capture-rating-history.ts). Optional so
   * callers that don't select the column keep working; always null for FIDE.
   */
  correctedAt?: Date | null;
}

export interface RatingHistoryPoint extends RatingHistoryInput {
  /** Change vs. the previous point (0 for the first). */
  delta: number;
  /** Running change from the earliest point's rating. */
  cumulativeDelta: number;
  /** The earliest point's rating, repeated on every point for ergonomic charting. */
  start: number;
}

export function buildRatingHistorySeries(
  input: RatingHistoryInput[],
): RatingHistoryPoint[] {
  if (input.length === 0) return [];

  const sorted = [...input].sort(
    (a, b) => a.observedAt.getTime() - b.observedAt.getTime(),
  );

  const start = sorted[0].rating;
  let prev = start;

  return sorted.map((p) => {
    const delta = p.rating - prev;
    prev = p.rating;
    return {
      ...p,
      delta,
      cumulativeDelta: p.rating - start,
      start,
    };
  });
}
