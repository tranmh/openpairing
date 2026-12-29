import { Cron } from "croner";
import type { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";

/**
 * Nightly clean-up of the offline app's statistics (docs/plans/offline-
 * single-binary.md, Phase 3c):
 *
 * 1. installations not seen for `OFFLINE_INSTALLATION_RETENTION_MONTHS`
 *    months (the privacy page promises it);
 * 2. the expired rate-limit counters of the hello route (their keys are an
 *    HMAC of the address, not the address; still nothing to keep);
 * 3. the per-account activity log (`OfflineActivity`) and status-poll
 *    counts (`OfflineUserStatDaily`) older than
 *    `OFFLINE_ACTIVITY_RETENTION_MONTHS` (docs/plans/offline-arbiter-
 *    activity.md; the privacy page promises it).
 *
 * The daily counts (`OfflineStatDaily`) are kept: no installation, no person
 * in them. Scheduled in-process (single replica), hosted profile only — the
 * offline start-up returns before the hosted crons. Self-contained: it does
 * not import the offline code (no seam).
 */

export const OFFLINE_INSTALLATION_RETENTION_MONTHS = 24;
/** Mirrors `ACTIVITY_RETENTION_MONTHS` in src/lib/offline/activity.ts (a test keeps them equal). */
export const OFFLINE_ACTIVITY_RETENTION_MONTHS = 24;
/** Mirrors `HELLO_RATE_LIMIT_PREFIX` / its window in src/lib/offline/stats.ts (a test keeps them equal). */
export const OFFLINE_HELLO_RATE_LIMIT_PREFIX = "offline-hello:";
export const OFFLINE_HELLO_RATE_LIMIT_WINDOW_MS = 10 * 60_000;

/** The oldest `lastSeenAt` that stays: `now` minus the retention, in UTC months. */
export function offlineInstallationCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - OFFLINE_INSTALLATION_RETENTION_MONTHS);
  return cutoff;
}

/** The oldest activity `at` that stays: `now` minus the activity retention, in UTC months. */
export function offlineActivityCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - OFFLINE_ACTIVITY_RETENTION_MONTHS);
  return cutoff;
}

/** The oldest daily count that stays: the UTC day of the activity cutoff (a `date` column). */
export function offlineUserStatDayCutoff(now: Date): Date {
  return new Date(`${offlineActivityCutoff(now).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export async function pruneOfflineStats(
  log: (line: string) => void = (line) => console.log(line),
  deps: { client?: Pick<PrismaClient, "offlineInstallation" | "rateLimitEntry" | "offlineActivity" | "offlineUserStatDaily">; now?: () => Date } = {},
): Promise<{ installations: number; rateLimitEntries: number; activities: number; userStatDays: number }> {
  const client = deps.client ?? db;
  const now = deps.now?.() ?? new Date();
  const cutoff = offlineInstallationCutoff(now);
  const { count: installations } = await client.offlineInstallation.deleteMany({ where: { lastSeenAt: { lt: cutoff } } });
  log(`[Offline Stats Prune] Deleted ${installations} installation(s) not seen since ${cutoff.toISOString()}.`);
  const { count: rateLimitEntries } = await client.rateLimitEntry.deleteMany({
    where: { key: { startsWith: OFFLINE_HELLO_RATE_LIMIT_PREFIX }, windowStart: { lt: new Date(now.getTime() - OFFLINE_HELLO_RATE_LIMIT_WINDOW_MS) } },
  });
  log(`[Offline Stats Prune] Deleted ${rateLimitEntries} expired hello rate-limit counter(s).`);
  const activityCutoff = offlineActivityCutoff(now);
  const { count: activities } = await client.offlineActivity.deleteMany({ where: { at: { lt: activityCutoff } } });
  log(`[Offline Stats Prune] Deleted ${activities} arbiter activity row(s) before ${activityCutoff.toISOString()}.`);
  const dayCutoff = offlineUserStatDayCutoff(now);
  const { count: userStatDays } = await client.offlineUserStatDaily.deleteMany({ where: { day: { lt: dayCutoff } } });
  log(`[Offline Stats Prune] Deleted ${userStatDays} per-account daily count(s) before ${dayCutoff.toISOString().slice(0, 10)}.`);
  return { installations, rateLimitEntries, activities, userStatDays };
}

let job: Cron | null = null;

/** Start the nightly prune: daily at 04:25 Europe/Berlin (after the push prune at 04:15). */
export function startOfflineStatsPruneCron(): void {
  if (job) return;
  job = new Cron("25 4 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await pruneOfflineStats();
    } catch (error) {
      console.error("[Offline Stats Prune] Cron failed:", error);
      void notifyAdmin({ category: "CRON_FAILED", fingerprintKey: "offline-stats-prune-cron", subject: "[OpenPairing] offline statistics prune cron failed", error });
    }
  });
  console.log("[Offline Stats Prune] Cron scheduled: daily 04:25 Europe/Berlin");
}
