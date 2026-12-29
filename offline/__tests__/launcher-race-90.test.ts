/**
 * Finding 90 (docs/plans/offline-single-binary.md): the Windows launcher race.
 *
 * Found in the VM (gate run, round 10): two launchers at once — A took the
 * lock and started its server; B, handing over, read the lock every 500 ms.
 * A's rewrite of the lock (`rename` of a temporary file over it, to add the
 * server's endpoint) kept failing with EPERM — Windows refuses to replace a
 * file another process has open — for its whole 15 s budget; A exited 1 with
 * nothing in its log, B saw the lock vanish and exited 11. No server ran.
 *
 * The fix, held here:
 * 1. the lock is written once and never replaced (it names the server's
 *    endpoint from its creation; the port goes to a write-once ready file);
 * 2. a second start whose holder stopped or died takes over;
 * 3. every start-up failure has its own exit code and says why.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { endpointCandidates, listenEndpoint } from "../launcher/endpoint";
import { classifyStartupError } from "../launcher/failure";
import { handOverStep } from "../launcher/hand-over";
import {
  acquireLock,
  defaultLockDeps,
  lockIsLive,
  newInstanceId,
  readLock,
  readyFile,
  removeLockLeftovers,
  retryTransientSync,
} from "../launcher/lock";
import { EXIT, messages } from "../launcher/messages";

let dir: string;
let lockFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-race90-"));
  lockFile = path.join(dir, "openpairing.lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const t = messages("en");

describe("the lock is never replaced (the failing step of the race is gone)", () => {
  it("from creation to ready to release: one file, same inode, same bytes; the readiness is merged from the ready file", async () => {
    const nonce = newInstanceId();
    const endpoint = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id: nonce, role: "launcher", env: {} }), nonce);
    const serverEndpoint = endpointCandidates({ platform: process.platform, dataDir: dir, id: nonce, role: "server", env: {} })[0];
    try {
      const r = await acquireLock(lockFile, { version: "1", nonce, endpoint: endpoint.address, serverEndpoint });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const before = { ino: statSync(lockFile).ino, raw: readFileSync(lockFile, "utf8") };
      // the server's endpoint is in the lock from its creation (invariant (I) needs no rewrite)
      expect(JSON.parse(before.raw)).toMatchObject({ nonce, endpoint: endpoint.address, serverEndpoint });
      expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { nonce } });
      expect((readLock(lockFile) as { info: { port?: number } }).info.port).toBeUndefined();

      r.lock.markReady({ port: 3456, serverPid: 777 });
      expect({ ino: statSync(lockFile).ino, raw: readFileSync(lockFile, "utf8") }).toEqual(before);
      expect(readLock(lockFile)).toMatchObject({ kind: "held", raw: before.raw, info: { port: 3456, serverPid: 777 } });
      expect(() => r.lock.markReady({ port: 1 })).toThrow(/already/);

      r.lock.release();
      expect(existsSync(lockFile)).toBe(false);
      expect(existsSync(readyFile(lockFile, nonce))).toBe(false);
    } finally {
      endpoint.close();
    }
  });

  it("a ready file being written (half a JSON) or of another holder reads as 'not ready yet'", async () => {
    const nonce = newInstanceId();
    writeFileSync(lockFile, JSON.stringify({ pid: 1, nonce, version: "1", startedAt: "" }));
    writeFileSync(readyFile(lockFile, nonce), '{"port": 34');
    expect((readLock(lockFile) as { info: { port?: number } }).info.port).toBeUndefined();
    writeFileSync(readyFile(lockFile, "ffff"), JSON.stringify({ port: 9999 }));
    expect((readLock(lockFile) as { info: { port?: number } }).info.port).toBeUndefined();
  });

  it("the new holder removes what earlier holders left beside the lock, not its own and nothing else", () => {
    const mine = "abc123";
    for (const name of ["openpairing.lock.dead01.ready", "openpairing.lock.dead02.tmp", "openpairing.lock.dead03.new", `openpairing.lock.${mine}.ready`, "openpairing.lock", "admin.yml", "openpairing.lock.break"]) {
      writeFileSync(path.join(dir, name), "x");
    }
    expect(removeLockLeftovers(lockFile, mine).sort()).toEqual(["openpairing.lock.dead01.ready", "openpairing.lock.dead02.tmp", "openpairing.lock.dead03.new"]);
    expect(readdirSync(dir).sort()).toEqual(["admin.yml", "openpairing.lock", "openpairing.lock.abc123.ready", "openpairing.lock.break"]);
  });
});

describe("the found interleaving with real processes: the holder dies during its start, the waiting start takes over", () => {
  it("B waits while A is live, takes over when A dies (exit 1, lock left behind), and holds the lock with its own endpoints", async () => {
    // A: a child process that listens on its endpoint, takes the lock, prints READY, and is killed later (no release).
    const aNonce = newInstanceId();
    const aEndpoint = endpointCandidates({ platform: process.platform, dataDir: dir, id: aNonce, role: "launcher", env: {} })[0];
    const script = `
      const net = require("node:net"); const fs = require("node:fs");
      const s = net.createServer((c) => c.end("OPENPAIRING ${aNonce}\\n"));
      s.listen(${JSON.stringify(aEndpoint)}, () => {
        fs.writeFileSync(${JSON.stringify(lockFile)}, JSON.stringify({ pid: process.pid, nonce: "${aNonce}", version: "1", startedAt: "", endpoint: ${JSON.stringify(aEndpoint)} }), { flag: "wx" });
        process.stdout.write("READY\\n");
      });
      process.stdin.on("data", () => process.exit(1));`;
    const a: ChildProcess = spawn(process.execPath, ["-e", script], { stdio: ["pipe", "pipe", "inherit"] });
    await new Promise<void>((resolve) => a.stdout!.on("data", (d: Buffer) => d.toString().includes("READY") && resolve()));

    // B: the hand-over decision loop of launcher.ts over the real lock (healthy = false: A never answers HTTP).
    const decide = async (elapsedMs: number) => {
      const read = readLock(lockFile);
      const live = read.kind !== "absent" && (await lockIsLive(read, defaultLockDeps));
      return handOverStep({ read, healthy: false, live, elapsedMs });
    };
    expect(await decide(10_000)).toEqual({ kind: "wait" }); // A live: wait, as finding 75 needs

    a.stdin!.write("die\n"); // A's start fails (the EPERM of the race) — exit 1, its lock stays behind
    const code = await new Promise((r) => a.on("exit", r));
    expect(code).toBe(1);
    expect(existsSync(lockFile)).toBe(true);

    let step = await decide(10_500);
    for (let i = 0; i < 40 && step.kind === "wait"; i += 1) {
      await new Promise((r) => setTimeout(r, 50));
      step = await decide(10_500);
    }
    expect(step).toEqual({ kind: "take-over", why: "dead" });

    const bNonce = newInstanceId();
    const bEndpoint = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id: bNonce, role: "launcher", env: {} }), bNonce);
    try {
      const taken = await acquireLock(lockFile, { version: "1", nonce: bNonce, endpoint: bEndpoint.address });
      expect(taken.ok).toBe(true);
      expect(readLock(lockFile)).toMatchObject({ kind: "held", info: { nonce: bNonce } });
      if (taken.ok) taken.lock.release();
    } finally {
      bEndpoint.close();
    }
  }, 30_000);

  it("the holder released the lock (stopped) while B waited: take over", async () => {
    expect(handOverStep({ read: readLock(lockFile), healthy: false, live: false, elapsedMs: 3 })).toEqual({ kind: "take-over", why: "stopped" });
  });
});

describe("every failure says why (no bare exit 1)", () => {
  const err = (code: string, extra: object = {}) => Object.assign(new Error(`${code}: x`), { code, syscall: "rename", path: "/d/a", dest: "/d/openpairing.lock", ...extra });

  it("a sharing refusal that outlasts its retries is DATA_DIR_BUSY, naming the file", () => {
    let clock = 0;
    let thrown: unknown;
    try {
      retryTransientSync(
        () => {
          throw err("EPERM");
        },
        { sleep: (ms) => (clock += ms), now: () => clock, budgetMs: 1000 },
      );
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { fileBusy?: boolean }).fileBusy).toBe(true);
    const f = classifyStartupError(thrown, t, "/d/logs/launcher.log");
    expect(f.code).toBe(EXIT.DATA_DIR_BUSY);
    expect(f.text).toContain("/d/openpairing.lock");
    expect(f.text).toContain("EPERM rename");
    expect(f.logLine).toContain("stayed locked");
  });

  it("read-only / no permission is DATA_DIR_NOT_WRITABLE; a full disk DISK_FULL; anything else INTERNAL with the log named", () => {
    expect(classifyStartupError(err("EROFS"), t, "l").code).toBe(EXIT.DATA_DIR_NOT_WRITABLE);
    expect(classifyStartupError(err("EACCES"), t, "l").code).toBe(EXIT.DATA_DIR_NOT_WRITABLE);
    expect(classifyStartupError(err("EPERM"), t, "l").code).toBe(EXIT.DATA_DIR_NOT_WRITABLE); // not marked busy: a real refusal
    expect(classifyStartupError(err("ENOSPC"), t, "l").code).toBe(EXIT.DISK_FULL);
    expect(classifyStartupError(err("EDQUOT"), t, "l").code).toBe(EXIT.DISK_FULL);
    const other = classifyStartupError(new TypeError("boom"), t, "/d/logs/launcher.log");
    expect(other.code).toBe(EXIT.INTERNAL);
    expect(other.text).toContain("/d/logs/launcher.log");
    expect(other.text).toContain("boom");
  });

  it.skipIf(process.platform !== "linux")("finding 98: a quota error Node cannot name (\"Unknown system error -122\", EDQUOT) is DISK_FULL, not unexpected", () => {
    // As Node 22 raised it on a tmpfs with usrquota during the unpack (Phase 5 gate): errno -122, no E-code.
    const quota = Object.assign(new Error("Unknown system error -122: Unknown system error -122, write"), { errno: -122, code: "Unknown system error -122", syscall: "write" });
    const f = classifyStartupError(quota, t, "l");
    expect(f.code).toBe(EXIT.DISK_FULL);
    expect(f.text).toContain("EDQUOT");
    const bare = Object.assign(new Error("Unknown system error -122, write"), { errno: -122 });
    expect(classifyStartupError(bare, t, "l").code).toBe(EXIT.DISK_FULL);
    expect(classifyStartupError(Object.assign(new Error("x"), { errno: -5 }), t, "l").code).toBe(EXIT.INTERNAL);
  });

  it("transient errors other than sharing refusals are not retried", () => {
    let calls = 0;
    expect(() =>
      retryTransientSync(() => {
        calls += 1;
        throw err("ENOSPC");
      }),
    ).toThrow("ENOSPC");
    expect(calls).toBe(1);
  });

  it("the German texts exist for every new failure", () => {
    const de = messages("de");
    expect(de.dataDirBusy("f", "EPERM")).toContain("gesperrt");
    expect(de.dataDirNotWritable("f", "EROFS")).toContain("schreibgeschützt");
    expect(de.diskFull("f", "ENOSPC")).toContain("voll");
    expect(de.takingOver).toContain("stattdessen");
  });
});

describe("the exit codes come from one table (cannot drift)", () => {
  it("EXIT equals the table; --help names every code with its short text, in both languages; codes unique", async () => {
    const { LAUNCHER_EXIT_CODES } = await import("../../src/lib/offline/launcher-exit-codes");
    const codes = LAUNCHER_EXIT_CODES.map((e) => e.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(Object.fromEntries(LAUNCHER_EXIT_CODES.map((e) => [e.key, e.code]))).toEqual({ ...EXIT });
    for (const lang of ["en", "de"] as const) {
      const help = messages(lang).help("1.0", "/licences");
      for (const e of LAUNCHER_EXIT_CODES) expect(help).toContain(`${e.code} ${e[lang].short}`);
      for (const line of help.split("\n")) expect(line.length).toBeLessThanOrEqual(90);
    }
  });
});
