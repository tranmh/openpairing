/**
 * The server process of the binary (docs/plans/offline-single-binary.md,
 * Phase 2).
 *
 * Why the binary starts itself again instead of running the server in the
 * launcher's process or spawning `node server.js`: a Node single executable
 * runs its embedded script and nothing else — `process.execPath` is the
 * binary, not a `node` that takes a script — and a separate process lets the
 * launcher capture the server's output into a rotated log, stay responsive
 * while the server starts, and stop it cleanly. So the launcher spawns
 * `process.execPath` with `OPENPAIRING_LAUNCHER_SERVER=<app dir>` and an IPC
 * channel; the embedded script sees the variable and comes here, which loads
 * the unpacked `server.js` through `module.createRequire` (the documented way
 * for a single executable to load a file from disk: its own `require` only
 * knows built-in modules).
 *
 * Before anything that may open the database, the child listens on its
 * own liveness endpoint (`OPENPAIRING_LAUNCHER_ENDPOINT`, answering the
 * launcher's instance id `OPENPAIRING_LAUNCHER_INSTANCE`), tells the
 * launcher `{ type: "listening" }`, and waits for `{ type: "go" }`. The
 * single-instance lock names that endpoint from its creation (`lock.ts`,
 * invariant (I); finding 90: the lock is never rewritten), so a contender
 * that finds the launcher dead probes the server here. A launcher lost before "go" means exit
 * without loading the server.
 *
 * Stop: the launcher's `{ type: "stop" }` message and a lost launcher (the
 * IPC channel closes, also when the launcher is killed) both become SIGTERM,
 * which the offline start-up turns into closing the database and exiting
 * (`src/lib/offline/shutdown.ts`). If nothing exits within
 * `ORPHAN_EXIT_MS`, the process exits anyway: a server must never outlive
 * its launcher (the single-instance lock relies on it).
 */
import { createRequire } from "node:module";
import path from "node:path";
import { listenEndpoint } from "./endpoint";

export const SERVER_ROLE_VAR = "OPENPAIRING_LAUNCHER_SERVER";
export const SERVER_ENDPOINT_VAR = "OPENPAIRING_LAUNCHER_ENDPOINT";
export const SERVER_INSTANCE_VAR = "OPENPAIRING_LAUNCHER_INSTANCE";
export const ORPHAN_EXIT_MS = 30_000;

export interface StopMessage {
  type: "stop";
}

export function isStopMessage(m: unknown): m is StopMessage {
  return typeof m === "object" && m !== null && (m as { type?: unknown }).type === "stop";
}

export function isGoMessage(m: unknown): boolean {
  return typeof m === "object" && m !== null && (m as { type?: unknown }).type === "go";
}

export function isListeningMessage(m: unknown): boolean {
  return typeof m === "object" && m !== null && (m as { type?: unknown }).type === "listening";
}

export async function runServerMode(appDir: string): Promise<void> {
  const endpoint = process.env[SERVER_ENDPOINT_VAR];
  const instance = process.env[SERVER_INSTANCE_VAR];
  delete process.env[SERVER_ROLE_VAR];
  delete process.env[SERVER_ENDPOINT_VAR];
  delete process.env[SERVER_INSTANCE_VAR];
  if (typeof process.send !== "function" || !endpoint || !instance) {
    process.stderr.write("the server role runs only under the launcher\n");
    process.exit(1);
  }
  let started = false;
  const requestStop = () => {
    if (!started) process.exit(0); // nothing loaded: nothing to close
    // The offline start-up's handler (installed once the start-up ran).
    if (process.listenerCount("SIGTERM") > 0) process.emit("SIGTERM", "SIGTERM");
    else process.exit(0);
    setTimeout(() => process.exit(1), ORPHAN_EXIT_MS).unref();
  };
  process.on("disconnect", requestStop);
  try {
    await listenEndpoint([endpoint], instance);
  } catch (err) {
    process.stderr.write(`the server's liveness endpoint ${endpoint} could not be opened: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  await new Promise<void>((resolve) => {
    process.on("message", (m) => {
      if (isGoMessage(m)) resolve();
      else if (isStopMessage(m)) requestStop();
    });
    process.send!({ type: "listening" });
  });
  started = true;
  // The channel must not keep the process alive by itself.
  process.channel?.unref();
  process.chdir(appDir);
  const serverJs = path.join(appDir, "server.js");
  createRequire(serverJs)(serverJs);
}
