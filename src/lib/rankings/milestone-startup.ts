import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";

/**
 * One-shot startup catch-up for the milestone-crossing history — the
 * MilestoneCrossing twin of percentileBackfillCatchupIfNeeded. Reconstructs
 * first crossings from the RatingHistorySnapshot change-log only when the
 * crossing table is still empty while rating history exists (i.e. exactly once,
 * right after this feature deploys), so a normal restart is a two-query no-op.
 * Records a MILESTONE_BACKFILL JobRun and runs under the rating-list sync lock.
 * Never throws.
 *
 * Registered AFTER the ranking catch-up in instrumentation.ts — the backfill
 * joins birth years from RankingEntry, so an empty directory would leave every
 * age NULL (the heal pass fills them on a later run once the directory exists).
 */
export async function milestoneBackfillCatchupIfNeeded(): Promise<void> {
  try {
    const crossingCount = await db.milestoneCrossing.count();
    if (crossingCount > 0) {
      console.log(
        "[Milestone Backfill] Crossings already present, skipping startup catch-up.",
      );
      return;
    }

    const hasHistory = await db.ratingHistorySnapshot.findFirst({
      select: { id: true },
    });
    if (!hasHistory) {
      console.log(
        "[Milestone Backfill] No rating history yet, skipping startup catch-up.",
      );
      return;
    }

    console.log(
      "[Milestone Backfill] Crossing table empty but rating history present; running startup catch-up...",
    );
    await runJob({
      kind: "MILESTONE_BACKFILL",
      trigger: "CRON",
      work: async (log) => {
        const { withRatingListSyncLock } = await import(
          "@/lib/rating-lists/sync-lock"
        );
        const { backfillMilestoneCrossings } = await import(
          "./backfill-milestone-crossings"
        );
        const r = await withRatingListSyncLock(
          "Milestone Backfill (startup)",
          log,
          () => backfillMilestoneCrossings(log),
        );
        return {
          metadata: {
            typesEvaluated: r.typesEvaluated,
            inserted: r.inserted,
            healed: r.healed,
          },
        };
      },
    });
  } catch (error) {
    console.error("[Milestone Backfill] startup catch-up failed:", error);
  }
}
