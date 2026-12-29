/**
 * One server per data directory (docs/plans/offline-single-binary.md, Phase 2,
 * findings 26 / 27). Two PGlite processes on one database directory would
 * corrupt it, so this must never let two launchers both hold one lock. The
 * same lock guards `<home>/maintenance.lock` (unpacking / removing app
 * directories, `app-users.ts`).
 *
 * The lock file (`<data dir>/openpairing.lock`) names its holder: the
 * launcher's instance id (`nonce`, random per start), the launcher's
 * liveness endpoint, and — once started — the server's endpoint, pid and
 * port (`endpoint.ts`). It is created atomically with its whole content
 * (written to a temporary file, then hard-linked to the lock name: `link`
 * fails if the name exists; on a file system without hard links `O_EXCL`
 * create + write) — exactly one creator wins.
 *
 * **Why two launchers can never both hold the lock.** The invariant:
 *
 *   (I) every process that may open the database is either the launcher
 *       named by the lock, which listens on the lock's `endpoint` from
 *       before it creates the lock until it ends, or a server child that
 *       listens on the lock's `serverEndpoint` from before it is allowed to
 *       open the database until it ends.
 *
 * It holds because (a) the launcher opens its endpoint first and creates the
 * lock afterwards (`launcher.ts`); (b) the lock names the server child's
 * endpoint from its creation (the name is fixed by the data directory and
 * the instance id); the child opens it, reports "listening", and only then
 * gets "go" — before "go" the child loads nothing that touches the
 * database (`server-mode.ts`); a child whose launcher dies before "go"
 * exits. Endpoints close only when their process ends, and their names are
 * unique per start, so one found dead stays dead.
 *
 * A contender removes a lock only when, for the lock content R it read, the
 * operating system reported **every** endpoint named in R as having no
 * listener (`probeEndpoint` → "dead": ENOENT / ECONNREFUSED; an endpoint
 * that answers, times out or is busy counts as alive), and the lock still
 * reads R when it is removed (re-read under the break lock below). By (I),
 * at the probe time no process named in R was alive; a child not yet named
 * in R had no "go" and can never get one (its launcher is dead); so nobody
 * can be using the database through this lock. The pids in the lock play no
 * part in this decision: a pid that a reboot gave to another program cannot
 * make a dead lock look alive any more (finding 26), and no clock or grace
 * period is involved.
 *
 * Assumption: every launcher on one data directory sees the same endpoint
 * namespace — one machine, one view of the file system (the named-pipe
 * namespace is machine-wide on Windows; on Linux the socket sits in the
 * data directory itself whenever its path fits).
 *
 * Details:
 * - The break: two contenders may both see the same dead lock; the first
 *   replaces it, and the second must not then delete the new one. So a
 *   breaker takes the break lock (`<lock>.break`, `mkdir`, atomic), reads the
 *   lock AGAIN under it, and deletes it only if it is byte for byte the dead
 *   one it probed; then it releases the break lock and competes with
 *   everybody else. The break lock is held for a read and an unlink; one
 *   older than `BREAK_LOCK_STALE_MS` (its breaker died in between) is removed.
 * - A lock without endpoints (written by a launcher of Phase 2) falls back
 *   to the pids, as before.
 * - A lock still being written (only possible with the `O_EXCL` fallback:
 *   empty / half a JSON) counts as live for `WRITING_GRACE_MS`.
 *
 * **The lock file is written once and never replaced (finding 90).** Windows
 * refuses to rename a file over one another process has open — measured in
 * the VM: a Node reader holding the lock makes the replacing `rename` fail
 * with EPERM, a reader polling every 500 ms fails one replace in ~200 — and
 * a second launcher, a virus scanner or a backup tool may read the lock at
 * any time. The Phase 2 design rewrote the lock twice (server endpoint, then
 * port); a replace that kept failing for its whole 15 s budget killed the
 * winning launcher (exit 1) while the loser waited for it (exit 11). Now:
 * - the server's endpoint is known before the server exists (derived from
 *   the data directory and the instance id, `endpointCandidates(…)[0]`), so
 *   the lock names it from its creation — invariant (I) without an update;
 * - what is learnt later (the port the server answers on, its pid) goes into
 *   a second write-once file `<lock>.<nonce>.ready`, created exclusively
 *   after the server answered; a reader merges it (a half-written or
 *   unreadable one reads as "not ready yet");
 * - transient sharing errors (EPERM / EBUSY / EACCES) on create / unlink are
 *   retried with a bounded, growing pause (`retryTransientSync`); every
 *   other error is thrown at once.
 */
import { randomBytes } from "node:crypto";
import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { isTransientFsError } from "../../src/lib/offline/backups/fs-retry";
import { probeEndpoint, type ProbeResult } from "./endpoint";

export interface LockInfo {
  pid: number;
  serverPid?: number;
  port?: number;
  version: string;
  startedAt: string;
  /** The holder's instance id: what its endpoints answer. */
  nonce: string;
  /** The launcher's liveness endpoint (`endpoint.ts`). */
  endpoint?: string;
  /** The server child's liveness endpoint, written before it may open the database. */
  serverEndpoint?: string;
}

export interface LockDeps {
  isAlive(pid: number): boolean;
  probe(address: string, id: string): Promise<ProbeResult>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const WRITING_GRACE_MS = 10_000;

/**
 * Whether a file's age (now − its mtime) is past `limit` — also when the
 * clock jumped BACK (finding 33, Phase 5 E): a negative age beyond the limit
 * is a timestamp from "the future", i.e. written before the jump, not a file
 * being written right now. Without it, a dead breaker's `<lock>.break` (or a
 * half-written lock of the `O_EXCL` fallback) would block every start until
 * the clock caught up again — hours after a back jump. A forward jump only
 * ages things sooner: the windows these limits guard are a read + an unlink
 * (break lock) and one write (lock), microseconds against 30 s / 10 s.
 */
export function clockAged(ageMs: number, limit: number): boolean {
  return ageMs >= limit || ageMs <= -limit;
}
export const BREAK_LOCK_STALE_MS = 30_000;

/** `process.kill(pid, 0)`: alive unless the process does not exist (EPERM = alive, someone else's). */
export function processIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export const defaultLockDeps: LockDeps = {
  isAlive: processIsAlive,
  probe: (address, id) => probeEndpoint(address, id),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export type LockRead =
  | { kind: "absent" }
  | { kind: "writing"; ageMs: number }
  | { kind: "held"; info: LockInfo; raw: string };

export function readLock(file: string, deps: Pick<LockDeps, "now"> = defaultLockDeps): LockRead {
  let raw: string;
  let mtime: number;
  try {
    raw = readFileSync(file, "utf8");
    mtime = statSync(file).mtimeMs;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { kind: "absent" };
    // Windows: held without read sharing by another program for a moment.
    if (code === "EPERM" || code === "EBUSY" || code === "EACCES") return { kind: "writing", ageMs: 0 };
    throw err;
  }
  try {
    const info = JSON.parse(raw) as LockInfo;
    if (typeof info.pid === "number" && typeof info.nonce === "string") return { kind: "held", info: { ...info, ...readReady(file, info.nonce) }, raw };
  } catch {
    // fall through
  }
  return { kind: "writing", ageMs: deps.now() - mtime };
}

/** The holder's write-once readiness facts (`<lock>.<nonce>.ready`). */
export interface ReadyFacts {
  port: number;
  serverPid?: number;
}

export function readyFile(file: string, nonce: string): string {
  return `${file}.${nonce}.ready`;
}

/** The ready facts of `nonce`, or nothing: absent, being written, held by another program — "not ready yet". */
function readReady(file: string, nonce: string): Partial<ReadyFacts> {
  try {
    const facts = JSON.parse(readFileSync(readyFile(file, nonce), "utf8")) as Partial<ReadyFacts>;
    const out: Partial<ReadyFacts> = {};
    if (Number.isInteger(facts.port) && (facts.port as number) > 0) out.port = facts.port;
    if (Number.isInteger(facts.serverPid) && (facts.serverPid as number) > 0) out.serverPid = facts.serverPid;
    return out;
  } catch {
    return {};
  }
}

/** The endpoints a lock names (none: a lock of a launcher before finding 26). */
export function lockEndpoints(info: LockInfo): string[] {
  return [info.endpoint, info.serverEndpoint].filter((e): e is string => typeof e === "string" && e.length > 0);
}

/**
 * Whether a read lock belongs to a running instance: some named endpoint
 * does not report "dead". Without endpoints: either pid alive.
 */
export async function lockIsLive(read: LockRead, deps: Pick<LockDeps, "isAlive" | "probe">): Promise<boolean> {
  if (read.kind === "absent") return false;
  if (read.kind === "writing") return !clockAged(read.ageMs, WRITING_GRACE_MS);
  const endpoints = lockEndpoints(read.info);
  if (endpoints.length === 0) {
    return deps.isAlive(read.info.pid) || (read.info.serverPid !== undefined && deps.isAlive(read.info.serverPid));
  }
  const results = await Promise.all(endpoints.map((e) => deps.probe(e, read.info.nonce)));
  return results.some((r) => r !== "dead");
}

export interface HeldLock {
  info: LockInfo;
  /**
   * Records that the server answers (port, pid) — a second, write-once file
   * beside the lock, never a rewrite of the lock (finding 90). Once.
   */
  markReady(facts: ReadyFacts): void;
  /** Removes the lock (and its ready file) if it is still ours. */
  release(): void;
}

export type AcquireResult = { ok: true; lock: HeldLock } | { ok: false; holder: LockRead };

/** Whether an error is one of Windows' transient sharing refusals — one definition with the backups' (`fs-retry.ts`). */
export { isTransientFsError };

/** How long a file operation on the lock keeps trying (Windows: a scanner or a reader may hold it). */
export const RENAME_RETRY_BUDGET_MS = 15_000;

export interface RetryDeps {
  sleep?: (ms: number) => void;
  now?: () => number;
  budgetMs?: number;
}

/**
 * Runs `op`, retrying Windows' transient sharing refusals (EPERM / EACCES /
 * EBUSY) for `budgetMs` with a growing pause (20 → 500 ms), sleeping, not
 * spinning; every other error, and the last transient one after the budget,
 * is thrown. Measured in the VM: Defender or a reader can hold a fresh file
 * for longer than a second.
 */
export function retryTransientSync<T>(op: () => T, { sleep = sleepSync, now = Date.now, budgetMs = RENAME_RETRY_BUDGET_MS }: RetryDeps = {}): T {
  const until = now() + budgetMs;
  for (let pause = 20; ; pause = Math.min(500, pause * 2)) {
    try {
      return op();
    } catch (err) {
      if (!isTransientFsError(err)) throw err;
      // The budget is spent: say so (`failure.ts` maps it to DATA_DIR_BUSY, not to "not writable").
      if (now() >= until) throw Object.assign(err as object, { fileBusy: true });
      sleep(Math.min(pause, Math.max(1, until - now())));
    }
  }
}

/**
 * Replaces `to` by `from` (the `running/` entries of `app-users.ts`; no
 * longer the lock). Windows refuses to replace a file another process has
 * open: retried as `retryTransientSync`.
 */
export function renameWithRetrySync(
  from: string,
  to: string,
  { rename = renameSync, sleep = sleepSync, now = Date.now, budgetMs = RENAME_RETRY_BUDGET_MS }: { rename?: (a: string, b: string) => void } & RetryDeps = {},
): void {
  retryTransientSync(() => rename(from, to), { sleep, now, budgetMs });
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Creates `file` exclusively with `content`, flushed (no rename: nothing is replaced). */
function writeOnceSync(file: string, content: string): void {
  const fd = openSync(file, "wx", 0o600);
  try {
    writeSync(fd, content);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Unlinks `file`; absent is fine; transient sharing refusals retried. */
function unlinkWithRetrySync(file: string, deps: RetryDeps = {}): void {
  retryTransientSync(() => {
    try {
      unlinkSync(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }, deps);
}

function heldLock(file: string, info: LockInfo): HeldLock {
  let ready: string | null = null;
  return {
    info,
    markReady(facts) {
      if (ready) throw new Error("markReady: already marked");
      const target = readyFile(file, info.nonce);
      retryTransientSync(() => writeOnceSync(target, JSON.stringify(facts)));
      ready = target;
      Object.assign(info, facts);
    },
    release() {
      // A stopping launcher: a few seconds are enough; a lock left behind is broken by the next start (dead endpoints).
      const deps = { budgetMs: 5_000 };
      const read = readLock(file);
      if (read.kind === "held" && read.info.nonce === info.nonce) unlinkWithRetrySync(file, deps);
      try {
        unlinkWithRetrySync(readyFile(file, info.nonce), deps);
      } catch {
        // left for the next holder's clean-up
      }
    },
  };
}

/**
 * Removes what earlier holders left beside the lock: ready files, the
 * temporary files of the create (`.new`) and of Phase 2's rewrite (`.tmp`) —
 * every one not of `keepNonce`. Called by the holder right after it took
 * the lock (nobody else writes them then). Returns the names removed.
 */
export function removeLockLeftovers(file: string, keepNonce: string): string[] {
  const dir = path.dirname(file);
  const base = path.basename(file);
  const removed: string[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return removed;
  }
  for (const name of names) {
    const m = name.startsWith(`${base}.`) ? /^([0-9a-f]+)\.(ready|new|tmp)$/.exec(name.slice(base.length + 1)) : null;
    if (!m || m[1] === keepNonce) continue;
    try {
      unlinkSync(path.join(dir, name));
      removed.push(name);
    } catch {
      // held for a moment, or gone: the next start tries again
    }
  }
  return removed;
}

/** Creates the lock with its whole content in one step (one attempt). */
function tryCreate(file: string, info: LockInfo): boolean {
  const content = JSON.stringify(info);
  const tmp = `${file}.${info.nonce}.new`;
  writeFileSync(tmp, content, { mode: 0o600 });
  try {
    linkSync(tmp, file);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return false;
    // No hard links here (FAT, some network shares): create exclusively and write.
    try {
      writeFileSync(file, content, { flag: "wx", mode: 0o600 });
      return true;
    } catch (err2) {
      if ((err2 as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw err2;
    }
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

/**
 * Removes the lock if — re-read under the break lock — it is still byte for
 * byte the dead one probed before (`seen`).
 */
function breakDead(file: string, seen: LockRead, deps: Pick<LockDeps, "now">): void {
  const breaker = `${file}.break`;
  try {
    mkdirSync(breaker);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    try {
      if (clockAged(deps.now() - statSync(breaker).mtimeMs, BREAK_LOCK_STALE_MS)) rmdirSync(breaker);
    } catch {
      // gone meanwhile
    }
    return; // someone else is breaking it: look again
  }
  try {
    const again = readLock(file, deps);
    const same =
      (again.kind === "held" && seen.kind === "held" && again.raw === seen.raw) ||
      (again.kind === "writing" && seen.kind === "writing" && clockAged(again.ageMs, WRITING_GRACE_MS));
    if (same) {
      try {
        unlinkSync(file);
      } catch (err) {
        // Windows: a reader has it open for a moment — look again.
        if ((err as NodeJS.ErrnoException).code !== "ENOENT" && !isTransientFsError(err)) throw err;
      }
    }
  } finally {
    try {
      rmdirSync(breaker);
    } catch {
      // ignore
    }
  }
}

export interface LockOwner {
  version: string;
  /** The instance id: random per launcher start, what its endpoints answer. */
  nonce: string;
  /** The launcher's endpoint, already listening. */
  endpoint?: string;
  /** The server child's endpoint (known before it is started: `endpointCandidates(…)[0]`). */
  serverEndpoint?: string;
}

/** A fresh instance id. */
export function newInstanceId(): string {
  return randomBytes(12).toString("hex");
}

/**
 * Takes the lock, or reports the live holder. Never waits for a live holder
 * (the caller decides: hand over to the running instance, or wait).
 */
export async function acquireLock(file: string, owner: LockOwner, deps: LockDeps = defaultLockDeps): Promise<AcquireResult> {
  const info: LockInfo = {
    pid: process.pid,
    version: owner.version,
    startedAt: new Date(deps.now()).toISOString(),
    nonce: owner.nonce,
    ...(owner.endpoint ? { endpoint: owner.endpoint } : {}),
    ...(owner.serverEndpoint ? { serverEndpoint: owner.serverEndpoint } : {}),
  };
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (tryCreate(file, info)) return { ok: true, lock: heldLock(file, info) };
    const read = readLock(file, deps);
    if (read.kind === "absent") continue;
    if (await lockIsLive(read, deps)) {
      if (read.kind === "held") return { ok: false, holder: read };
      await deps.sleep(50); // being written: look again shortly
      continue;
    }
    breakDead(file, read, deps);
    await deps.sleep(5 + Math.floor(Math.random() * 20));
  }
  throw Object.assign(new Error(`could not take or read the lock ${file}`), { code: "EBUSY", path: file, fileBusy: true });
}
