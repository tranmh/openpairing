import { Cron } from "croner";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { runJob } from "@/lib/jobs/runner";

let job: Cron | null = null;

/**
 * Wrapper that records the run as a JobRun and calls notifyAdmin on failure.
 * Used by both the cron tick and the startup catch-up sync.
 */
async function runDwzSyncAsCron(fingerprintKey: string, contextSource: string) {
  try {
    await runJob({
      kind: "DWZ_SYNC",
      trigger: "CRON",
      work: async (log) => {
        const { syncDwzRatingList } = await import("./dwz-sync");
        const result = await syncDwzRatingList(log);
        return {
          metadata: {
            playerCount: result.playerCount,
            validityPeriod: result.validityPeriod,
            skipped: result.skipped,
          },
        };
      },
    });
  } catch (error) {
    console.error("[DWZ Sync] Cron failed:", error);
    void notifyAdmin({
      category: "IMPORT_FAILED",
      fingerprintKey,
      subject: "[OpenPairing] DWZ rating list sync failed",
      error,
      context: { source: contextSource },
    });
  }
}

/**
 * Daily schedule: the Wertungsportal evaluates tournaments continuously (the
 * old Thursday slot tracked the legacy CSV export's Wednesday-night batch),
 * and the import pipeline's content-hash skip makes no-change days cheap —
 * one download + sniff, no DB writes. Scheduled before the FIDE cron block
 * (day-2 04:00–06:00) so the day-2 coincidence still leaves a clear hour for
 * DWZ before FIDE_STANDARD starts (the sync lock serializes any overlap).
 */
export const DWZ_SYNC_CRON_PATTERN = "0 3 * * *";

/**
 * Start the daily DWZ sync cron job (03:00 Europe/Berlin).
 * On first startup, triggers an immediate sync if no DWZ list exists.
 */
export function startDwzSyncCron(): void {
  if (job) return; // Already started (dev hot-reload protection)

  job = new Cron(DWZ_SYNC_CRON_PATTERN, { timezone: "Europe/Berlin" }, () =>
    runDwzSyncAsCron("dwz-sync-cron", "dwz-cron"),
  );

  console.log("[DWZ Sync] Cron scheduled: daily 03:00 Europe/Berlin");

  // On first startup, sync immediately if no DWZ list exists
  void initialSyncIfNeeded();
}

// Still 7 days despite the daily cron: importedAt only advances on ACTUAL
// imports — the content-hash skip leaves it untouched — so on quiet weeks
// (holidays) a perfectly healthy list is legitimately several days "old".
// A shorter threshold would just re-download on every dev restart.
const STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Check whether a DWZ sync is needed on startup.
 * Returns true if no DWZ list exists or the latest import is >= 7 days old.
 */
export async function shouldSyncOnStartup(): Promise<boolean> {
  const latest = await db.ratingList.findFirst({
    where: { type: "DWZ" },
    orderBy: { importedAt: "desc" },
    select: { importedAt: true },
  });

  if (!latest) return true;

  const age = Date.now() - latest.importedAt.getTime();
  return age >= STALE_THRESHOLD_MS;
}

async function initialSyncIfNeeded(): Promise<void> {
  const needed = await shouldSyncOnStartup().catch(() => false);
  if (!needed) {
    console.log("[DWZ Sync] DWZ data is fresh, skipping startup sync.");
    return;
  }

  console.log("[DWZ Sync] DWZ data is missing or stale, running sync...");
  await runDwzSyncAsCron("dwz-sync-startup", "dwz-startup");
}
