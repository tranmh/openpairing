import { db } from "@/lib/db";
import {
  PERCENTILE_SERIES_TYPES,
  type PercentileSeriesByType,
} from "@/lib/rankings/percentile-series";

/**
 * Jahrgang-percentile history for a player, one series per rating type —
 * the percentile twin of rating-history.ts, read from PercentileSnapshot
 * (populated by the imports' percentile capture + the backfill job).
 *
 * Subject identity: DWZ keyed by `pkz`, FIDE_* by `fideId`. Bounded to one
 * person's monthly-grid points, so no pagination concern. `birthYear` is the
 * cohort the percentiles compare against (for the chart caption); null when
 * the player has no snapshots at all.
 */

export interface PercentileHistoryResult {
  series: PercentileSeriesByType;
  /** The Jahrgang the series compare against (from any snapshot row). */
  birthYear: number | null;
}

export async function loadPercentileHistory({
  pkz,
  fideId,
}: {
  pkz: string | null;
  fideId: string | null;
}): Promise<PercentileHistoryResult> {
  const series: PercentileSeriesByType = {
    DWZ: [],
    FIDE_STANDARD: [],
    FIDE_RAPID: [],
    FIDE_BLITZ: [],
  };
  let birthYear: number | null = null;

  await Promise.all(
    PERCENTILE_SERIES_TYPES.map(async (type) => {
      const subjectKey = type === "DWZ" ? pkz : fideId;
      if (!subjectKey) return;
      const rows = await db.percentileSnapshot.findMany({
        where: { type, subjectKey },
        orderBy: { observedAt: "asc" },
        select: {
          observedAt: true,
          percentile: true,
          cohortSize: true,
          birthYear: true,
        },
      });
      if (rows.length > 0) birthYear = rows[0].birthYear;
      series[type] = rows.map(({ observedAt, percentile, cohortSize }) => ({
        observedAt,
        percentile,
        cohortSize,
      }));
    }),
  );

  return { series, birthYear };
}
