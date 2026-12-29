/**
 * A clean stop of the offline server (docs/plans/offline-single-binary.md,
 * Phase 2): on SIGINT (Ctrl-C), SIGTERM and SIGHUP (on Windows: the console
 * window closed) the database is closed — PGlite waits for a running
 * transaction, then shuts PostgreSQL down with a checkpoint, so the next
 * start opens it without crash recovery — and the process exits 0.
 *
 * Only when Next's own signal handling is off (`NEXT_MANUAL_SIG_HANDLE`, set
 * by the launcher): Next's handler would `process.exit` before the close. A
 * development server in the profile keeps Next's handling as before.
 *
 * The launcher's server mode turns its "stop" message and a lost launcher
 * into SIGTERM (`offline/launcher/server-mode.ts`), so this is the one stop
 * path.
 */

export const SHUTDOWN_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** After this the process exits even if the close hangs. */
export const SHUTDOWN_TIMEOUT_MS = 15_000;

export interface ShutdownDeps {
  close(): Promise<void>;
  exit(code: number): void;
  log(message: string): void;
  on(signal: (typeof SHUTDOWN_SIGNALS)[number], handler: () => void): void;
  timeoutMs?: number;
}

export function offlineOwnsSignals(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return Boolean(env.NEXT_MANUAL_SIG_HANDLE);
}

/** Registers the handlers; returns the stop function (idempotent: a second signal does nothing). */
export function installOfflineShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  let stopping: Promise<void> | null = null;
  const stop = (signal: string): Promise<void> => {
    stopping ??= (async () => {
      const t0 = Date.now();
      deps.log(`[offline] ${signal}: closing the database ...`);
      let code = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), deps.timeoutMs ?? SHUTDOWN_TIMEOUT_MS);
      });
      try {
        const outcome = await Promise.race([deps.close().then(() => "closed" as const), timeout]);
        if (outcome === "timeout") {
          code = 1;
          deps.log("[offline] the database did not close in time; exiting anyway");
        } else {
          deps.log(`[offline] database closed in ${Date.now() - t0} ms`);
        }
      } catch (err) {
        code = 1;
        deps.log(`[offline] closing the database failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        if (timer) clearTimeout(timer);
      }
      deps.exit(code);
    })();
    return stopping;
  };
  for (const signal of SHUTDOWN_SIGNALS) deps.on(signal, () => void stop(signal));
  return stop;
}
