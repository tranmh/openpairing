/**
 * Pure merge of a player's per-type PercentileSnapshot series onto one shared
 * date axis for the single multi-line profile chart. Unlike ratings (which
 * live on incomparable scales), percentiles all share 0–100, so one chart with
 * up to four lines is clearer than four cards.
 *
 * Types only have points where a snapshot was captured; gaps stay absent and
 * the chart bridges them via Recharts' `connectNulls` — no values are
 * fabricated here.
 */

export interface PercentileHistoryPoint {
  observedAt: Date;
  /** 0..100, one decimal (share of birth-year cohort with rating ≤ mine). */
  percentile: number;
  cohortSize: number;
}

export const PERCENTILE_SERIES_TYPES = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
] as const;

export type PercentileSeriesType = (typeof PERCENTILE_SERIES_TYPES)[number];

export type PercentileSeriesByType = Record<
  PercentileSeriesType,
  PercentileHistoryPoint[]
>;

export interface MergedPercentilePoint {
  observedAt: Date;
  DWZ?: number;
  FIDE_STANDARD?: number;
  FIDE_RAPID?: number;
  FIDE_BLITZ?: number;
}

export function mergePercentileSeries(
  series: PercentileSeriesByType,
): MergedPercentilePoint[] {
  const byTime = new Map<number, MergedPercentilePoint>();
  for (const type of PERCENTILE_SERIES_TYPES) {
    for (const point of series[type]) {
      const time = point.observedAt.getTime();
      let row = byTime.get(time);
      if (!row) {
        row = { observedAt: point.observedAt };
        byTime.set(time, row);
      }
      row[type] = point.percentile;
    }
  }
  return [...byTime.values()].sort(
    (a, b) => a.observedAt.getTime() - b.observedAt.getTime(),
  );
}

/** True when at least one series has enough points to draw a line. */
export function hasPercentileTrend(series: PercentileSeriesByType): boolean {
  return PERCENTILE_SERIES_TYPES.some((type) => series[type].length >= 2);
}
