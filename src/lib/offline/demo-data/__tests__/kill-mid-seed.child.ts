/**
 * Child process of `kill-mid-seed.test.ts`: opens the offline database in
 * OPENPAIRING_DATA_DIR, creates the local owner, prints the row count of every
 * table (the baseline), starts the demo-data load and prints the progress
 * until the parent kills it (SIGKILL, mid-seed). Run with tsx.
 *
 * Finding 100: the kill point must not depend on speed. With
 * `KILL_MID_SEED_PAUSE_AT=<n>` (set by the test only) this script wraps the
 * PGlite instance's one statement entry (`execProtocolRaw`, which every query
 * and transaction statement goes through): the first statement issued once
 * the load reports `done >= n` never returns, and `PAUSED <done>` is
 * printed. The load is then stopped mid-seed (possibly inside a transaction)
 * until the parent's SIGKILL — however fast or slow the machine. No product
 * code changes: the wrap lives only in this child.
 */
import { db } from "@/lib/db";
import { getOfflinePGlite } from "@/lib/offline/prisma-adapter";
import { demoDataStatus, startDemoDataLoad } from "../service";
import { countEveryTable } from "./table-counts";

/** The demo-data job's progress, read synchronously from the service's process-wide slot. */
function jobDone(): number | null {
  const slot = (globalThis as unknown as Record<symbol, { job: { kind: string; progress: { done: number } } | null } | undefined>)[
    Symbol.for("openpairing.offline.demoDataJob")
  ];
  return slot?.job?.kind === "load" ? slot.job.progress.done : null;
}

async function installPause(pauseAt: number): Promise<void> {
  const pg = (await getOfflinePGlite()) as unknown as { execProtocolRaw: (...args: unknown[]) => Promise<unknown> };
  const original = pg.execProtocolRaw.bind(pg);
  let paused = false;
  pg.execProtocolRaw = (...args: unknown[]) => {
    const done = jobDone();
    if (paused || (done !== null && done >= pauseAt)) {
      if (!paused) process.stdout.write(`PAUSED ${done}\n`);
      paused = true;
      return new Promise(() => {}); // held until the parent's SIGKILL
    }
    return original(...args);
  };
}

async function main() {
  const owner = await db.user.create({
    data: { email: "owner@offline.local", name: "Owner", role: "ADMIN", isSystemAdmin: true },
  });
  process.stdout.write(`BASELINE ${JSON.stringify(await countEveryTable(db))}\n`);
  const pauseAt = Number(process.env.KILL_MID_SEED_PAUSE_AT);
  if (Number.isInteger(pauseAt) && pauseAt > 0) await installPause(pauseAt);
  const outcome = await startDemoDataLoad(owner.id);
  process.stdout.write(`STARTED ${JSON.stringify(outcome)}\n`);
  setInterval(async () => {
    const status = await demoDataStatus();
    process.stdout.write(`STATUS ${JSON.stringify(status)}\n`);
  }, 100);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
