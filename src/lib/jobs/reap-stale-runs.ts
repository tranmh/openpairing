import { db } from "@/lib/db";

/**
 * All jobs run in-process (runner.ts always reaches its try/finally), so a
 * JobRun still RUNNING long after the app restarted is an orphan from a
 * process that died mid-run — OOM kill, crash, or forced restart. The wide
 * margin keeps this safe for a future multi-replica setup, where a booting
 * replica must not fail a run genuinely in flight elsewhere.
 */
export const STALE_RUNNING_THRESHOLD_MS = 6 * 60 * 60 * 1000;

/** Flip orphaned RUNNING rows to FAILED. Called once at startup. */
export async function reapStaleRunningJobs(
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_RUNNING_THRESHOLD_MS);
  const { count } = await db.jobRun.updateMany({
    where: { status: "RUNNING", startedAt: { lt: cutoff } },
    data: {
      status: "FAILED",
      finishedAt: now,
      error:
        "Marked as failed at startup: the run was still RUNNING hours after it started, " +
        "so the process that owned it exited without finishing (crash, OOM kill, or forced restart).",
    },
  });
  if (count > 0) {
    console.warn(`[Jobs] Reaped ${count} stale RUNNING JobRun row(s).`);
  }
  return count;
}
