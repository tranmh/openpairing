import { withRatingListSyncLock } from "./sync-lock";
import { syncDwzViaRest } from "./dwz-rest-sync";
import type { DwzSyncResult } from "./dwz-zip-import";

export type { DwzSyncResult } from "./dwz-zip-import";

/**
 * Sync the DWZ rating list into the database.
 *
 * Single source: the DSB Wertungsportal REST interface (`syncDwzViaRest`).
 * The legacy CSV export (dwz.svw.info) was shut down with the Wertungsportal
 * go-live — its URL has returned 404 since 2026-07 — so the old CSV path and
 * the rest/csv source toggle were removed entirely.
 *
 * Runs under withRatingListSyncLock so DWZ and FIDE syncs cannot overlap:
 * two big imports side-by-side would exceed the 1 GB prod container even though
 * each individually is memory-bounded.
 *
 * Pass `log` to capture progress lines for the JobRun history view; defaults
 * to console.log so callers that don't care (legacy callers) keep current
 * behavior.
 */
export async function syncDwzRatingList(
  log: (line: string) => void = (line) => console.log(line),
  force: boolean = false,
): Promise<DwzSyncResult> {
  return withRatingListSyncLock("DWZ Sync", log, async () => {
    const result = await syncDwzViaRest(log, force);
    // Rebuild the materialized club directory from the freshly-imported data so
    // every trigger (cron, manual admin button, startup catch-up) keeps the
    // public club list in sync. A skipped import left the data unchanged, so
    // there is nothing to recompute. Runs inside the sync lock per refreshClubs'
    // contract; never throws (refreshClubsForSync swallows).
    if (!result.skipped) {
      const { refreshClubsForSync } = await import("@/lib/clubs/refresh-clubs");
      await refreshClubsForSync(log);
      // The ranking directory materializes from the same lists (and joins the
      // just-rebuilt Club rows for region data, so it runs AFTER the clubs).
      const { refreshRankingsForSync } = await import(
        "@/lib/rankings/refresh-rankings"
      );
      await refreshRankingsForSync(log);
    }
    return result;
  });
}
