import { Cron } from "croner";
import { db } from "@/lib/db";
import { notifyAdmin } from "./notify-admin";

let job: Cron | null = null;

const HEARTBEAT_ID = "singleton";
const STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

/**
 * Daily watchdog that fires an admin alert if the nightly DB backup didn't
 * record a successful heartbeat within the last 26 hours.
 *
 * Runs at 06:00 Europe/Berlin — well after the backup container's 03:00 UTC slot,
 * leaving a comfortable margin for slow dumps.
 */
export function startBackupWatchdogCron(): void {
  if (job) return;

  job = new Cron("0 6 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await checkHeartbeat();
    } catch (error) {
      console.error("[Backup Watchdog] Cron failed:", error);
      void notifyAdmin({
        category: "CRON_FAILED",
        fingerprintKey: "backup-watchdog-cron",
        subject: "[OpenPairing] backup watchdog cron failed",
        error,
      });
    }
  });

  console.log("[Backup Watchdog] Cron scheduled: daily 06:00 Europe/Berlin");
}

export async function checkHeartbeat(): Promise<void> {
  const row = await db.backupHeartbeat.findUnique({
    where: { id: HEARTBEAT_ID },
    select: { lastSuccessAt: true },
  });

  const now = Date.now();
  if (!row) {
    await notifyAdmin({
      category: "BACKUP_MISSING",
      fingerprintKey: "backup-no-heartbeat-ever",
      context: { reason: "no heartbeat ever recorded" },
    });
    return;
  }

  const ageMs = now - row.lastSuccessAt.getTime();
  if (ageMs > STALE_THRESHOLD_MS) {
    await notifyAdmin({
      category: "BACKUP_MISSING",
      fingerprintKey: `backup-stale|${row.lastSuccessAt.toISOString().slice(0, 10)}`,
      context: {
        lastSuccessAt: row.lastSuccessAt.toISOString(),
        ageHours: Math.round(ageMs / (60 * 60 * 1000)),
      },
    });
  }
}
