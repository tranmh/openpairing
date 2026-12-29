/**
 * One server per data directory (offline/launcher/lock.ts): two PGlite
 * processes on one database would corrupt it.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { endpointCandidates, listenEndpoint, probeEndpoint, type ProbeResult } from "../launcher/endpoint";
import {
  acquireLock,
  BREAK_LOCK_STALE_MS,
  defaultLockDeps,
  lockIsLive,
  newInstanceId,
  readLock,
  WRITING_GRACE_MS,
  type LockDeps,
} from "../launcher/lock";

let dir: string;
let lockFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-lock-"));
  lockFile = path.join(dir, "openpairing.lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const deps = (alive: (pid: number) => boolean, probe: (address: string) => ProbeResult = () => "dead", now = () => Date.now()): LockDeps => ({
  isAlive: alive,
  probe: async (address) => probe(address),
  now,
  sleep: async () => {},
});
const owner = (nonce = newInstanceId()) => ({ version: "1.0", nonce });

/** A pid that existed a moment ago and is gone now. */
function deadPid(): number {
  const r = spawnSync(process.execPath, ["-e", "0"]);
  return r.pid as number;
}

describe("acquireLock", () => {
  it("takes a free lock, writes pid / version / nonce, and releases it", async () => {
    const r = await acquireLock(lockFile, owner(), deps(() => true));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const read = readLock(lockFile);
    expect(read).toMatchObject({ kind: "held", info: { pid: process.pid, version: "1.0" } });
    r.lock.markReady({ serverPid: 42, port: 3001 });
    expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { serverPid: 42, port: 3001 } });
    r.lock.release();
    expect(existsSync(lockFile)).toBe(false);
  });

  it("reports a live holder instead of taking the lock", async () => {
    writeFileSync(lockFile, JSON.stringify({ pid: 4242, nonce: "n", version: "0.9", startedAt: "", port: 3000 }));
    const r = await acquireLock(lockFile, owner(), deps((pid) => pid === 4242));
    expect(r).toMatchObject({ ok: false, holder: { kind: "held", info: { pid: 4242, port: 3000 } } });
  });

  it("a lock without endpoints (Phase 2 launcher): counts as live while its server pid lives, though its launcher died", async () => {
    writeFileSync(lockFile, JSON.stringify({ pid: 1, serverPid: 2, nonce: "n", version: "x", startedAt: "" }));
    const r = await acquireLock(lockFile, owner(), deps((pid) => pid === 2));
    expect(r.ok).toBe(false);
  });

  it("breaks a stale lock (all holders dead) and takes it", async () => {
    writeFileSync(lockFile, JSON.stringify({ pid: 11, serverPid: 12, nonce: "old", version: "x", startedAt: "" }));
    const r = await acquireLock(lockFile, owner(), deps(() => false));
    expect(r.ok).toBe(true);
    expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { pid: process.pid } });
  });

  it("a lock being written (empty) is live for the grace period, then stale", async () => {
    writeFileSync(lockFile, "");
    expect(await lockIsLive(readLock(lockFile), deps(() => false))).toBe(true);
    const old = new Date(Date.now() - WRITING_GRACE_MS - 1000);
    utimesSync(lockFile, old, old);
    expect(await lockIsLive(readLock(lockFile), deps(() => false))).toBe(false);
    expect((await acquireLock(lockFile, owner(), deps(() => false))).ok).toBe(true);
  });

  it("removes an abandoned break lock (its breaker died) and goes on", async () => {
    writeFileSync(lockFile, JSON.stringify({ pid: 11, nonce: "old", version: "x", startedAt: "" }));
    mkdirSync(`${lockFile}.break`);
    const old = new Date(Date.now() - BREAK_LOCK_STALE_MS - 1000);
    utimesSync(`${lockFile}.break`, old, old);
    expect((await acquireLock(lockFile, owner(), deps(() => false))).ok).toBe(true);
    expect(existsSync(`${lockFile}.break`)).toBe(false);
  });

  it("release leaves a lock that is no longer its own", async () => {
    const r = await acquireLock(lockFile, owner(), deps(() => true));
    if (!r.ok) throw new Error("not taken");
    writeFileSync(lockFile, JSON.stringify({ pid: 7, nonce: "someone-else", version: "x", startedAt: "" }));
    r.lock.release();
    expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { nonce: "someone-else" } });
  });
});

describe("liveness by endpoint, not by pid (finding 26)", () => {
  const nowhere = () => path.join(dir, "openpairing-0000000000000000.sock");

  it("a lock whose pid is alive again as another process (here: this test runner) and whose endpoint nobody listens on is broken — at once", async () => {
    writeFileSync(
      lockFile,
      JSON.stringify({ pid: process.pid, serverPid: process.ppid, nonce: "old", version: "x", startedAt: "", endpoint: nowhere(), serverEndpoint: `${nowhere()}-s` }),
    );
    const t0 = Date.now();
    const r = await acquireLock(lockFile, owner(), defaultLockDeps);
    expect(r.ok).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { pid: process.pid, version: "1.0" } });
  });

  it("a holder that listens is respected, whatever its pid", async () => {
    const id = newInstanceId();
    const ep = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id, role: "launcher", env: {} }), id);
    try {
      writeFileSync(lockFile, JSON.stringify({ pid: deadPid(), nonce: id, version: "x", startedAt: "", endpoint: ep.address, port: 3000 }));
      const r = await acquireLock(lockFile, owner(), defaultLockDeps);
      expect(r).toMatchObject({ ok: false, holder: { kind: "held", info: { nonce: id, port: 3000 } } });
    } finally {
      ep.close();
    }
  });

  it("the server's endpoint keeps the lock live after the launcher died (the server is closing the database)", async () => {
    const id = newInstanceId();
    const server = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id, role: "server", env: {} }), id);
    try {
      writeFileSync(lockFile, JSON.stringify({ pid: deadPid(), nonce: id, version: "x", startedAt: "", endpoint: nowhere(), serverEndpoint: server.address }));
      expect((await acquireLock(lockFile, owner(), defaultLockDeps)).ok).toBe(false);
    } finally {
      server.close();
    }
    expect((await acquireLock(lockFile, owner(), defaultLockDeps)).ok).toBe(true);
  });

  it("an endpoint that answers with another id, or not clearly, is judged as such", async () => {
    const other = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id: "abcdabcdabcdabcd99", role: "launcher", env: {} }), "someone-else");
    try {
      expect(await probeEndpoint(other.address, "expected")).toBe("dead");
      expect(await probeEndpoint(other.address, "someone-else")).toBe("alive");
    } finally {
      other.close();
    }
    expect(await probeEndpoint(nowhere(), "x")).toBe("dead");
    // "unknown" (a timeout, a busy pipe) is alive for the lock
    writeFileSync(lockFile, JSON.stringify({ pid: deadPid(), nonce: "n", version: "x", startedAt: "", endpoint: "/x" }));
    expect(await lockIsLive(readLock(lockFile), deps(() => false, () => "unknown"))).toBe(true);
    expect(await lockIsLive(readLock(lockFile), deps(() => true, () => "dead"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("a holder killed with SIGKILL leaves its socket file: refused = dead, the lock is broken", async () => {
    const id = newInstanceId();
    const address = endpointCandidates({ platform: process.platform, dataDir: dir, id, role: "launcher", env: {} })[0];
    const child = spawn(
      process.execPath,
      ["-e", `require("net").createServer(s=>s.end("OPENPAIRING ${id}\\n")).listen(${JSON.stringify(address)},()=>console.log("up"))`],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    await new Promise<void>((r) => child.stdout!.once("data", () => r()));
    writeFileSync(lockFile, JSON.stringify({ pid: child.pid, nonce: id, version: "x", startedAt: "", endpoint: address }));
    expect(await probeEndpoint(address, id)).toBe("alive");
    expect((await acquireLock(lockFile, owner(), defaultLockDeps)).ok).toBe(false);
    child.kill("SIGKILL");
    await new Promise((r) => child.once("exit", r));
    expect(existsSync(address)).toBe(true); // the file stays after a kill
    expect(await probeEndpoint(address, id)).toBe("dead");
    expect((await acquireLock(lockFile, owner(), defaultLockDeps)).ok).toBe(true);
  });
});

/** Starts `n` contender processes, releases them at once, returns their results. */
async function race(n: number, round: number): Promise<{ wins: number; loses: number }> {
  const go = path.join(dir, `go-${round}`);
  const results = path.join(dir, `results-${round}`);
  writeFileSync(results, "");
  const script = path.join(__dirname, "fixtures", "lock-contender.mts");
  const children = Array.from({ length: n }, () =>
    spawn(process.execPath, ["--import", "tsx", script, lockFile, go, results, "400"], { stdio: ["ignore", "ignore", "inherit"] }),
  );
  const exited = Promise.all(children.map((c) => new Promise((r) => c.on("exit", r))));
  for (let i = 0; i < 400 && readFileSync(results, "utf8").split("\n").filter((l) => l.startsWith("READY")).length < n; i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  writeFileSync(go, "");
  await exited;
  const lines = readFileSync(results, "utf8").split("\n");
  return { wins: lines.filter((l) => l.startsWith("WIN")).length, loses: lines.filter((l) => l.startsWith("LOSE")).length };
}

describe("the lock race between processes", () => {
  it("exactly one of three simultaneous starts wins, 20 times — with a stale lock to break each time (alternately: dead pid without endpoint; live foreign pid, dead endpoint)", async () => {
    for (let round = 0; round < 20; round += 1) {
      const stale =
        round % 2 === 0
          ? { pid: deadPid(), nonce: `stale-${round}`, version: "old", startedAt: "" }
          : { pid: process.pid, nonce: `stale-${round}`, version: "old", startedAt: "", endpoint: path.join(dir, `openpairing-dead${round}.sock`) };
      writeFileSync(lockFile, JSON.stringify(stale));
      const { wins, loses } = await race(3, round);
      expect({ round, wins, loses }).toEqual({ round, wins: 1, loses: 2 });
      expect(existsSync(lockFile)).toBe(false);
    }
  }, 180_000);
});

describe("replacing the lock file on Windows (a scanner holding it)", () => {
  it("keeps trying for the whole budget with growing pauses, then succeeds", async () => {
    const { renameWithRetrySync } = await import("../launcher/lock");
    let clock = 0;
    const pauses: number[] = [];
    let failures = 12; // ≈ 3 s of EPERM, far longer than the old 1 s
    renameWithRetrySync("a", "b", {
      rename: () => {
        if (failures-- > 0) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      },
      sleep: (ms) => {
        pauses.push(ms);
        clock += ms;
      },
      now: () => clock,
      budgetMs: 15_000,
    });
    expect(pauses.length).toBe(12);
    expect(pauses.slice(0, 6)).toEqual([20, 40, 80, 160, 320, 500]);
    expect(Math.max(...pauses)).toBe(500);
  });

  it("gives up after the budget, and at once on other errors", async () => {
    const { renameWithRetrySync } = await import("../launcher/lock");
    let clock = 0;
    const eperm = () => {
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    };
    expect(() => renameWithRetrySync("a", "b", { rename: eperm, sleep: (ms) => (clock += ms), now: () => clock, budgetMs: 15_000 })).toThrow("EPERM");
    expect(clock).toBeGreaterThanOrEqual(15_000);
    expect(clock).toBeLessThan(15_600);
    let calls = 0;
    expect(() =>
      renameWithRetrySync("a", "b", {
        rename: () => {
          calls += 1;
          throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
        },
        sleep: () => {},
      }),
    ).toThrow("ENOSPC");
    expect(calls).toBe(1);
  });

  it("really sleeps (no busy loop) on the default clock", async () => {
    const { renameWithRetrySync } = await import("../launcher/lock");
    let n = 0;
    const t0 = Date.now();
    renameWithRetrySync("a", "b", {
      rename: () => {
        if (n++ < 2) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      },
    });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(55); // 20 + 40
  });
});
