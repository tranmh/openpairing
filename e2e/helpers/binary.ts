/**
 * The offline binary under test (docs/plans/offline-single-binary.md, Phase 2;
 * `./e2e/run.sh --driver binary [--target linux-x64|win-x64]`): start, stop,
 * one-shot runs and what can be seen from outside (processes, the database's
 * shutdown state, the launcher log, the lock, the browser it opened). Two hosts:
 *
 * - `linux-x64`: the binary runs here, as a child of the Playwright worker
 *   (inside the runner's network-less sandbox), on an empty
 *   `OPENPAIRING_HOME`. A fake `xdg-open` first on PATH records what the
 *   launcher would open (`E2E_FAKE_BROWSER_LOG`).
 * - `win-x64`: the binary runs in the Windows test VM (its scripts in
 *   `E2E_VM_DIR`), started in the desktop session like a double click; its
 *   loopback port is reached through `vm-forward.sh`. The browser is the
 *   guest's real default browser (Edge).
 *
 * Only the binary's own surface is used — its command line, its console
 * lines, the files it documents in its home and data directory. Everything
 * else in the specs goes through HTTP: the binary has no test socket, so
 * `db-admin.ts` cannot be used. The launcher's console runs in English
 * (`--lang en`) unless a spec asks for the system language.
 *
 * Environment (set by e2e/binary/run-binary.sh):
 *   E2E_BINARY_TARGET   linux-x64 | win-x64
 *   E2E_BINARY          host path of the binary (linux) / of the artefact copied in (win)
 *   E2E_BINARY_MANIFEST dist-offline/manifest.json
 *   E2E_BINARY_HOME     OPENPAIRING_HOME (a host path, or a guest path on Windows)
 *   E2E_FAKE_BROWSER_DIR / E2E_FAKE_BROWSER_LOG  linux: the fake xdg-open and its record
 *   E2E_BINARY_GUEST_EXE  win: the exe's guest path
 *   E2E_VM_DIR          win: the VM scripts
 *   E2E_BINARY_HOST_PORT  win: the first host port of the tunnels (default 14000)
 *   E2E_BINARY_REPORT   a JSON file the specs write their measurements to
 *   E2E_BINARY_OUT      the run's output directory (screenshots)
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export type BinaryTarget = "linux-x64" | "win-x64";

export interface Started {
  /** Where the specs reach it (on Windows: the host end of the tunnel). */
  baseUrl: string;
  /** The one-time sign-in link, pointed at `baseUrl` (with the browser: the one the browser was given). */
  signInLink: string;
  /** The launcher's console output up to the running line. */
  output: string;
}

export interface RunResult {
  code: number;
  output: string;
  ms: number;
}

export interface StartOptions {
  /** Extra arguments (e.g. `--data-dir`). */
  args?: string[];
  /** Open the browser (no `--no-browser`). */
  browser?: boolean;
  /**
   * Extra environment of the launcher (Phase 3c: `OPENPAIRING_HELLO`,
   * `OPENPAIRING_SERVER_URL`). By default the hello is off in every binary
   * run (`helloEnv()`): a test never contacts a server it did not start.
   */
  env?: Record<string, string>;
  /** Linux only: another build of the launcher (Phase 5 D: an older version's binary on the same home / data). */
  binary?: string;
}

/** The hello's environment of a binary run: off unless the spec names its own server (Phase 3c). */
export function helloEnv(extra: Record<string, string> = {}): Record<string, string> {
  return { OPENPAIRING_HELLO: process.env.OPENPAIRING_HELLO ?? "off", ...extra };
}

export interface LockFacts {
  pid: number;
  serverPid?: number;
  port?: number;
  nonce: string;
  endpoint?: string;
  serverEndpoint?: string;
}

export interface BinaryHost {
  readonly target: BinaryTarget;
  readonly home: string;
  start(options?: StartOptions): Promise<Started>;
  /** `--stop`: the documented clean stop (the console window's close is the same path: SIGHUP / CTRL_CLOSE). */
  stop(dataDir?: string): Promise<RunResult>;
  /**
   * Finding 101: stops EVERY launcher this host started that still runs — each through `--stop` of
   * its own binary on its own data directory (an older build answers its own stop protocol), then
   * whatever survived by force (the launcher, and the processes whose environment names its data
   * directory: the server, the JaVaFo JVM). For `afterAll` / `finally`; returns what had to be
   * forced (empty when every stop was clean).
   */
  stopAll(): Promise<string[]>;
  /** Several launchers started at the same moment; resolves with each one's outcome once all but the server holder exited. */
  startConcurrently(n: number): Promise<{ started: Started[]; handedOver: RunResult[] }>;
  /** A one-shot run (`--version`, a second start, …); `--lang en` unless `systemLanguage`. */
  run(args: string[], options?: { timeoutMs?: number; env?: Record<string, string>; systemLanguage?: boolean; binary?: string }): Promise<RunResult>;
  /** pg_control's database state: 1 = shut down cleanly, 6 = in production (not closed). */
  pgControlState(): Promise<number>;
  /** Running server processes on this home (the launcher's re-executed server role). */
  serverProcesses(): Promise<number>;
  /** Java runtime processes of the unpacked app (JaVaFo's daemon). */
  javaProcesses(): Promise<number>;
  /** Resident memory of the launcher + server processes, MB. */
  rssMb(): Promise<number>;
  /** Bytes under the data directory. */
  dataDirBytes(): Promise<number>;
  launcherLog(dataDir?: string): Promise<string>;
  serverLog(dataDir?: string): Promise<string>;
  /** The data directory's lock, or null. */
  readLock(dataDir?: string): Promise<LockFacts | null>;
  /** Rewrites the lock's pids (a reboot that gave them to other programs). */
  rewriteLockPids(pid: number, serverPid: number, dataDir?: string): Promise<void>;
  /** A process id that is alive and is not OpenPairing (this test runner / Explorer). */
  foreignLivePid(): Promise<number>;
  /** `kill -9` / `Stop-Process -Force`. */
  kill(pid: number): Promise<void>;
  /**
   * Arms a kill of `pid` that fires `delayMs` after this resolves (Phase 5 B: a kill INSIDE a request).
   * Windows: the timer runs in the guest, armed before it resolves — a kill sent over SSH after the
   * request would land a second late, after most requests ended. Resolves to a wait for the kill.
   */
  armKill(pid: number, delayMs: number): Promise<() => Promise<void>>;
  isAlive(pid: number): Promise<boolean>;
  /**
   * A launcher started like a double click (Windows: in the desktop session,
   * so it can open the guest's browser), waited for until it exits.
   */
  runInSession(args: string[], timeoutMs?: number): Promise<RunResult>;
  /** The exit of the launcher started last: code and console output (waits up to `timeoutMs`). */
  waitLauncherExit(timeoutMs: number): Promise<RunResult | null>;
  /** URLs the launcher handed to the browser, oldest first. */
  browserUrls(): Promise<string[]>;
  /**
   * Starts recording what is opened (Windows: the guest's process-creation
   * audit — Edge's hand-off process for a second link lives too short for
   * any polling); resolves with its stop, which puts the guest back.
   */
  watchBrowser(): Promise<() => Promise<void>>;
  /** A path in the home (the host's / guest's notation). */
  homePath(...parts: string[]): string;
  /** Makes an `app-<version>` directory with one file (a stand-in for an older version's unpack). */
  makeAppDir(version: string): Promise<void>;
  appDirs(): Promise<string[]>;
  /**
   * Registers a running "older version" (`<home>/running/<id>.json`) whose
   * endpoint is served by a stand-in listener; resolves with a function
   * that stops the listener.
   */
  fakeRunningVersion(version: string): Promise<() => Promise<void>>;
  /** Files in the data directory's tmp/. */
  tmpEntries(dataDir?: string): Promise<string[]>;
  /** The guest's / host's screenshot (Windows only; no-op elsewhere). */
  screenshot(name: string): Promise<void>;
}

export function binaryEnv() {
  const target = (process.env.E2E_BINARY_TARGET ?? "linux-x64") as BinaryTarget;
  const manifestPath = process.env.E2E_BINARY_MANIFEST ?? "";
  const home = process.env.E2E_BINARY_HOME ?? "";
  if (!manifestPath || !home) throw new Error("E2E_BINARY_MANIFEST / E2E_BINARY_HOME not set: run ./e2e/run.sh --driver binary");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { version: string; commit: string; files: { name: string; size: number; sha256: string }[] };
  return { target, manifest, home };
}

const SIGN_IN = /Sign in \(one-time link[^)]*\): (\S+)/;
const RUNNING = /Running at (http:\/\/\S+)/;
const OPENED = /Opened the browser with a one-time sign-in link\.|No browser could be opened/;
const ENDED = /already running|did not start|damaged|newer version|Unexpected error|Port \d+ is in use|No free port|stopped unexpectedly|##EXIT/;

/** Measurements the specs collect; written to E2E_BINARY_REPORT for the runner to print. */
export const measurements: Record<string, unknown> = {};
export function saveMeasurements(): void {
  const file = process.env.E2E_BINARY_REPORT;
  if (!file) return;
  const before = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {};
  writeFileSync(file, JSON.stringify({ ...before, ...measurements }, null, 2));
}

let sharedHost: BinaryHost | null = null;

/**
 * The host of this run — one per worker process (the binary project runs one
 * worker), so the spec files share it: on Windows its port forwards stay
 * known across files instead of a second host forwarding the same host port.
 */
export function binaryHost(): BinaryHost {
  if (sharedHost) return sharedHost;
  const { target, home } = binaryEnv();
  sharedHost = target === "win-x64" ? new WindowsVmHost(home) : new LinuxHost(home);
  return sharedHost;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── Linux: the binary is a child process here ──────────────────────────────

class LinuxHost implements BinaryHost {
  readonly target = "linux-x64" as const;
  private readonly binary = process.env.E2E_BINARY ?? "";
  private readonly fakeBrowserDir = process.env.E2E_FAKE_BROWSER_DIR ?? "";
  private readonly fakeBrowserLog = process.env.E2E_FAKE_BROWSER_LOG ?? "";
  private children: ChildProcess[] = [];
  /** Every launcher started by `launch`, with what `stopAll` needs (finding 101). */
  private launched: { child: ChildProcess; binary: string; dataDir: string }[] = [];
  /** Every data directory a launch or a one-shot run named (a one-shot run that starts a server by mistake is stopped too). */
  private dataDirsSeen = new Set<string>();
  private last: { exited: Promise<RunResult> } | null = null;

  constructor(readonly home: string) {
    if (!this.binary) throw new Error("E2E_BINARY not set");
  }

  homePath(...parts: string[]): string {
    return path.join(this.home, ...parts);
  }

  private dataDir(dataDir?: string): string {
    return dataDir ?? path.join(this.home, "data");
  }

  private env(extra: Record<string, string> = {}) {
    const PATH = this.fakeBrowserDir ? `${this.fakeBrowserDir}${path.delimiter}${process.env.PATH ?? ""}` : process.env.PATH;
    return { ...process.env, PATH, OPENPAIRING_HOME: this.home, ...helloEnv(), ...extra };
  }

  private launch(options: StartOptions = {}): { child: ChildProcess; started: Promise<Started>; exited: Promise<RunResult> } {
    const t0 = Date.now();
    const browserBefore = this.browserUrlsSync().length;
    const args = [...(options.browser ? [] : ["--no-browser"]), "--lang", "en", ...(options.args ?? [])];
    const child = spawn(options.binary ?? this.binary, args, { env: this.env(options.env), stdio: ["ignore", "pipe", "pipe"] });
    this.children.push(child);
    const dataDirArg = args.indexOf("--data-dir");
    this.launched.push({ child, binary: options.binary ?? this.binary, dataDir: dataDirArg >= 0 ? args[dataDirArg + 1] : this.dataDir() });
    this.dataDirsSeen.add(this.launched.at(-1)!.dataDir);
    let output = "";
    const exited = new Promise<RunResult>((resolve) => child.on("exit", (code) => resolve({ code: code ?? -1, output, ms: Date.now() - t0 })));
    const started = new Promise<Started>((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        output += chunk.toString("utf8");
        const running = RUNNING.exec(output);
        if (!running) return;
        if (!options.browser) {
          const link = SIGN_IN.exec(output);
          if (link) resolve({ baseUrl: running[1], signInLink: link[1], output });
        } else if (OPENED.test(output)) {
          const urls = this.browserUrlsSync().slice(browserBefore);
          resolve({ baseUrl: running[1], signInLink: urls.at(-1) ?? "", output });
        }
      };
      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);
      void exited.then((r) => reject(Object.assign(new Error(`launcher exited ${r.code} before it was running:\n${r.output}`), { result: r })));
    });
    started.catch(() => {});
    this.last = { exited };
    return { child, started, exited };
  }

  async start(options?: StartOptions): Promise<Started> {
    return this.launch(options).started;
  }

  async startConcurrently(n: number) {
    const runs = Array.from({ length: n }, () => this.launch());
    const outcomes = await Promise.all(
      runs.map((r) => r.started.then((s) => ({ kind: "started" as const, s }), (e: { result?: RunResult }) => ({ kind: "exited" as const, r: e.result }))),
    );
    return {
      started: outcomes.flatMap((o) => (o.kind === "started" ? [o.s] : [])),
      handedOver: outcomes.flatMap((o) => (o.kind === "exited" && o.r ? [o.r] : [])),
    };
  }

  run(args: string[], { timeoutMs = 120_000, env = {}, systemLanguage = false, binary }: { timeoutMs?: number; env?: Record<string, string>; systemLanguage?: boolean; binary?: string } = {}): Promise<RunResult> {
    const t0 = Date.now();
    const all = systemLanguage || args.includes("--version") ? args : ["--lang", "en", ...args];
    const dataDirArg = args.indexOf("--data-dir");
    this.dataDirsSeen.add(dataDirArg >= 0 ? args[dataDirArg + 1] : this.dataDir());
    return new Promise((resolve) => {
      execFile(binary ?? this.binary, all, { env: this.env(env), timeout: timeoutMs }, (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : -1) : 0;
        resolve({ code, output: `${stdout}${stderr}`, ms: Date.now() - t0 });
      });
    });
  }

  async stop(dataDir?: string): Promise<RunResult> {
    const result = await this.run(["--stop", ...(dataDir ? ["--data-dir", dataDir] : [])]);
    if (!dataDir) {
      await Promise.all(this.children.filter((c) => c.exitCode === null && c.signalCode === null).map((c) => new Promise((r) => c.on("exit", r))));
      this.children = this.children.filter((c) => c.exitCode === null && c.signalCode === null);
    }
    return result;
  }

  async stopAll(): Promise<string[]> {
    const alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null;
    const forced: string[] = [];
    // One clean stop per (binary, data directory) that still has a running launcher.
    const seen = new Set<string>();
    for (const l of this.launched.filter((x) => alive(x.child))) {
      const key = `${l.binary}\0${l.dataDir}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await this.run(["--stop", "--data-dir", l.dataDir], { binary: l.binary, timeoutMs: 60_000 });
    }
    const exited = (c: ChildProcess) => new Promise<void>((r) => (alive(c) ? c.once("exit", () => r()) : r()));
    await Promise.race([Promise.all(this.launched.map((l) => exited(l.child))), sleep(30_000)]);
    for (const l of this.launched) {
      if (alive(l.child)) {
        forced.push(`launcher ${l.child.pid} (${path.basename(l.binary)}, ${l.dataDir})`);
        l.child.kill("SIGKILL");
      }
    }
    // The servers (and their JVMs) of those data directories: they carry OPENPAIRING_DATA_DIR in their environment.
    const dirs = new Set([...this.dataDirsSeen].map((d) => `OPENPAIRING_DATA_DIR=${d}`));
    // Give a server whose launcher was just killed its orphan exit first (ORPHAN_EXIT_MS), then force it.
    for (let i = 0; i < 60; i += 1) {
      if (this.processes((env) => env.some((v) => dirs.has(v))).length === 0) break;
      await sleep(500);
    }
    for (const pid of this.processes((env) => env.some((v) => dirs.has(v)))) {
      forced.push(`process ${pid} on ${[...dirs].find((d) => this.environOf(pid).includes(d)) ?? "?"}`);
      await this.kill(pid);
    }
    this.launched = this.launched.filter((l) => alive(l.child));
    return forced;
  }

  private environOf(pid: number): string[] {
    try {
      return readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
    } catch {
      return [];
    }
  }

  async runInSession(args: string[], timeoutMs = 120_000): Promise<RunResult> {
    return this.run(args, { timeoutMs });
  }

  async waitLauncherExit(timeoutMs: number): Promise<RunResult | null> {
    if (!this.last) return null;
    return Promise.race([this.last.exited, sleep(timeoutMs).then(() => null)]);
  }

  async pgControlState(): Promise<number> {
    return readFileSync(path.join(this.home, "data", "db", "global", "pg_control")).readInt32LE(16);
  }

  /** Processes whose environment names this home's data directory and the server role (own user's /proc only). */
  private processes(filter: (environ: string[], exe: string) => boolean): number[] {
    const pids: number[] = [];
    for (const entry of readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const environ = readFileSync(`/proc/${entry}/environ`, "utf8").split("\0");
        const exe = readlinkSync(`/proc/${entry}/exe`);
        if (filter(environ, exe)) pids.push(Number(entry));
      } catch {
        // gone, or another user's
      }
    }
    return pids;
  }

  private ownProcesses(): number[] {
    const data = `OPENPAIRING_HOME=${this.home}`;
    return this.processes((env) => env.includes(data) || env.includes(`OPENPAIRING_DATA_DIR=${path.join(this.home, "data")}`));
  }

  async serverProcesses(): Promise<number> {
    const data = `OPENPAIRING_DATA_DIR=${path.join(this.home, "data")}`;
    return this.processes((env) => env.includes(data) && env.some((v) => v.startsWith("OPENPAIRING_LAUNCHER_SERVER="))).length;
  }

  async javaProcesses(): Promise<number> {
    return this.processes((_env, exe) => exe.startsWith(this.home) && /\/jre\/bin\/java$/.test(exe)).length;
  }

  async rssMb(): Promise<number> {
    let kb = 0;
    for (const pid of this.ownProcesses()) {
      try {
        const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
        if (m) kb += Number(m[1]);
      } catch {
        // gone
      }
    }
    return Math.round(kb / 1024);
  }

  async dataDirBytes(): Promise<number> {
    const walk = (dir: string): number =>
      readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
        const p = path.join(dir, e.name);
        return n + (e.isDirectory() ? walk(p) : e.isFile() ? statSync(p).size : 0);
      }, 0);
    return walk(path.join(this.home, "data"));
  }

  async launcherLog(dataDir?: string): Promise<string> {
    return readFileSync(path.join(this.dataDir(dataDir), "logs", "launcher.log"), "utf8");
  }

  async serverLog(dataDir?: string): Promise<string> {
    return readFileSync(path.join(this.dataDir(dataDir), "logs", "server.log"), "utf8");
  }

  async readLock(dataDir?: string): Promise<LockFacts | null> {
    const file = path.join(this.dataDir(dataDir), "openpairing.lock");
    try {
      const lock = JSON.parse(readFileSync(file, "utf8")) as LockFacts;
      // Finding 90: the port and the server's pid are in the write-once ready file beside the lock.
      let ready: Partial<LockFacts> = {};
      try {
        ready = JSON.parse(readFileSync(`${file}.${lock.nonce}.ready`, "utf8")) as Partial<LockFacts>;
      } catch {
        // not ready yet
      }
      return { ...lock, ...ready };
    } catch {
      return null;
    }
  }

  async rewriteLockPids(pid: number, serverPid: number, dataDir?: string): Promise<void> {
    const file = path.join(this.dataDir(dataDir), "openpairing.lock");
    const lock = JSON.parse(readFileSync(file, "utf8")) as LockFacts;
    writeFileSync(file, JSON.stringify({ ...lock, pid, serverPid }));
    const ready = `${file}.${lock.nonce}.ready`;
    if (existsSync(ready)) writeFileSync(ready, JSON.stringify({ ...JSON.parse(readFileSync(ready, "utf8")), serverPid }));
  }

  async foreignLivePid(): Promise<number> {
    return process.pid;
  }

  async kill(pid: number): Promise<void> {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone
    }
  }

  async armKill(pid: number, delayMs: number): Promise<() => Promise<void>> {
    const fired = new Promise<void>((r) => setTimeout(() => void this.kill(pid).then(r), delayMs));
    return () => fired;
  }

  async isAlive(pid: number): Promise<boolean> {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  private browserUrlsSync(): string[] {
    if (!this.fakeBrowserLog || !existsSync(this.fakeBrowserLog)) return [];
    return readFileSync(this.fakeBrowserLog, "utf8").split("\n").filter(Boolean);
  }

  async browserUrls(): Promise<string[]> {
    return this.browserUrlsSync();
  }

  async watchBrowser(): Promise<() => Promise<void>> {
    return async () => {};
  }

  async makeAppDir(version: string): Promise<void> {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.join(this.home, `app-${version}`, "x"), { recursive: true });
    writeFileSync(path.join(this.home, `app-${version}`, "x", "server.js"), "// stand-in");
  }

  async appDirs(): Promise<string[]> {
    return readdirSync(this.home).filter((n) => n.startsWith("app-")).sort();
  }

  async fakeRunningVersion(version: string): Promise<() => Promise<void>> {
    const { mkdirSync } = await import("node:fs");
    const id = `fake${Date.now().toString(16)}`.padEnd(24, "0").slice(0, 24);
    const address = path.join(this.home, `openpairing-${id.slice(0, 16)}.sock`);
    const child = spawn(
      process.execPath,
      ["-e", `require("net").createServer((s)=>s.end("OPENPAIRING ${id}\\n")).listen(${JSON.stringify(address)},()=>console.log("up"))`],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    await new Promise<void>((r) => child.stdout!.once("data", () => r()));
    mkdirSync(path.join(this.home, "running"), { recursive: true });
    writeFileSync(path.join(this.home, "running", `${id}.json`), JSON.stringify({ nonce: id, version, pid: child.pid, endpoint: address }));
    return async () => {
      child.kill("SIGKILL");
      await new Promise((r) => child.once("exit", r));
    };
  }

  async tmpEntries(dataDir?: string): Promise<string[]> {
    try {
      return readdirSync(path.join(this.dataDir(dataDir), "tmp"));
    } catch {
      return [];
    }
  }

  async screenshot(): Promise<void> {}
}

// ─── Windows: the binary runs in the test VM ────────────────────────────────

/** A PowerShell single-quoted literal. */
const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The next host port offset for a tunnel, shared by every host instance of this worker (finding 75). */
let nextTunnelOffset = 0;

class WindowsVmHost implements BinaryHost {
  readonly target = "win-x64" as const;
  private readonly vm = process.env.E2E_VM_DIR ?? "";
  private readonly exe = process.env.E2E_BINARY_GUEST_EXE ?? "";
  private readonly firstHostPort = Number(process.env.E2E_BINARY_HOST_PORT ?? 14000);
  private readonly forwards = new Map<number, number>();
  private runs = 0;
  private lastLog: string | null = null;

  constructor(readonly home: string) {
    if (!this.vm || !this.exe) throw new Error("E2E_VM_DIR / E2E_BINARY_GUEST_EXE not set");
  }

  homePath(...parts: string[]): string {
    return [this.home, ...parts].join("\\");
  }

  private dataDir(dataDir?: string): string {
    return dataDir ?? this.homePath("data");
  }

  private script(name: string, args: string[], stdin?: string, timeoutMs = 600_000): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = execFile(path.join(this.vm, name), args, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : -1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      });
      if (stdin !== undefined) {
        child.stdin?.end(stdin);
      }
    });
  }

  /** Runs PowerShell in the guest (sent encoded: non-ASCII paths survive). */
  async psRun(body: string, timeoutMs?: number): Promise<{ code: number; stdout: string; stderr: string }> {
    const prelude = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'\n";
    return this.script("vm-ssh.sh", ["-"], prelude + body, timeoutMs);
  }

  /** The host port that reaches `guestPort` (one tunnel per guest port). */
  private async forward(guestPort: number): Promise<number> {
    const known = this.forwards.get(guestPort);
    if (known) return known;
    // Finding 75: host ports are handed out once per run (every host instance shares the counter), and a
    // port still held — a tunnel of an earlier spec, a leftover — is skipped instead of failing the spec.
    let last = "";
    for (let tries = 0; tries < 50; tries += 1) {
      const hostPort = this.firstHostPort + nextTunnelOffset;
      nextTunnelOffset += 1;
      const r = await this.script("vm-forward.sh", [String(hostPort), String(guestPort)]);
      if (r.code === 0) {
        this.forwards.set(guestPort, hostPort);
        return hostPort;
      }
      last = r.stderr;
      if (!/already in use/.test(r.stderr)) break;
    }
    throw new Error(`vm-forward.sh: ${last}`);
  }

  /** The host URL of a guest URL. */
  private async hostUrl(guestUrl: string): Promise<string> {
    const u = new URL(guestUrl);
    const hostPort = await this.forward(Number(u.port));
    return `http://127.0.0.1:${hostPort}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  }

  /** Starts one launcher in the desktop session, its console output (and exit code) into a guest file. */
  private async launchGui(args: string[], env: Record<string, string> = {}): Promise<string> {
    this.runs += 1;
    const log = `C:\\op\\run-${this.runs}.log`;
    // cmd /v:on /c set "OPENPAIRING_HOME=…" && set "OPENPAIRING_NO_PAUSE=1" && <exe> … > <log> 2>&1 & echo ##EXIT !ERRORLEVEL! >> <log>
    const r = await this.script("vm-run-gui.sh", [
      "C:\\Windows\\System32\\cmd.exe",
      "/v:on",
      "/c",
      "set",
      `OPENPAIRING_HOME=${this.home}`,
      "&&",
      "set",
      "OPENPAIRING_NO_PAUSE=1",
      "&&",
      // Phase 3c: the hello is off unless the spec names its own server.
      ...Object.entries(helloEnv(env)).flatMap(([k, v]) => ["set", `${k}=${v}`, "&&"]),
      // Finding 76: the sync pass's throwaway test CA (copied into the guest by run-binary.sh).
      ...(process.env.E2E_BINARY_GUEST_EXTRA_CA ? ["set", `NODE_EXTRA_CA_CERTS=${process.env.E2E_BINARY_GUEST_EXTRA_CA}`, "&&"] : []),
      this.exe,
      ...args,
      ">",
      log,
      "2>&1",
      "&",
      "echo",
      "##EXIT",
      "!ERRORLEVEL!",
      ">>",
      log,
    ]);
    if (r.code !== 0) throw new Error(`vm-run-gui.sh: ${r.stderr}`);
    this.lastLog = log;
    return log;
  }

  private async readGuestText(file: string): Promise<string> {
    const r = await this.psRun(`if (Test-Path -LiteralPath ${ps(file)}) { Get-Content -Raw -Encoding UTF8 -LiteralPath ${ps(file)} }`);
    return r.stdout;
  }

  private async waitStarted(log: string, browser: boolean, browserBefore: number, timeoutMs = 240_000): Promise<Started | { exited: string }> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const output = await this.readGuestText(log);
      const running = RUNNING.exec(output);
      if (running && !browser) {
        const link = SIGN_IN.exec(output);
        if (link) return { baseUrl: await this.hostUrl(running[1]), signInLink: await this.hostUrl(link[1]), output };
      } else if (running && browser && OPENED.test(output)) {
        const urls = (await this.browserUrls()).slice(browserBefore);
        return { baseUrl: await this.hostUrl(running[1]), signInLink: urls.at(-1) ?? "", output };
      }
      if (!running && ENDED.test(output) && /\n.*\n/.test(output)) {
        // a launcher that ends without serving: wait until its cmd window wrote the exit code, then report
        for (let i = 0; i < 20 && !/##EXIT/.test(await this.readGuestText(log)); i += 1) await sleep(1000);
        return { exited: await this.readGuestText(log) };
      }
      await sleep(1500);
    }
    throw new Error(`no running line in ${log} after ${timeoutMs} ms:\n${await this.readGuestText(log)}`);
  }

  async start(options: StartOptions = {}): Promise<Started> {
    const before = options.browser ? (await this.browserUrls()).length : 0;
    const log = await this.launchGui([...(options.browser ? [] : ["--no-browser"]), "--lang", "en", ...(options.args ?? [])], options.env);
    const r = await this.waitStarted(log, Boolean(options.browser), before);
    if ("exited" in r) throw new Error(`launcher ended before it was running:\n${r.exited}`);
    return r;
  }

  async startConcurrently(n: number) {
    // One scheduled-task start per launcher, as close together as the VM allows (each vm-run-gui is one SSH round trip).
    const logs = await Promise.all(Array.from({ length: n }, () => this.launchGui(["--no-browser", "--lang", "en"])));
    const outcomes = await Promise.all(logs.map((l) => this.waitStarted(l, false, 0)));
    return {
      started: outcomes.flatMap((o) => ("exited" in o ? [] : [o])),
      handedOver: outcomes.flatMap((o) => ("exited" in o ? [{ code: Number(/##EXIT (-?\d+)/.exec(o.exited)?.[1] ?? -1), output: o.exited, ms: 0 }] : [])),
    };
  }

  async run(args: string[], { timeoutMs = 180_000, systemLanguage = false }: { timeoutMs?: number; env?: Record<string, string>; systemLanguage?: boolean } = {}): Promise<RunResult> {
    const t0 = Date.now();
    const all = systemLanguage || args.includes("--version") ? args : ["--lang", "en", ...args];
    const argList = all.map(ps).join(" ");
    const hello = Object.entries(helloEnv()).map(([k, v]) => `$env:${k} = ${ps(v)}; `).join("");
    const r = await this.psRun(`$env:OPENPAIRING_HOME = ${ps(this.home)}; $env:OPENPAIRING_NO_PAUSE = '1'; ${hello}\n$out = & ${ps(this.exe)} ${argList} 2>&1 | Out-String\n$code = $LASTEXITCODE\n$out\n"##EXIT $code"`, timeoutMs);
    const m = /##EXIT (-?\d+)/.exec(r.stdout);
    return { code: m ? Number(m[1]) : -1, output: r.stdout.replace(/##EXIT -?\d+\s*$/, ""), ms: Date.now() - t0 };
  }

  /** Sets the guest user's regional format (what ICU reads as the default locale). */
  async setCulture(culture: string): Promise<void> {
    await this.psRun(`Set-Culture ${ps(culture)}`);
  }

  async stop(dataDir?: string): Promise<RunResult> {
    const r = await this.run(["--stop", ...(dataDir ? ["--data-dir", dataDir] : [])]);
    // the cmd window closes with the launcher
    for (let i = 0; i < 20 && (await this.readLock(dataDir)) !== null; i += 1) await sleep(500);
    if (!dataDir) for (let i = 0; i < 20 && (await this.serverProcesses()) > 0; i += 1) await sleep(500);
    return r;
  }

  async stopAll(): Promise<string[]> {
    // Every data directory under this home that holds a lock gets its clean stop; then the exe's
    // processes and the JVMs of this home's unpacked apps are forced (the VM run's guest is ours).
    const r = await this.psRun(`@(Get-ChildItem -LiteralPath ${ps(this.home)} -Directory -ErrorAction SilentlyContinue | ? { Test-Path -LiteralPath (Join-Path $_.FullName 'openpairing.lock') } | % { $_.FullName }) -join "\`n"`);
    for (const dir of r.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) await this.stop(dir);
    const left = await this.psRun(
      `$p = @(Get-CimInstance Win32_Process | ? { $_.ExecutablePath -eq ${ps(this.exe)} -or $_.ExecutablePath -like ${ps(`${this.home}\\*`)} }); $p | % { "$($_.ProcessId) $($_.ExecutablePath)" }; $p | % { Stop-Process -Force -Id $_.ProcessId -ErrorAction SilentlyContinue }`,
    );
    return left.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  }

  async runInSession(args: string[], timeoutMs = 180_000): Promise<RunResult> {
    await this.launchGui(["--lang", "en", ...args]);
    const r = await this.waitLauncherExit(timeoutMs);
    if (!r) throw new Error(`launcher ${args.join(" ")} did not exit within ${timeoutMs} ms`);
    return r;
  }

  async waitLauncherExit(timeoutMs: number): Promise<RunResult | null> {
    if (!this.lastLog) return null;
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const output = await this.readGuestText(this.lastLog);
      const m = /##EXIT (-?\d+)/.exec(output);
      if (m) return { code: Number(m[1]), output, ms: Date.now() - t0 };
      await sleep(1000);
    }
    return null;
  }

  private exeProcessesScript(): string {
    return `@(Get-CimInstance Win32_Process | ? { $_.ExecutablePath -eq ${ps(this.exe)} })`;
  }

  /** The exe's processes, minus one launcher per server: on Windows the role is not visible from outside, so launcher + server = 2 per instance. */
  async serverProcesses(): Promise<number> {
    const r = await this.psRun(`${this.exeProcessesScript()}.Count`);
    return Math.floor(Number(r.stdout.trim() || 0) / 2);
  }

  async javaProcesses(): Promise<number> {
    const r = await this.psRun(`@(Get-CimInstance Win32_Process | ? { $_.ExecutablePath -like ${ps(`${this.home}\\app-*\\jre\\bin\\java*.exe`)} }).Count`);
    return Number(r.stdout.trim() || 0);
  }

  async rssMb(): Promise<number> {
    const r = await this.psRun(`[math]::Round((${this.exeProcessesScript()} | Measure-Object -Sum WorkingSetSize).Sum / 1MB)`);
    return Number(r.stdout.trim() || 0);
  }

  async pgControlState(): Promise<number> {
    const r = await this.psRun(`$b = [IO.File]::ReadAllBytes(${ps(this.homePath("data", "db", "global", "pg_control"))}); [BitConverter]::ToInt32($b, 16)`);
    return Number(r.stdout.trim());
  }

  async dataDirBytes(): Promise<number> {
    const r = await this.psRun(`(Get-ChildItem -Recurse -File -Force ${ps(this.homePath("data"))} | Measure-Object -Sum Length).Sum`);
    return Number(r.stdout.trim() || 0);
  }

  async launcherLog(dataDir?: string): Promise<string> {
    return this.readGuestText(`${this.dataDir(dataDir)}\\logs\\launcher.log`);
  }

  async serverLog(dataDir?: string): Promise<string> {
    return this.readGuestText(`${this.dataDir(dataDir)}\\logs\\server.log`);
  }

  async readLock(dataDir?: string): Promise<LockFacts | null> {
    const file = `${this.dataDir(dataDir)}\\openpairing.lock`;
    const text = (await this.readGuestText(file)).trim();
    try {
      if (!text) return null;
      const lock = JSON.parse(text) as LockFacts;
      // Finding 90: the port and the server's pid are in the write-once ready file beside the lock.
      const ready = (await this.readGuestText(`${file}.${lock.nonce}.ready`)).trim();
      return { ...lock, ...(ready ? (JSON.parse(ready) as Partial<LockFacts>) : {}) };
    } catch {
      return null;
    }
  }

  async rewriteLockPids(pid: number, serverPid: number, dataDir?: string): Promise<void> {
    const file = `${this.dataDir(dataDir)}\\openpairing.lock`;
    const r = await this.psRun(
      `$f = ${ps(file)}; $j = Get-Content -Raw -LiteralPath $f | ConvertFrom-Json; $j.pid = ${pid}; $j | Add-Member -Force serverPid ${serverPid}; [IO.File]::WriteAllText($f, ($j | ConvertTo-Json -Compress))\n` +
        `$r = "$f.$($j.nonce).ready"; if (Test-Path -LiteralPath $r) { $k = Get-Content -Raw -LiteralPath $r | ConvertFrom-Json; $k | Add-Member -Force serverPid ${serverPid}; [IO.File]::WriteAllText($r, ($k | ConvertTo-Json -Compress)) }`,
    );
    if (r.code !== 0) throw new Error(`rewrite lock: ${r.stderr}`);
  }

  async foreignLivePid(): Promise<number> {
    const r = await this.psRun("(Get-Process explorer | Select-Object -First 1).Id");
    return Number(r.stdout.trim());
  }

  async kill(pid: number): Promise<void> {
    await this.psRun(`Stop-Process -Force -Id ${pid} -ErrorAction SilentlyContinue`);
  }

  async armKill(pid: number, delayMs: number): Promise<() => Promise<void>> {
    // The process object is taken BEFORE arming and killed through .NET: no cmdlet loading between "armed" and the kill.
    const body = `$p = [Diagnostics.Process]::GetProcessById(${pid}); [Console]::Out.WriteLine('armed'); [Console]::Out.Flush(); [Threading.Thread]::Sleep(${Math.max(0, Math.round(delayMs))}); try { $p.Kill() } catch {}`;
    const enc = Buffer.from(body, "utf16le").toString("base64");
    const child = spawn(path.join(this.vm, "vm-ssh.sh"), [`powershell.exe -NoProfile -NonInteractive -EncodedCommand ${enc}`], { stdio: ["ignore", "pipe", "pipe"] });
    const done = new Promise<void>((r) => child.once("exit", () => r()));
    await new Promise<void>((resolve, reject) => {
      let seen = "";
      const timer = setTimeout(() => reject(new Error("armKill: the guest did not arm in 60 s")), 60_000);
      child.stdout!.on("data", (d: Buffer) => {
        seen += String(d);
        if (seen.includes("armed")) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    return () => done;
  }

  async isAlive(pid: number): Promise<boolean> {
    const r = await this.psRun(`if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { 'yes' } else { 'no' }`);
    return r.stdout.trim() === "yes";
  }

  /** Since when browser starts are recorded (guest clock, ISO), or null. */
  private watchSince: string | null = null;

  /**
   * Loopback URLs on the command lines of processes started since
   * `watchBrowser()` (Security event 4688: rundll32 and Edge's forwarder,
   * however short they lived) and of processes running now; first seen first.
   */
  async browserUrls(): Promise<string[]> {
    const audited = this.watchSince
      ? `Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688; StartTime = [datetime]::Parse(${ps(this.watchSince)}) } -ErrorAction SilentlyContinue | Sort-Object TimeCreated, RecordId | % { $_.Properties[8].Value }\n`
      : "";
    const r = await this.psRun(
      `${audited}Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'http://127\\.0\\.0\\.1:\\d+/' } | Sort-Object CreationDate | % { $_.CommandLine }`,
    );
    const urls: string[] = [];
    for (const line of r.stdout.split(/\r?\n/)) {
      for (const m of line.matchAll(/http:\/\/127\.0\.0\.1:\d+\/[^\s"]*/g)) {
        if (!urls.includes(m[0])) urls.push(m[0]);
      }
    }
    return urls;
  }

  /**
   * Turns on the guest's process-creation audit with command lines for the
   * watch (polling the process list missed Edge's forwarder of a second open
   * — measured), and back to how it was afterwards.
   */
  async watchBrowser(): Promise<() => Promise<void>> {
    const sub = "{0CCE922B-69AE-11D9-BED3-505054503030}"; // Process Creation
    const key = "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit";
    const r = await this.psRun(
      `$before = (auditpol /get /subcategory:"${sub}" /r | ConvertFrom-Csv).'Inclusion Setting'
$reg = (Get-ItemProperty -Path ${ps(key)} -Name ProcessCreationIncludeCmdLine_Enabled -ErrorAction SilentlyContinue).ProcessCreationIncludeCmdLine_Enabled
auditpol /set /subcategory:"${sub}" /success:enable | Out-Null
New-Item -Force -Path ${ps(key)} -ErrorAction SilentlyContinue | Out-Null
Set-ItemProperty -Path ${ps(key)} -Name ProcessCreationIncludeCmdLine_Enabled -Value 1 -Type DWord
"BEFORE=$before"; "REG=$reg"; "SINCE=" + (Get-Date).ToString('o')`,
    );
    const before = /BEFORE=(.*)/.exec(r.stdout)?.[1]?.trim() ?? "";
    const reg = /REG=(.*)/.exec(r.stdout)?.[1]?.trim() ?? "";
    this.watchSince = /SINCE=(\S+)/.exec(r.stdout)?.[1] ?? null;
    if (!this.watchSince) throw new Error(`could not turn on the process audit: ${r.stdout} ${r.stderr}`);
    return async () => {
      const success = /Success/.test(before) ? "enable" : "disable";
      const failure = /Failure/.test(before) ? "enable" : "disable";
      await this.psRun(
        `auditpol /set /subcategory:"${sub}" /success:${success} /failure:${failure} | Out-Null
${reg === "" ? `Remove-ItemProperty -Path ${ps(key)} -Name ProcessCreationIncludeCmdLine_Enabled -ErrorAction SilentlyContinue` : `Set-ItemProperty -Path ${ps(key)} -Name ProcessCreationIncludeCmdLine_Enabled -Value ${Number(reg)} -Type DWord`}`,
      );
    };
  }

  async makeAppDir(version: string): Promise<void> {
    await this.psRun(`$d = ${ps(this.homePath(`app-${version}`, "x"))}; New-Item -ItemType Directory -Force $d | Out-Null; Set-Content -LiteralPath "$d\\server.js" '// stand-in'`);
  }

  async appDirs(): Promise<string[]> {
    const r = await this.psRun(`Get-ChildItem -LiteralPath ${ps(this.home)} -Directory -Filter 'app-*' | % { $_.Name }`);
    return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).sort();
  }

  async fakeRunningVersion(version: string): Promise<() => Promise<void>> {
    const id = `fake${Date.now().toString(16)}`.padEnd(24, "0").slice(0, 24);
    const pipe = `openpairing-${id}`;
    const stopFile = `C:\\op\\stop-${id}`;
    // A pipe server that always has a free instance (the next one is created before the current one is closed).
    const serve = psRunDetached(
      this,
      `$name = ${ps(pipe)}; $stop = ${ps(stopFile)}; $greet = [Text.Encoding]::ASCII.GetBytes("OPENPAIRING ${id}\`n")
function New-Srv { New-Object System.IO.Pipes.NamedPipeServerStream($name, [System.IO.Pipes.PipeDirection]::InOut, 20, [System.IO.Pipes.PipeTransmissionMode]::Byte, [System.IO.Pipes.PipeOptions]::Asynchronous) }
$s = New-Srv
$deadline = (Get-Date).AddMinutes(10)
'up'
while ((Get-Date) -lt $deadline -and -not (Test-Path $stop)) {
  $ar = $s.BeginWaitForConnection($null, $null)
  while (-not $ar.AsyncWaitHandle.WaitOne(300)) { if (Test-Path $stop) { break } }
  if (Test-Path $stop) { break }
  $s.EndWaitForConnection($ar)
  $n = New-Srv
  try { $s.Write($greet, 0, $greet.Length); $s.Flush(); $s.WaitForPipeDrain() } catch {}
  $s.Dispose(); $s = $n
}
$s.Dispose()`,
    );
    await sleep(3000);
    const user = JSON.stringify({ nonce: id, version, pid: 4, endpoint: `\\\\.\\pipe\\${pipe}` });
    await this.psRun(`$d = ${ps(this.homePath("running"))}; New-Item -ItemType Directory -Force $d | Out-Null; [IO.File]::WriteAllText("$d\\${id}.json", ${ps(user)})`);
    return async () => {
      await this.psRun(`Set-Content -LiteralPath ${ps(stopFile)} 'x'`);
      await serve;
    };
  }

  async tmpEntries(dataDir?: string): Promise<string[]> {
    const r = await this.psRun(`Get-ChildItem -Force -LiteralPath ${ps(`${this.dataDir(dataDir)}\\tmp`)} -ErrorAction SilentlyContinue | % { $_.Name }`);
    return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }

  async screenshot(name: string): Promise<void> {
    const out = process.env.E2E_BINARY_OUT;
    if (!out) return;
    await this.script("vm-screenshot.sh", [path.join(out, name)]);
  }
}

/** A long-running guest PowerShell (its own SSH session), not awaited by the caller until it should end. */
function psRunDetached(host: WindowsVmHost, body: string): Promise<unknown> {
  return host.psRun(body, 15 * 60_000);
}
