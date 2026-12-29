/**
 * The launcher's pieces that touch the file system or the endpoint table
 * (findings 25–28): unpack progress, the sign-in link requests, the app
 * directory registry, the endpoint addresses, the real log rotation, the
 * parallel unpack.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { appEntryVersion, liveAppVersions, registerAppUser, runningDir, unregisterAppUser } from "../launcher/app-users";
import { packArchive, unpackArchive } from "../launcher/archive";
import { endpointCandidates, endpointName, listenEndpoint, probeEndpoint, removeDeadSockets, UNIX_PATH_MAX } from "../launcher/endpoint";
import { LOG_KEEP, LOG_MAX_BYTES, RotatingLog } from "../launcher/log-file";
import { PLAIN_STEP_PERCENT, UnpackProgress } from "../launcher/progress";
import { claimSignInRequests, PickupSweeper, requestSignInLink, writeSignInRequest } from "../launcher/sign-in-request";
import { requestedSignInLinkFile, signInRequestsDir, writeRequestedSignInLink } from "../../src/lib/offline/handoff";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-launcher-rt-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("UnpackProgress (finding 28)", () => {
  const line = (p: number, d: number, t: number) => `Unpacking ... ${p} % (${d} of ${t} files)`;
  it("terminal: one line rewritten in place, a few times per second, ended with a newline", () => {
    const out: string[] = [];
    let now = 0;
    const p = new UnpackProgress({ write: (s) => void out.push(s), isTTY: true, now: () => now, line });
    for (let d = 0; d <= 1000; d += 1) {
      now = d; // 1 ms per file: 1 s in all
      p.update(d, 1000);
    }
    p.finish();
    expect(out.every((s, i) => (i < out.length - 1 ? s.startsWith("\r") : s === "\n"))).toBe(true);
    expect(out.length - 1).toBeLessThanOrEqual(6); // every 250 ms + the last one
    expect(out.at(-2)).toContain("100 % (1000 of 1000 files)");
  });
  it("not a terminal: a plain line per 10 %", () => {
    const out: string[] = [];
    const p = new UnpackProgress({ write: (s) => void out.push(s), isTTY: false, now: () => 0, line });
    for (let d = 0; d <= 6780; d += 1) p.update(d, 6780);
    p.finish();
    expect(out).toHaveLength(100 / PLAIN_STEP_PERCENT + 1);
    expect(out[0]).toBe("Unpacking ... 0 % (0 of 6780 files)\n");
    expect(out.at(-1)).toBe("Unpacking ... 100 % (6780 of 6780 files)\n");
    expect(out.every((s) => !s.includes("\r"))).toBe(true);
  });
});

describe("sign-in link requests, the launcher's half (finding 25)", () => {
  it("round trip: a request is claimed once, answered, taken; nothing left behind", async () => {
    const asked = requestSignInLink(dir, { timeoutMs: 5000, intervalMs: 10 });
    let ids: string[] = [];
    for (let i = 0; i < 100 && ids.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
      ids = claimSignInRequests(dir);
    }
    expect(ids).toHaveLength(1);
    expect(claimSignInRequests(dir)).toEqual([]); // one request, one link
    writeRequestedSignInLink(dir, ids[0], "http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    await expect(asked).resolves.toBe("http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    expect(readdirSync(signInRequestsDir(dir))).toEqual([]);
    expect(readdirSync(dir)).toEqual(["sign-in-requests"]);
  });
  it("two second starts at once: two requests, two ids, each gets its own answer", async () => {
    const a = requestSignInLink(dir, { timeoutMs: 5000, intervalMs: 10 });
    const b = requestSignInLink(dir, { timeoutMs: 5000, intervalMs: 10 });
    let ids: string[] = [];
    for (let i = 0; i < 100 && ids.length < 2; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
      ids = [...ids, ...claimSignInRequests(dir)];
    }
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) writeRequestedSignInLink(dir, id, `http://x/${id}`);
    const links = await Promise.all([a, b]);
    expect(new Set(links).size).toBe(2);
    expect(links.map((l) => l!.slice("http://x/".length)).sort()).toEqual([...ids].sort());
  });
  it("a request left by a killed second start is dropped unanswered once older than the TTL", () => {
    const id = writeSignInRequest(dir);
    const file = path.join(signInRequestsDir(dir), `${id}.req`);
    const old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    expect(claimSignInRequests(dir)).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });
  it("no answer in time: the request is withdrawn, null", async () => {
    await expect(requestSignInLink(dir, { timeoutMs: 50, intervalMs: 10 })).resolves.toBeNull();
    expect(readdirSync(signInRequestsDir(dir))).toEqual([]);
  });
  it("an answer nobody took is deleted after the pick-up time", () => {
    const sweeper = new PickupSweeper(dir, 1000);
    const id = "0123456789abcdef0123456789abcdef";
    sweeper.track(id, 0);
    writeRequestedSignInLink(dir, id, "http://x");
    expect(sweeper.sweep(999)).toEqual([]);
    expect(existsSync(requestedSignInLinkFile(dir, id))).toBe(true);
    expect(sweeper.sweep(1000)).toEqual([id]);
    expect(existsSync(requestedSignInLinkFile(dir, id))).toBe(false);
  });
});

describe("app directory users (finding 27)", () => {
  it("live versions: entries whose endpoint answers; dead entries are removed", async () => {
    const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
    const ep = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id, role: "launcher", env: {} }), id);
    try {
      registerAppUser(dir, { nonce: id, version: "0.9.0-old", pid: 1, endpoint: ep.address });
      registerAppUser(dir, { nonce: "bbbbbbbbbbbbbbbbbbbbbbbb", version: "0.8.0-dead", pid: process.pid, endpoint: path.join(dir, "openpairing-nobody.sock") });
      const versions = await liveAppVersions(dir, (a, i) => probeEndpoint(a, i));
      expect([...versions]).toEqual(["0.9.0-old"]);
      expect(readdirSync(runningDir(dir))).toEqual([`${id}.json`]);
      unregisterAppUser(dir, id);
      expect(readdirSync(runningDir(dir))).toEqual([]);
    } finally {
      ep.close();
    }
  });
  it("the server's endpoint keeps a version in use after its launcher died", async () => {
    const id = "cccccccccccccccccccccccc";
    const server = await listenEndpoint(endpointCandidates({ platform: process.platform, dataDir: dir, id, role: "server", env: {} }), id);
    try {
      registerAppUser(dir, { nonce: id, version: "0.9.0", pid: 1, endpoint: path.join(dir, "openpairing-gone.sock"), serverEndpoint: server.address });
      expect([...(await liveAppVersions(dir, (a, i) => probeEndpoint(a, i)))]).toEqual(["0.9.0"]);
    } finally {
      server.close();
    }
  });
  it("reads an entry's version", () => {
    expect(appEntryVersion("app-1.0.0-abc")).toBe("1.0.0-abc");
    expect(appEntryVersion("app-1.0.0-abc-dirty.partial-12-ab")).toBe("1.0.0-abc-dirty");
    expect(appEntryVersion("app-2.stale-cd")).toBe("2");
    expect(appEntryVersion("running")).toBeNull();
  });
});

describe("endpoint addresses (finding 26)", () => {
  it("Windows: a named pipe per instance and role", () => {
    expect(endpointCandidates({ platform: "win32", dataDir: "C:\\x", id: "0123456789abcdef01234567", role: "launcher", env: {} })).toEqual([
      "\\\\.\\pipe\\openpairing-0123456789abcdef01234567",
    ]);
    expect(endpointName("0123456789abcdef01234567", "server", "win32")).toBe("openpairing-0123456789abcdef01234567-s");
  });
  it("Linux: the data directory when the path fits sun_path, then XDG_RUNTIME_DIR, the temporary directory, /tmp", () => {
    const id = "0123456789abcdef01234567";
    expect(endpointCandidates({ platform: "linux", dataDir: "/home/a/data", id, role: "launcher", env: { XDG_RUNTIME_DIR: "/run/user/1000" }, tmpdir: "/var/tmp" })).toEqual([
      "/home/a/data/openpairing-0123456789abcdef.sock",
      "/run/user/1000/openpairing-0123456789abcdef.sock",
      "/var/tmp/openpairing-0123456789abcdef.sock",
      "/tmp/openpairing-0123456789abcdef.sock",
    ]);
    const long = `/home/${"x".repeat(90)}/data`;
    const c = endpointCandidates({ platform: "linux", dataDir: long, id, role: "server", env: {}, tmpdir: "/tmp" });
    expect(c).toEqual(["/tmp/openpairing-0123456789abcdef-s.sock"]);
    expect(c.every((a) => Buffer.byteLength(a) <= UNIX_PATH_MAX)).toBe(true);
  });
  it.skipIf(process.platform === "win32")("dead socket files are removed only when old and refusing; a live one stays", async () => {
    const id = "dddddddddddddddddddddddd";
    const live = await listenEndpoint([path.join(dir, "openpairing-live0000000000.sock")], id);
    const deadPath = path.join(dir, "openpairing-dead0000000000.sock");
    const dead = await listenEndpoint([deadPath], "x");
    // a killed process leaves its file: simulate by copying the inode away from the closing server
    const { linkSync } = await import("node:fs");
    linkSync(deadPath, `${deadPath}.keep`);
    dead.close();
    await new Promise((r) => setTimeout(r, 50));
    const { renameSync } = await import("node:fs");
    renameSync(`${deadPath}.keep`, deadPath);
    try {
      expect(await probeEndpoint(deadPath, "x")).toBe("dead");
      expect(await removeDeadSockets(dir, new Set())).toEqual([]); // young: kept
      const old = new Date(Date.now() - 120_000);
      utimesSync(deadPath, old, old);
      utimesSync(live.address, old, old);
      expect(await removeDeadSockets(dir, new Set())).toEqual(["openpairing-dead0000000000.sock"]);
      expect(existsSync(live.address)).toBe(true);
    } finally {
      live.close();
    }
  });
});

describe("RotatingLog on a real log beyond 5 MB (finding b)", () => {
  it("rotates at LOG_MAX_BYTES, keeps LOG_KEEP older files, never loses the newest line", () => {
    const logs = path.join(dir, "logs");
    const line = `${"x".repeat(1023)}\n`; // 1 KiB
    // an existing log near the limit, as after an earlier run
    mkdirSync(logs);
    writeFileSync(path.join(logs, "server.log"), line.repeat(LOG_MAX_BYTES / 1024 - 1));
    const log = new RotatingLog(logs, "server");
    log.write(line); // exactly the limit: no rotation yet
    expect(readdirSync(logs)).toEqual(["server.log"]);
    log.write("first of the next file\n");
    expect(readdirSync(logs).sort()).toEqual(["server.1.log", "server.log"]);
    expect(statSync(path.join(logs, "server.1.log")).size).toBe(LOG_MAX_BYTES);
    // write 7 more files' worth: only LOG_KEEP older files stay
    for (let i = 0; i < 7 * (LOG_MAX_BYTES / 1024); i += 1) log.write(line);
    log.write("the newest line\n");
    log.close();
    const files = readdirSync(logs).sort();
    expect(files).toEqual(["server.1.log", "server.2.log", "server.3.log", "server.4.log", "server.5.log", "server.log"]);
    expect(files).toHaveLength(LOG_KEEP + 1);
    for (const f of files) expect(statSync(path.join(logs, f)).size).toBeLessThanOrEqual(LOG_MAX_BYTES);
    expect(readFileSync(path.join(logs, "server.log"), "utf8").endsWith("the newest line\n")).toBe(true);
  });
});

describe("parallel unpack (finding 28)", () => {
  it("many files, written up to 16 at a time: every byte, mode and time as packed", async () => {
    const inputs = Array.from({ length: 600 }, (_, i) => ({
      path: `d${i % 7}/f${String(i).padStart(4, "0")}.bin`,
      data: Buffer.alloc((i * 37) % 5000, i % 251),
      executable: i % 50 === 0,
    }));
    inputs.push({ path: "big/one.bin", data: Buffer.alloc(3 * 1024 * 1024, 7), executable: false });
    const archive = await packArchive(inputs, 1);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const mtime = new Date("2026-01-02T03:04:05Z");
    let last = 0;
    const r = await unpackArchive(archive, out, { mtime, concurrency: 16, onEntry: (d) => (last = d) });
    expect(r.files).toBe(601);
    expect(last).toBe(601);
    for (const input of inputs) {
      const f = path.join(out, ...input.path.split("/"));
      expect(readFileSync(f).equals(input.data), input.path).toBe(true);
      expect(statSync(f).mtime.getTime()).toBe(mtime.getTime());
      if (process.platform !== "win32") expect(statSync(f).mode & 0o111, input.path).toBe(input.executable ? 0o111 : 0);
    }
  });
  it("a write that fails (the file exists) fails the unpack, after the other writes settled", async () => {
    const archive = await packArchive(
      Array.from({ length: 40 }, (_, i) => ({ path: `f${i}`, data: Buffer.from(String(i)) })),
      1,
    );
    const out = path.join(dir, "out");
    mkdirSync(out);
    writeFileSync(path.join(out, "f17"), "there already");
    await expect(unpackArchive(archive, out, { concurrency: 8 })).rejects.toThrow(/EEXIST/);
  });
});

describe("openBrowser with nothing else keeping the process alive (a second start)", () => {
  it.runIf(process.platform === "linux")("waits for the browser command's answer instead of exiting mid-await", async () => {
    const { spawnSync } = await import("node:child_process");
    const { mkdtempSync, writeFileSync: write, chmodSync, readFileSync: read } = await import("node:fs");
    const os = await import("node:os");
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-browser-"));
    const record = path.join(dir, "opened.txt");
    // a slow xdg-open: answers after 300 ms
    write(path.join(dir, "xdg-open"), `#!/bin/sh\nsleep 0.3\nprintf '%s\\n' "$1" >> '${record}'\nexit 0\n`);
    chmodSync(path.join(dir, "xdg-open"), 0o755);
    const fixture = path.join(__dirname, "fixtures", "open-browser-alone.mts");
    const url = "http://127.0.0.1:3000/api/auth/email-link/verify?token=abc&next=%2Ftournaments";
    const r = spawnSync(process.execPath, ["--import", "tsx", fixture, url], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8", timeout: 20_000 });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("answer true");
    expect(read(record, "utf8").trim()).toBe(url);
    // a failing command: answers false, still printed
    write(path.join(dir, "xdg-open"), "#!/bin/sh\nexit 3\n");
    const f = spawnSync(process.execPath, ["--import", "tsx", fixture, url], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8", timeout: 20_000 });
    expect(f.stdout).toContain("answer false");
  }, 30_000);
});
