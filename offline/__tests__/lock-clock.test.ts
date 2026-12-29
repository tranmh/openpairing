/**
 * Finding 33, settled in Phase 5 E: the lock's two clock rules (a break lock
 * older than 30 s, a half-written lock older than 10 s) when the clock JUMPS
 * — a laptop resumed from sleep, a time-zone / NTP correction, a dead CMOS
 * battery. Liveness itself uses no clock (endpoints, finding 26); these two
 * rules only clean up after a launcher that died in a microsecond window.
 *
 * Forward jump: things age sooner — harmless, the windows guarded are a read
 * + an unlink and one write. Backward jump: a timestamp "in the future";
 * without `clockAged` a dead breaker's `.break` would block every start until
 * the clock caught up (hours). Measured here with the real files and mtimes.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireLock, BREAK_LOCK_STALE_MS, clockAged, lockIsLive, newInstanceId, readLock, WRITING_GRACE_MS, type LockDeps } from "../launcher/lock";

let dir: string;
let lockFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-lock-clock-"));
  lockFile = path.join(dir, "openpairing.lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const deps = (now = () => Date.now()): LockDeps => ({ isAlive: () => false, probe: async () => "dead", now, sleep: async () => {} });
const owner = () => ({ version: "1.0", nonce: newInstanceId() });
const HOUR = 3_600_000;

describe("clockAged", () => {
  it("past the limit either way; inside it (incl. small skew) not", () => {
    expect(clockAged(0, 10_000)).toBe(false);
    expect(clockAged(9_999, 10_000)).toBe(false);
    expect(clockAged(-9_999, 10_000)).toBe(false);
    expect(clockAged(10_000, 10_000)).toBe(true);
    expect(clockAged(-HOUR, 10_000)).toBe(true);
  });
});

describe("the clock jumped BACK an hour (the files carry times from the future)", () => {
  it("a dead breaker's break lock is removed at once and the start goes on", async () => {
    writeFileSync(lockFile, JSON.stringify({ pid: 11, nonce: "old", version: "x", startedAt: "" }));
    mkdirSync(`${lockFile}.break`);
    const future = new Date(Date.now() + HOUR);
    utimesSync(`${lockFile}.break`, future, future);
    expect((await acquireLock(lockFile, owner(), deps())).ok).toBe(true);
    expect(existsSync(`${lockFile}.break`)).toBe(false);
  });

  it("a half-written lock (the O_EXCL fallback, its writer dead) is stale, not live for an hour", async () => {
    writeFileSync(lockFile, "");
    const future = new Date(Date.now() + HOUR);
    utimesSync(lockFile, future, future);
    expect(await lockIsLive(readLock(lockFile), deps())).toBe(false);
    expect((await acquireLock(lockFile, owner(), deps())).ok).toBe(true);
  });
});

describe("the clock jumped FORWARD an hour", () => {
  it("a lock held by a live launcher stays held: liveness is the endpoint, not a time", async () => {
    const first = await acquireLock(lockFile, owner(), { ...deps(), isAlive: () => true, probe: async () => "alive" });
    if (!first.ok) throw new Error("not taken");
    const later = () => Date.now() + HOUR;
    const second = await acquireLock(lockFile, owner(), { ...deps(later), isAlive: () => true, probe: async () => "alive" });
    expect(second.ok).toBe(false);
    first.lock.release();
  });

  it("a lock being written right now ages sooner — the only effect; the grace still covers a write (ms against 10 s)", async () => {
    writeFileSync(lockFile, "");
    expect(await lockIsLive(readLock(lockFile), deps())).toBe(true);
    expect(await lockIsLive(readLock(lockFile, { now: () => Date.now() + WRITING_GRACE_MS + 1 }), deps())).toBe(false);
    expect(BREAK_LOCK_STALE_MS).toBeGreaterThan(WRITING_GRACE_MS);
  });
});
