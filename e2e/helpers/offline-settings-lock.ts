/**
 * One cross-worker lock for the specs that change, or depend on, the global
 * runtime settings `offline.syncEnabled` and `offline.statsEnabled`
 * (docs/plans/offline-arbiter-activity.md). Playwright runs spec files in
 * parallel workers against one server; two specs holding different values of
 * one global switch at the same time fail each other. Every such describe
 * (or test) takes this lock first, snapshots the settings, sets what it
 * needs, and restores the snapshot before it lets go — no test re-flips a
 * setting another test set.
 *
 * A file lock, not a database advisory lock: in the offline profile the
 * database is PGlite, ONE session (src/lib/offline/CLAUDE.md), and a
 * connection held for a whole describe would stall every other direct-DB
 * helper. Workers always run on the machine of the run, so a file in the
 * temp directory, keyed by the server under test (BASE_URL), serialises
 * exactly the runs that share a server.
 *
 * The lock file holds the owner's pid. A file whose pid no longer runs
 * (a worker killed mid-test) is stale and is removed — under a second,
 * short-lived "break" file, so two waiters can never remove each other's
 * fresh lock.
 */
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "@playwright/test";

/** How long a describe waits for the lock (the longest holder: the ui banner spec, 15 min). */
export const OFFLINE_SETTINGS_LOCK_WAIT_MS = 20 * 60_000;
const POLL_MS = 250;
/** A break file older than this belongs to a process that died inside the few statements it guards. */
const BREAK_STALE_MS = 30_000;

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const LOCK = path.join(
  tmpdir(),
  `openpairing-e2e-offline-settings-${createHash("sha256").update(BASE_URL).digest("hex").slice(0, 12)}.lock`,
);
const BREAK = `${LOCK}.break`;

let held = false;

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Create `file` exclusively with this pid; false when it exists. */
function tryCreate(file: string): boolean {
  try {
    const fd = openSync(file, "wx");
    try {
      writeSync(fd, String(process.pid));
    } finally {
      closeSync(fd);
    }
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

function ownerOf(file: string): number | null {
  try {
    return Number.parseInt(readFileSync(file, "utf8"), 10);
  } catch {
    return null; // gone meanwhile
  }
}

/** Remove the lock when its owner is dead; only ever under the break file. */
function breakIfStale(): void {
  if (!tryCreate(BREAK)) {
    try {
      if (Date.now() - statSync(BREAK).mtimeMs > BREAK_STALE_MS) unlinkSync(BREAK);
    } catch {
      // released meanwhile
    }
    return;
  }
  try {
    const owner = ownerOf(LOCK);
    if (owner !== null && !alive(owner)) unlinkSync(LOCK);
  } finally {
    unlinkSync(BREAK);
  }
}

function releaseSync(): void {
  if (!held) return;
  held = false;
  if (ownerOf(LOCK) === process.pid) unlinkSync(LOCK);
}

process.on("exit", releaseSync);

/**
 * Take the lock (waiting up to OFFLINE_SETTINGS_LOCK_WAIT_MS) and return its
 * release. Call it in the `beforeAll` (or at the start of the test) before
 * reading the settings' snapshot; call the release after restoring it. The
 * running hook's / test's timeout is extended by the time spent waiting.
 */
export async function lockOfflineSettings(): Promise<() => void> {
  if (held) throw new Error("offline settings lock: already held by this worker (release it in afterAll / finally)");
  const info = test.info();
  const timeout = info.timeout;
  if (timeout > 0) info.setTimeout(timeout + OFFLINE_SETTINGS_LOCK_WAIT_MS);
  const started = Date.now();
  for (;;) {
    if (tryCreate(LOCK)) break;
    breakIfStale();
    if (Date.now() - started > OFFLINE_SETTINGS_LOCK_WAIT_MS) {
      throw new Error(`offline settings lock: not free after ${OFFLINE_SETTINGS_LOCK_WAIT_MS} ms (${LOCK}, owner pid ${ownerOf(LOCK)})`);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  held = true;
  // The hook / test keeps its own budget for the work, plus the wait.
  if (timeout > 0) info.setTimeout(timeout + (Date.now() - started));
  return releaseSync;
}
