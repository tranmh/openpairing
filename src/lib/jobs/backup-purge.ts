import { db } from "@/lib/db";

const RETENTION_DAYS = 30;

/**
 * Delete TournamentBackup rows for tournaments that ended (or were last
 * touched) more than RETENTION_DAYS ago, where the backup itself is also
 * older than RETENTION_DAYS. Shared by the nightly cron and the manual
 * /api/admin/jobs/backup-purge trigger so they have identical semantics.
 *
 * `log` defaults to console.log so legacy callers keep current behavior;
 * the JobRun runner passes its own log() to capture into the run history.
 */
export async function purgeOldTournamentBackups(
  log: (line: string) => void = (line) => console.log(line),
): Promise<{ deletedCount: number }> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);

  log(`[Backup Purge] Cutoff: ${cutoff.toISOString()} (${RETENTION_DAYS} days retention)`);

  const result = await db.tournamentBackup.deleteMany({
    where: {
      tournament: {
        status: "COMPLETED",
        OR: [
          { dateTo: { lt: cutoff } },
          { dateTo: null, updatedAt: { lt: cutoff } },
        ],
      },
      createdAt: { lt: cutoff },
    },
  });

  log(`[Backup Purge] Deleted ${result.count} expired tournament backup(s).`);
  return { deletedCount: result.count };
}
