// FIFO queue: at most one rating-list sync (DWZ or FIDE, any list type) runs
// at a time within this Node process. Two large imports running side-by-side
// would exceed the 1 GB prod container even though each individually is
// bounded — see docs/plans/fide-elo-import.md "Why this is OOM-sensitive."
//
// Concurrent callers QUEUE rather than silently skip. The old fail-fast
// behavior caused prod's boot-time catch-up to lose the race against DWZ
// every time, so FIDE_RAPID and FIDE_BLITZ never imported. Queueing keeps
// the OOM guarantee (still one in flight) while ensuring every caller
// eventually runs.
//
// Two layers of serialization:
//  1. The in-memory FIFO below — cheap, deterministic ordering within one
//     Node process (the common case: all of the app's crons and routes).
//  2. A DB-row lease with TTL (sync-lease.ts), taken AFTER winning the FIFO
//     turn — serializes across processes, e.g. a one-shot import script
//     (scripts/import-portal64-dump.ts) running alongside the app. Not a
//     Postgres advisory lock: those are session-scoped and Prisma's pool can
//     split acquire/release across connections.

import { withSyncLease } from "./sync-lease";

// Tail of the FIFO chain. Each caller awaits this, then installs its own
// "done" promise as the new tail before running fn().
let tail: Promise<unknown> = Promise.resolve();

// Label of the sync currently holding the lock, or null when idle. Captured
// synchronously at enqueue time so a queued caller can log who they're
// waiting behind.
let currentHolder: string | null = null;

/**
 * Serialize all rating-list sync runs (DWZ + FIDE) so two large imports
 * never run at the same time. Concurrent callers queue and run in FIFO
 * order — there is no "skip when locked" path. The returned promise
 * resolves with fn()'s result once this caller's turn comes up.
 *
 * Single-process / per-Node-instance. JavaScript's single-thread / await
 * model guarantees the synchronous tail-swap below is race-free.
 */
export async function withRatingListSyncLock<T>(
  label: string,
  log: (line: string) => void,
  fn: () => Promise<T>,
): Promise<T> {
  // Capture predecessor and the current holder atomically (synchronously)
  // BEFORE awaiting anything. This is what makes the FIFO order deterministic
  // with respect to call order.
  const predecessor = tail;
  const holderAtEnqueue = currentHolder;

  // Install ourselves as the new tail so the next caller waits on us.
  // We swallow errors on the chain promise — fn()'s rejection still
  // propagates through the returned promise to *this* caller's await,
  // but it must NOT poison the chain for the next caller.
  let releaseTurn!: () => void;
  tail = new Promise<void>((resolve) => {
    releaseTurn = resolve;
  });

  if (holderAtEnqueue !== null) {
    log(
      `[${label}] Another rating-list sync (${holderAtEnqueue}) is in progress; queued, waiting for lock.`,
    );
  }

  try {
    // Swallow predecessor errors — they're already reported through whichever
    // caller owned that promise. Waiting on them only re-throws into our
    // unrelated context.
    await predecessor.catch(() => undefined);
    currentHolder = label;
    return await withSyncLease(label, log, fn);
  } finally {
    currentHolder = null;
    releaseTurn();
  }
}
