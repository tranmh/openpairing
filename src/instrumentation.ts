import { isOfflineProfile } from "@/lib/offline/profile";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // The offline profile (docs/plans/offline-single-binary.md) has its own
    // start-up and none of the hosted one below.
    if (isOfflineProfile()) return (await import("@/lib/offline/startup")).startOfflineProfile();

    const { validateEnv } = await import("@/lib/env-validation");
    const missing = validateEnv();
    if (missing.length > 0 && process.env.NODE_ENV === "production") {
      throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }

    const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
    await bootstrapAdmin();

    // Jobs run in-process, so a JobRun still RUNNING after a restart is an
    // orphan from a process that died mid-run (OOM/crash). Flip such rows to
    // FAILED before the crons below create new ones.
    const { reapStaleRunningJobs } = await import("@/lib/jobs/reap-stale-runs");
    await reapStaleRunningJobs().catch((err) =>
      console.error("[Jobs] reapStaleRunningJobs failed (non-fatal):", err),
    );

    const { isDwzSyncEnabled } = await import("@/lib/rating-lists/dwz-cron-config");
    if (isDwzSyncEnabled(process.env)) {
      const { startDwzSyncCron } = await import("@/lib/rating-lists/dwz-cron");
      startDwzSyncCron();
    } else {
      console.log("[DWZ Sync] DWZ sync disabled by DWZ_SYNC_ENABLED=false");
    }

    const { isFideSyncEnabled } = await import("@/lib/rating-lists/fide-cron-config");
    if (isFideSyncEnabled(process.env)) {
      const { startFideSyncCron } = await import("@/lib/rating-lists/fide-cron");
      startFideSyncCron();
    } else {
      console.log("[FIDE Sync] FIDE sync disabled by FIDE_SYNC_ENABLED=false");
    }

    // Heal an empty club directory on boot (e.g. rating lists imported before
    // the post-sync club refresh existed). No-op when already populated.
    const { clubRefreshCatchupIfNeeded } = await import(
      "@/lib/clubs/club-refresh-startup"
    );
    void clubRefreshCatchupIfNeeded();

    // Same healing for the materialized ranking directory (rankings join Club
    // rows for region data, but the catch-ups are independent no-ops when the
    // respective table is already populated).
    const { rankingRefreshCatchupIfNeeded } = await import(
      "@/lib/rankings/ranking-refresh-startup"
    );
    void rankingRefreshCatchupIfNeeded();

    // One-shot Jahrgang-percentile backfill from the rating-history change-log
    // (needs RankingEntry birth years; both catch-ups queue on the sync lock,
    // so the ranking rebuild — if any — runs first). No-op once populated.
    const { percentileBackfillCatchupIfNeeded } = await import(
      "@/lib/rankings/percentile-startup"
    );
    void percentileBackfillCatchupIfNeeded();

    // One-shot milestone-crossing backfill from the rating-history change-log
    // (needs RankingEntry birth years for the ages; the heal pass fixes any
    // ordering). No-op once the crossing table is populated.
    const { milestoneBackfillCatchupIfNeeded } = await import(
      "@/lib/rankings/milestone-startup"
    );
    void milestoneBackfillCatchupIfNeeded();

    const { startBackupPurgeCron } = await import("@/lib/backup-purge-cron");
    startBackupPurgeCron();

    // Push follows of finished / hidden tournaments and orphan subscriptions.
    // Runs whether or not the VAPID keys are set. Single-replica only.
    const { startPushPruneCron } = await import("@/lib/jobs/push-prune");
    startPushPruneCron();

    // The offline app's statistics: installations unseen for 24 months (Phase 3c).
    const { startOfflineStatsPruneCron } = await import("@/lib/jobs/offline-stats-prune");
    startOfflineStatsPruneCron();

    const { startBackupWatchdogCron } = await import("@/lib/notify/backup-watchdog-cron");
    startBackupWatchdogCron();

    const { startDailySummaryCron } = await import("@/lib/notify/daily-summary-cron");
    startDailySummaryCron();

    // Player journey bundle crons
    const { startTournamentRemindersCron } = await import("@/lib/jobs/tournament-reminders");
    startTournamentRemindersCron();

    const { startProfileErasureCron } = await import("@/lib/jobs/profile-erasure-cron");
    startProfileErasureCron();

    const { startBroadcastPoller } = await import("@/lib/broadcast/poller");
    startBroadcastPoller();

    // Online play: flags games whose clock ran out and settles finished
    // games (docs/plans/online-play.md). Single-replica only, like the poller.
    const { startOnlineSweeper } = await import("@/lib/online/sweeper");
    startOnlineSweeper();

    // Tournament ingest sync — OPT-IN (INGEST_SYNC_ENABLED="true"). No-op when
    // no ACTIVE feeds are configured. Single-replica only, like the crons above.
    const { isIngestSyncEnabled } = await import("@/lib/ingest/ingest-cron-config");
    if (isIngestSyncEnabled(process.env)) {
      const { startIngestSyncCron } = await import("@/lib/ingest/ingest-cron");
      startIngestSyncCron();
    } else {
      console.log("[Ingest] Sync disabled (set INGEST_SYNC_ENABLED=true to enable)");
    }

    const { notifyAdmin } = await import("@/lib/notify/notify-admin");
    const { isBenignResponseStreamError } = await import(
      "@/lib/notify/response-stream-errors"
    );
    process.on("unhandledRejection", (reason) => {
      console.error("[Process] unhandledRejection:", reason);
      // Client-disconnect-mid-stream noise (see onRequestError) — don't alert.
      if (isBenignResponseStreamError(reason)) return;
      void notifyAdmin({
        category: "UNCAUGHT_EXCEPTION",
        fingerprintKey: `unhandledRejection|${classOf(reason)}`,
        error: reason,
        context: { source: "unhandledRejection" },
      });
    });
    process.on("uncaughtException", (err) => {
      console.error("[Process] uncaughtException:", err);
      void notifyAdmin({
        category: "UNCAUGHT_EXCEPTION",
        fingerprintKey: `uncaughtException|${classOf(err)}`,
        error: err,
        context: { source: "uncaughtException" },
      });
    });
  }
}

function classOf(err: unknown): string {
  if (err instanceof Error) return err.name || "Error";
  return typeof err;
}

/**
 * Next.js 16 instrumentation hook: invoked for every uncaught error thrown
 * inside a route handler / server component. Forwards into notifyAdmin.
 */
export async function onRequestError(
  error: unknown,
  request: { path?: string; method?: string },
): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { isBenignResponseStreamError } = await import(
      "@/lib/notify/response-stream-errors"
    );
    // A client that disconnects mid-stream (common on streamed `/api/og/*`
    // images fetched by link-preview crawlers) surfaces here as a "failed to
    // pipe response" E180 whose cause is a socket write failure. That is not a
    // server 5xx — the peer went away — so don't page the admin for it.
    if (isBenignResponseStreamError(error)) return;

    // "Failed to find Server Action" is client-caused — deployment skew (a
    // pre-deploy tab posting a stale action id) or a vulnerability scanner
    // POSTing to an arbitrary page path (e.g. Joomla probes on /index.php).
    // Nothing to fix server-side, so don't page the admin.
    const { isServerActionMismatchError } = await import(
      "@/lib/notify/server-action-mismatch"
    );
    if (isServerActionMismatchError(error)) return;

    const { notifyAdmin } = await import("@/lib/notify/notify-admin");
    const route = `${request.method ?? "?"} ${request.path ?? "?"}`;
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: `onRequestError|${route}|${error instanceof Error ? error.name : typeof error}`,
      error,
      context: { route, source: "onRequestError" },
    });
  } catch (e) {
    console.error("[Instrumentation] onRequestError forwarder failed:", e);
  }
}
