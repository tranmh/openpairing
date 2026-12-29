/**
 * Windows' transient sharing refusals (docs/plans/offline-single-binary.md,
 * finding 90): another program — a virus scanner, a backup or sync tool, a
 * second launcher reading a file — holds a file open, and a rename, an
 * unlink or an exclusive create fails with EPERM / EACCES / EBUSY for a
 * moment. Only those codes are retried, with a bounded growing pause; any
 * other error (ENOSPC, EROFS, ENOENT …) is thrown at once. An exhausted
 * retry is thrown with `fileBusy: true`, which the launcher reports as
 * DATA_DIR_BUSY, not as "not writable". The one definition: the launcher's
 * lock (`offline/launcher/lock.ts`, sync) and the backups (async) use it.
 */

const RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Whether an error is one of Windows' transient sharing refusals (another program has the file open). */
export function isTransientFsError(err: unknown): boolean {
  return RETRY_CODES.has((err as NodeJS.ErrnoException)?.code ?? "");
}

export const TRANSIENT_RETRY_BUDGET_MS = 15_000;

export interface AsyncRetryDeps {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  budgetMs?: number;
}

/** `op` retried on the transient codes only (pauses 20 → 500 ms) for `budgetMs`. */
export async function retryTransient<T>(op: () => Promise<T>, deps: AsyncRetryDeps = {}): Promise<T> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const until = now() + (deps.budgetMs ?? TRANSIENT_RETRY_BUDGET_MS);
  for (let pause = 20; ; pause = Math.min(500, pause * 2)) {
    try {
      return await op();
    } catch (err) {
      if (!isTransientFsError(err)) throw err;
      if (now() >= until) throw Object.assign(err as object, { fileBusy: true });
      await sleep(Math.min(pause, Math.max(1, until - now())));
    }
  }
}
