import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";

/**
 * One-shot startup catch-up for the materialized club directory.
 *
 * The post-sync refresh (see syncDwzRatingList / syncFideRatingList) keeps the
 * `Club` table current going forward, but it only fires on a *non-skipped*
 * import. On a server whose rating lists were already imported before that
 * refresh existed — or any time the directory is empty while rating data is
 * present — the next sync is likely to be skipped (data still fresh), so the
 * directory would stay empty indefinitely. This heals that on boot.
 *
 * It rebuilds only when the directory is empty AND fully-imported rating data
 * exists, so a normal restart with a populated directory is a two-query no-op.
 * Records a CLUB_REFRESH JobRun (visible alongside DWZ/FIDE syncs) and runs the
 * rebuild under the rating-list sync lock. Never throws.
 */
export async function clubRefreshCatchupIfNeeded(): Promise<void> {
  try {
    const clubCount = await db.club.count();
    if (clubCount > 0) {
      console.log(
        "[Club Refresh] Directory already populated, skipping startup catch-up.",
      );
      return;
    }

    // Only treat fully-imported lists as "data present" — an in-progress import
    // carries the playerCount=0 sentinel and must not trigger a rebuild against
    // half-loaded entries.
    const hasData = await db.ratingListEntry.findFirst({
      where: { ratingList: { playerCount: { gt: 0 } } },
      select: { id: true },
    });
    if (!hasData) {
      console.log(
        "[Club Refresh] No imported rating-list data yet, skipping startup catch-up.",
      );
      return;
    }

    console.log(
      "[Club Refresh] Directory empty but rating data present; running startup catch-up...",
    );
    await runJob({
      kind: "CLUB_REFRESH",
      trigger: "CRON",
      work: async (log) => {
        const { withRatingListSyncLock } = await import(
          "@/lib/rating-lists/sync-lock"
        );
        const { refreshClubs } = await import("./refresh-clubs");
        const r = await withRatingListSyncLock(
          "Club Refresh (startup)",
          log,
          () => refreshClubs(),
        );
        log(
          `[Club Refresh] Done: clubs=${r.clubCount} members=${r.totalMembers} ` +
            `emptied=${r.emptiedCount} geocoded=${r.geocodedCount}`,
        );
        return {
          metadata: {
            clubCount: r.clubCount,
            totalMembers: r.totalMembers,
            emptiedCount: r.emptiedCount,
            geocodedCount: r.geocodedCount,
          },
        };
      },
    });
  } catch (error) {
    console.error("[Club Refresh] startup catch-up failed:", error);
  }
}
