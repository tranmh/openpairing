import { Cron } from "croner";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { runJob } from "@/lib/jobs/runner";
import { purgeOldTournamentBackups } from "@/lib/jobs/backup-purge";

let job: Cron | null = null;

/**
 * Start the nightly backup purge cron job.
 * Runs daily at 04:00 Europe/Berlin.
 * Deletes TournamentBackup records for completed tournaments
 * where the backup was created more than 30 days after the tournament ended.
 */
export function startBackupPurgeCron(): void {
  if (job) return;

  job = new Cron("0 4 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await runJob({
        kind: "BACKUP_PURGE",
        trigger: "CRON",
        work: async (log) => {
          const result = await purgeOldTournamentBackups(log);
          return { metadata: { deletedCount: result.deletedCount } };
        },
      });
    } catch (error) {
      console.error("[Backup Purge] Cron failed:", error);
      void notifyAdmin({
        category: "CRON_FAILED",
        fingerprintKey: "backup-purge-cron",
        subject: "[OpenPairing] backup purge cron failed",
        error,
      });
    }
  });

  console.log("[Backup Purge] Cron scheduled: daily 04:00 Europe/Berlin");
}
