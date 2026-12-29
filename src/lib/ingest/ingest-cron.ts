// In-process ingest sync cron. Started from src/instrumentation.ts (same
// lifecycle as the DWZ/FIDE crons and the broadcast poller). Single-replica
// only — same documented caveat as src/lib/jobs/runner.ts: running on multiple
// replicas would double-fetch every feed.
//
// Every 5 minutes it selects ACTIVE feeds whose lastPolledAt age >=
// intervalMinutes and syncs each through the idempotent engine, recording one
// JobRun per tick for the admin log.

import { Cron } from "croner";
import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";
import { runFeedSync, type FeedSyncAction } from "@/lib/ingest/sync";
import { runFeedHarvest } from "@/lib/ingest/harvest";
import { resolveIngestServiceUserId } from "@/lib/ingest/service-user";

let job: Cron | null = null;
let ticking = false;

const TICK_CRON = "*/5 * * * *"; // every 5 minutes

export function startIngestSyncCron(): void {
  if (job) return; // dev hot-reload / double-register protection
  job = new Cron(TICK_CRON, { timezone: "Europe/Berlin" }, () => {
    void tick().catch((err) => console.error("[Ingest] cron tick failed:", err));
  });
  console.log("[Ingest] Sync cron scheduled: every 5 minutes");
  // Ensure the service-user exists up front so the first import has an owner.
  void resolveIngestServiceUserId().catch((e) =>
    console.warn("[Ingest] service-user bootstrap failed:", e),
  );
}

/** Test/shutdown hook. */
export function stopIngestSyncCron(): void {
  if (job) job.stop();
  job = null;
  ticking = false;
}

/** Exported for tests and manual "sync all due feeds now". */
export async function tick(): Promise<void> {
  if (ticking) return; // a slow previous tick is still running
  ticking = true;
  try {
    const now = Date.now();
    const feeds = await db.ingestFeed.findMany({ where: { status: "ACTIVE" } });
    const due = feeds.filter(
      (f) =>
        !f.lastPolledAt ||
        now - f.lastPolledAt.getTime() >= f.intervalMinutes * 60_000,
    );
    if (due.length === 0) return;

    await runJob({
      kind: "INGEST_SYNC",
      trigger: "CRON",
      work: async (log) => {
        const summary: Record<FeedSyncAction, number> = {
          created: 0,
          skipped: 0,
          refreshed: 0,
          conflict: 0,
          error: 0,
        };
        const tickNow = new Date();
        for (const feed of due) {
          try {
            if (feed.mode === "ENUMERATE") {
              // Harvester returns per-action counts; fold them into the tick summary.
              const h = await runFeedHarvest(feed, tickNow, log);
              summary.created += h.created;
              summary.refreshed += h.refreshed;
              summary.skipped += h.skipped;
              summary.conflict += h.conflict;
              summary.error += h.error;
            } else {
              const result = await runFeedSync(feed, log);
              summary[result.action] += 1;
            }
          } catch (err) {
            summary.error += 1;
            log(`feed ${feed.id} threw: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        log(
          `ingest tick: created=${summary.created} refreshed=${summary.refreshed} ` +
            `skipped=${summary.skipped} conflict=${summary.conflict} error=${summary.error}`,
        );
        return { metadata: { dueFeeds: due.length, ...summary } };
      },
    });
  } finally {
    ticking = false;
  }
}
