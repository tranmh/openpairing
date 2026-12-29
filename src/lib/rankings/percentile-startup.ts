import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";

/**
 * One-shot startup catch-up for the Jahrgang-percentile history — the
 * PercentileSnapshot twin of rankingRefreshCatchupIfNeeded. Backfills from the
 * RatingHistorySnapshot change-log only when the percentile table is still
 * empty while rating history exists (i.e. exactly once, right after this
 * feature deploys), so a normal restart is a two-query no-op. Records a
 * PERCENTILE_BACKFILL JobRun and runs under the rating-list sync lock.
 * Never throws.
 *
 * Registered AFTER the ranking catch-up in instrumentation.ts — the backfill
 * joins birth years from RankingEntry, so an empty directory would backfill
 * nothing.
 */
export async function percentileBackfillCatchupIfNeeded(): Promise<void> {
  try {
    const snapshotCount = await db.percentileSnapshot.count();
    if (snapshotCount > 0) {
      console.log(
        "[Percentile Backfill] Snapshots already present, skipping startup catch-up.",
      );
      return;
    }

    const hasHistory = await db.ratingHistorySnapshot.findFirst({
      select: { id: true },
    });
    if (!hasHistory) {
      console.log(
        "[Percentile Backfill] No rating history yet, skipping startup catch-up.",
      );
      return;
    }

    console.log(
      "[Percentile Backfill] Percentile table empty but rating history present; running startup catch-up...",
    );
    await runJob({
      kind: "PERCENTILE_BACKFILL",
      trigger: "CRON",
      work: async (log) => {
        const { withRatingListSyncLock } = await import(
          "@/lib/rating-lists/sync-lock"
        );
        const { backfillPercentileSnapshots } = await import(
          "./backfill-percentile-snapshots"
        );
        const r = await withRatingListSyncLock(
          "Percentile Backfill (startup)",
          log,
          () => backfillPercentileSnapshots(log),
        );
        return {
          metadata: {
            monthsEvaluated: r.monthsEvaluated,
            monthsSkipped: r.monthsSkipped,
            inserted: r.inserted,
          },
        };
      },
    });
  } catch (error) {
    console.error("[Percentile Backfill] startup catch-up failed:", error);
  }
}
