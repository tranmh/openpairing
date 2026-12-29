/**
 * Waiting for the server (docs/plans/offline-single-binary.md, Phase 2):
 * `GET /api/health` answers 200 once the database is open and migrated.
 */
import http from "node:http";

/** One health request: true on 200 within `timeoutMs`. */
export function healthOk(port: number, host: string, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: "/api/health", timeout: timeoutMs, headers: { accept: "application/json" } }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

export type WaitOutcome = "healthy" | "stopped" | "timeout";

/**
 * Polls until healthy, until `stopped()` says to give up (the server exited,
 * a start error was handed over), or until `timeoutMs`.
 */
export async function waitForHealth(
  port: number,
  host: string,
  stopped: () => boolean,
  { timeoutMs = 180_000, intervalMs = 250, check = healthOk } = {},
): Promise<WaitOutcome> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (stopped()) return "stopped";
    if (await check(port, host)) return "healthy";
    if (stopped()) return "stopped";
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return "timeout";
}
