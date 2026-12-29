/**
 * The launcher of the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2) — the embedded script of the Node single executable. No business
 * logic: it unpacks the app once per version, makes sure only one server
 * runs per data directory, picks a loopback port, starts the unpacked
 * production server (`server.js`, the same build as the hosted platform,
 * in the offline profile) in a second process of itself, waits for it,
 * opens the browser on the owner's one-time sign-in link and stops the
 * server cleanly. A second start while it runs gets a fresh sign-in link
 * from the running instance and opens that.
 *
 * Bundled by esbuild into one CommonJS file (`scripts/offline/package-binary.ts`).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearHandoff, readStartError, takeSignInLink } from "../src/lib/offline/handoff";
import { liveAppVersions, maintenanceLockFile, registerAppUser, unregisterAppUser, type AppUser } from "./launcher/app-users";
import { parseArgs, type RunOptions } from "./launcher/args";
import { openBrowser } from "./launcher/browser";
import { endpointCandidates, listenEndpoint, probeEndpoint, removeDeadSockets, type Endpoint } from "./launcher/endpoint";
import { healthOk, waitForHealth } from "./launcher/health";
import { appDirName, launcherLayout, resolveHome, type LauncherLayout } from "./launcher/home";
import { ArchiveCorruptError, ensureAppInstalled, removeObsoleteApps, type EmbeddedManifest } from "./launcher/install";
import { classifyStartupError } from "./launcher/failure";
import { handOverStep, MAX_TAKE_OVERS } from "./launcher/hand-over";
import { acquireLock, defaultLockDeps, lockIsLive, newInstanceId, processIsAlive, readLock, removeLockLeftovers, type HeldLock } from "./launcher/lock";
import { RotatingLog } from "./launcher/log-file";
import { detectLang, EXIT, intlLocale, messages, startErrorText, type ExitCode, type Lang, type Messages } from "./launcher/messages";
import { DEFAULT_PORT, findFreePort } from "./launcher/port";
import { UnpackProgress } from "./launcher/progress";
import { currentLanAddresses, firstPort, lanConsoleLines, lanEnabled, readSettings, rememberLanPort, terminalQr } from "./launcher/lan";
import { buildServerEnv, LAN_BIND_HOST, LOOPBACK_HOST } from "./launcher/server-env";
import { isListeningMessage, runServerMode, SERVER_ENDPOINT_VAR, SERVER_INSTANCE_VAR, SERVER_ROLE_VAR } from "./launcher/server-mode";
import { claimSignInRequests, PickupSweeper, requestSignInLink } from "./launcher/sign-in-request";
import { backupsAtStart } from "../src/lib/offline/backups/at-start";
import { readRestoreRequest } from "../src/lib/offline/backups/restore";
import { mb } from "../src/lib/offline/backups/store";
import { migrationNames, readSchemaHead, unknownMigrations } from "../src/lib/offline/schema-head";
import { stopRequestFile } from "./launcher/stop-request";

/** The embedded assets (`scripts/offline/package-binary.ts`). */
export const ASSET_MANIFEST = "manifest.json";
/** How long a second start waits for the maintenance lock (another launcher unpacking / removing an app directory). */
const MAINTENANCE_WAIT_MS = 10 * 60_000;

interface Sea {
  isSea(): boolean;
  getRawAsset(key: string): ArrayBuffer;
}

function loadSea(): Sea | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("node:sea") as Sea;
  } catch {
    return null;
  }
}

/** The embedded manifest and archives; outside a single executable from `OPENPAIRING_LAUNCHER_ASSETS` (development). */
function readAssets(): { manifest: EmbeddedManifest; archives: Map<string, Uint8Array> } {
  const sea = loadSea();
  const read: (key: string) => Uint8Array =
    sea?.isSea()
      ? (key) => new Uint8Array(sea.getRawAsset(key))
      : (key) => {
          const dir = process.env.OPENPAIRING_LAUNCHER_ASSETS;
          if (!dir) throw new Error("not a single executable and OPENPAIRING_LAUNCHER_ASSETS is not set");
          return new Uint8Array(readFileSync(path.join(dir, key)));
        };
  const manifest = JSON.parse(Buffer.from(read(ASSET_MANIFEST)).toString("utf8")) as EmbeddedManifest;
  const archives = new Map(manifest.archives.map((a) => [a.name, read(a.name)] as const));
  return { manifest, archives };
}

function embeddedVersion(): string {
  try {
    return readAssets().manifest.version;
  } catch {
    return "unknown";
  }
}

const say = (line = "") => process.stdout.write(`${line}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** On Windows a double-clicked console window closes at exit: keep an error readable. */
async function pauseOnError(code: ExitCode, t: Messages): Promise<void> {
  const failed = code !== EXIT.OK && code !== EXIT.HANDED_OVER && code !== EXIT.USAGE;
  if (!failed || process.platform !== "win32" || !process.stdin.isTTY || process.env.OPENPAIRING_NO_PAUSE) return;
  say(`\n${t.pressEnterToClose}`);
  await new Promise<void>((resolve) => {
    process.stdin.resume();
    process.stdin.once("data", () => resolve());
  });
}

/**
 * A running instance holds the lock: wait until it answers, then ask it for
 * a new one-time sign-in link and open that (finding 25).
 */
async function handOver(layout: LauncherLayout, options: RunOptions, t: Messages, log: RotatingLog, announce: boolean): Promise<ExitCode | "take-over"> {
  if (announce) say(t.alreadyRunning);
  const t0 = Date.now();
  for (;;) {
    const read = readLock(layout.lockFile);
    const healthy = read.kind === "held" && Boolean(read.info.port) && (await healthOk(read.info.port!, LOOPBACK_HOST));
    // Waits while the holder answers on its endpoints (finding 75: its own start may take longer than 120 s).
    const live = !healthy && read.kind !== "absent" && (await lockIsLive(read, defaultLockDeps));
    const step = handOverStep({ read, healthy, live, elapsedMs: Date.now() - t0 });
    if (step.kind === "wait") {
      await sleep(500);
      continue;
    }
    if (step.kind === "take-over") {
      // Finding 90: the holder stopped or died during its start — take the lock and start here instead of exiting 11.
      log.line(`hand-over: the holder ${step.why === "stopped" ? "stopped (lock gone)" : "is dead (no endpoint answers)"} after ${Date.now() - t0} ms: taking over`);
      return "take-over";
    }
    if (step.kind === "give-up") {
      log.line(`hand-over: the holder did not answer within ${Date.now() - t0} ms`);
      say(t.holderNotAnswering(read.kind === "held" ? String(read.info.pid) : "?", layout.dataDir, layout.lockFile));
      return EXIT.HOLDER_NOT_ANSWERING;
    }
    const url = `http://${LOOPBACK_HOST}:${step.port}/`;
    say(t.answersAt(url));
    const link = await requestSignInLink(layout.dataDir);
    log.line(`${link ? "handed over with a new sign-in link" : "handed over without a sign-in link"} after ${Date.now() - t0} ms`);
    if (!link) {
      say(t.noNewLink(path.join(layout.dataDir, "admin.yml")));
      if (options.openBrowser && !(await openBrowser(url))) say(t.noBrowserForAddress);
    } else if (!options.openBrowser) {
      say(t.newSignInLink(link));
    } else if (await openBrowser(link)) {
      say(t.openedSignedIn);
    } else {
      say(t.noBrowserForLink(link));
    }
    return EXIT.HANDED_OVER;
  }
}

/** `--stop`: ask the running instance to stop and wait for its lock to go. */
async function stopRunning(layout: LauncherLayout, t: Messages): Promise<ExitCode> {
  const read = readLock(layout.lockFile);
  if (read.kind !== "held" || !(await lockIsLive(read, defaultLockDeps))) {
    say(t.notRunning(layout.dataDir));
    return EXIT.NOT_RUNNING;
  }
  writeFileSync(stopRequestFile(layout.dataDir), String(process.pid));
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (readLock(layout.lockFile).kind === "absent") {
      say(t.stopped);
      return EXIT.OK;
    }
    await sleep(250);
  }
  say(t.didNotStopInTime);
  return EXIT.STOP_TIMED_OUT;
}

function tail(file: string, lines = 25): string {
  try {
    return readFileSync(file, "utf8").split("\n").slice(-lines - 1).join("\n");
  } catch {
    return "";
  }
}

interface Started {
  child: ChildProcess;
  port: number;
  endpoint: string;
  /** Resolves true once the child listens on its endpoint, false when it exited first. */
  listening: Promise<boolean>;
  exited: () => boolean;
  exitCode: () => number | null;
}

/** The server child's liveness endpoint: fixed by the data directory and the instance id. */
function serverEndpointOf(layout: LauncherLayout, instance: string): string {
  return endpointCandidates({ platform: process.platform, dataDir: layout.dataDir, id: instance, role: "server", env: process.env })[0];
}

function startServer(layout: LauncherLayout, port: number, serverLog: RotatingLog, instance: string, endpoint: string, version: string, noHello = false, lan = false, lanPortMovedFrom?: number): Started {
  const env = {
    ...buildServerEnv({ parent: process.env, platform: process.platform, appDir: layout.appDir, dataDir: layout.dataDir, tmpDir: layout.tmpDir, port, version, noHello, lan, lanPortMovedFrom }),
    [SERVER_ROLE_VAR]: layout.appDir,
    [SERVER_ENDPOINT_VAR]: endpoint,
    [SERVER_INSTANCE_VAR]: instance,
  } as unknown as NodeJS.ProcessEnv;
  const sea = loadSea();
  // In a single executable the binary itself is the runtime; in development `node launcher.cjs`.
  const args = sea?.isSea() ? [] : [process.argv[1]];
  const child = spawn(process.execPath, args, {
    cwd: layout.appDir,
    env,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });
  let exited = false;
  let code: number | null = null;
  const listening = new Promise<boolean>((resolve) => {
    child.on("message", (m) => {
      if (isListeningMessage(m)) resolve(true);
    });
    child.on("exit", () => resolve(false));
  });
  child.on("exit", (c, signal) => {
    exited = true;
    code = c ?? (signal ? 128 : 1);
  });
  child.stdout?.on("data", (chunk: Buffer) => serverLog.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => serverLog.write(chunk));
  return { child, port, endpoint, listening, exited: () => exited, exitCode: () => code };
}

function stopServer(started: Started, log: RotatingLog, timeoutMs = 20_000): Promise<number | null> {
  return new Promise((resolve) => {
    if (started.exited()) return resolve(started.exitCode());
    const timer = setTimeout(() => {
      log.line(`server did not stop within ${timeoutMs} ms: killing it`);
      started.child.kill("SIGKILL");
    }, timeoutMs);
    started.child.once("exit", () => {
      clearTimeout(timer);
      resolve(started.exitCode());
    });
    try {
      started.child.send({ type: "stop" });
    } catch {
      started.child.kill("SIGTERM");
    }
  });
}

/** Takes `<home>/maintenance.lock`, waiting up to `waitMs` (0: one attempt). */
async function acquireMaintenance(home: string, owner: { version: string; nonce: string; endpoint: string }, waitMs: number): Promise<HeldLock | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const r = await acquireLock(maintenanceLockFile(home), owner);
    if (r.ok) return r.lock;
    if (Date.now() >= until) return null;
    await sleep(250);
  }
}

/** The unpack's console lines: one rewritten line on a terminal, else a line per 10 %. */
function unpackProgress(t: Messages): UnpackProgress {
  return new UnpackProgress({
    write: (text) => process.stdout.write(text),
    isTTY: Boolean(process.stdout.isTTY),
    now: () => Date.now(),
    line: t.unpackProgress,
  });
}

/** The backups' start step; an exit code when the start must stop (BACKUP_FAILED after an update), else null. */
/** The data's recorded migrations this version does not know (empty when unknown: the server's check decides then). */
function newerMigrationsInData(dataDir: string, appDir: string): string[] {
  let known: string[];
  try {
    known = migrationNames(path.join(appDir, "prisma", "migrations"));
  } catch {
    return [];
  }
  return known.length > 0 ? unknownMigrations(readSchemaHead(dataDir), known) : [];
}

async function runStartBackups(dataDir: string, version: string, t: Messages, log: RotatingLog): Promise<ExitCode | null> {
  const t0 = Date.now();
  let announced: "backup" | "restore" | null = null;
  const when = (iso: string) => iso.replace("T", " ").slice(0, 16) + " UTC";
  const pending = await readRestoreRequest(dataDir);
  if (pending) say(t.restoring(when(backupTimeOf(pending.backupId))));
  const result = await backupsAtStart(dataDir, {
    appVersion: version,
    log: (l) => log.line(l),
    onProgress: (phase) => {
      // Said once, and only for a backup that takes a moment (most starts copy a few MB in well under a second).
      if (phase === "backup" && announced === null && Date.now() - t0 > 1500) {
        announced = "backup";
        say(t.backingUp);
      }
    },
  });
  if (result.recovered) log.line(`interrupted restore: ${result.recovered}`);
  const r = result.restore;
  if (r.kind === "restored") say(t.restored(when(r.backup.createdAt)));
  else if (r.kind === "refused") say(t.restoreRefused(when(backupTimeOf(r.backupId)), r.reason));
  else if (r.kind === "failed") say(t.restoreFailed(r.reason));
  if (result.backup && announced) say(t.backedUp(mb(result.backup.bytesCopied), ((Date.now() - t0) / 1000).toFixed(1)));
  if (result.failed) {
    const reason = result.failed.error instanceof Error ? result.failed.error.message : String(result.failed.error);
    if (result.failed.fatal) {
      say(t.backupFailedFatal(reason));
      return EXIT.BACKUP_FAILED;
    }
    say(t.backupFailed(reason));
  }
  return null;
}

/** `20261218-142501-123-start` → `2026-12-18T14:25:01` (for the console). */
function backupTimeOf(id: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : id;
}

async function run(options: RunOptions, t: Messages): Promise<ExitCode> {
  const { manifest, archives } = readAssets();
  const home = resolveHome({ env: process.env, platform: process.platform, homedir: os.homedir() });
  const layout = launcherLayout(home, manifest.version, process.platform, options.dataDir);
  if (options.stop) return stopRunning(layout, t);

  for (const dir of [layout.home, layout.dataDir, layout.logsDir, layout.tmpDir]) mkdirSync(dir, { recursive: true });
  const log = new RotatingLog(layout.logsDir, "launcher");
  const serverLog = new RotatingLog(layout.logsDir, "server");
  log.line(`start ${manifest.version} (${manifest.target}) pid ${process.pid}, data ${layout.dataDir}`);

  // The liveness endpoint first, then the lock that names it (lock.ts, invariant (I)).
  const instance = newInstanceId();
  let endpoint: Endpoint;
  try {
    endpoint = await listenEndpoint(
      endpointCandidates({ platform: process.platform, dataDir: layout.dataDir, id: instance, role: "launcher", env: process.env }),
      instance,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.line(`liveness endpoint failed: ${message}`);
    say(t.endpointFailed(message));
    log.close();
    serverLog.close();
    return EXIT.ENDPOINT_FAILED;
  }
  // The server child's endpoint is fixed by the data directory and the instance id: the lock names it from its
  // creation, so the lock is never rewritten (lock.ts, finding 90).
  const serverEndpoint = serverEndpointOf(layout, instance);
  const owner = { version: manifest.version, nonce: instance, endpoint: endpoint.address, serverEndpoint };
  const user: AppUser = { nonce: instance, version: manifest.version, pid: process.pid, endpoint: endpoint.address, serverEndpoint };

  let lock: HeldLock | null = null;
  let started: Started | null = null;
  let stopping = false;
  let registered = false;
  try {
    for (let takeOvers = 0; ; takeOvers += 1) {
      const acquired = await acquireLock(layout.lockFile, owner);
      if (acquired.ok) {
        lock = acquired.lock;
        break;
      }
      log.line(`lock held by pid ${acquired.holder.kind === "held" ? acquired.holder.info.pid : "?"}: handing over`);
      const handed = await handOver(layout, options, t, log, takeOvers === 0);
      if (handed !== "take-over") return handed;
      if (takeOvers + 1 >= MAX_TAKE_OVERS) {
        log.line(`hand-over: the holder stopped ${MAX_TAKE_OVERS} times while this start waited: giving up`);
        say(t.stoppedMeanwhile);
        return EXIT.HOLDER_NOT_ANSWERING;
      }
      say(t.takingOver);
    }
    log.line(`lock taken (endpoint ${endpoint.address})`);
    const leftovers = removeLockLeftovers(layout.lockFile, instance);
    if (leftovers.length > 0) log.line(`removed earlier holders' lock files: ${leftovers.join(", ")}`);
    say(t.banner(manifest.version));

    // Register as a user of this version and make sure it is unpacked — one launcher at a time (app-users.ts).
    const maintenance = await acquireMaintenance(home, owner, MAINTENANCE_WAIT_MS);
    if (!maintenance) {
      log.line("maintenance lock busy for 10 min: giving up");
      say(t.maintenanceBusy);
      return EXIT.MAINTENANCE_BUSY;
    }
    let install;
    try {
      registerAppUser(home, user);
      registered = true;
      const progress = unpackProgress(t);
      let announced = false;
      try {
        install = await ensureAppInstalled(home, manifest, archives, {
          isAlive: processIsAlive,
          log: (l) => log.line(l),
          onProgress: (done, total) => {
            if (!announced) {
              announced = true;
              say(t.firstStart);
            }
            progress.update(done, total);
          },
          concurrency: Number(process.env.OPENPAIRING_UNPACK_CONCURRENCY) || undefined,
        });
      } finally {
        progress.finish();
      }
    } catch (err) {
      if (err instanceof ArchiveCorruptError) {
        say(t.archiveDamaged(err.message));
        return EXIT.ARCHIVE_CORRUPT;
      }
      throw err;
    } finally {
      maintenance.release();
    }
    log.line(install.unpacked ? `unpacked ${install.files} files in ${install.ms} ms to ${layout.appDir}` : `app ${layout.appDir} already unpacked`);
    if (install.unpacked) say(t.unpacked(install.files, (install.ms / 1000).toFixed(1)));

    // Phase 5 D: data of a NEWER version is refused before anything touches it (backup, retention, the server:
    // opening the database rewrites pg_control) — from the data directory's schema head (src/lib/offline/schema-head.ts).
    const newer = newerMigrationsInData(layout.dataDir, layout.appDir);
    if (newer.length > 0) {
      log.line(`refused: the data holds migrations this version does not know: ${newer.join(", ")}`);
      say(t.dataTooNew(layout.dataDir, manifest.version, `\n  ${newer.join("\n  ")}`));
      return EXIT.DATA_TOO_NEW;
    }

    // Phase 5 A: an interrupted restore, a requested restore, then a backup when the data changed — with the server
    // stopped, before it opens the database and applies its migrations (src/lib/offline/backups/at-start.ts).
    const backups = await runStartBackups(layout.dataDir, manifest.version, t, log);
    if (backups !== null) return backups;

    // Only this instance uses its data directory's temporary files and hand-over files.
    for (const name of readdirSync(layout.tmpDir)) rmSync(path.join(layout.tmpDir, name), { recursive: true, force: true });
    rmSync(stopRequestFile(layout.dataDir), { force: true });
    clearHandoff(layout.dataDir);
    void removeDeadSockets(layout.dataDir, new Set([endpoint.address])).then((r) => r.length > 0 && log.line(`removed dead sockets: ${r.join(", ")}`));

    const t0 = Date.now();
    // Phase 4: "allow other devices on this network" — the stored switch, or --lan / --no-lan for this start.
    const lanSettings = readSettings(layout.dataDir);
    const lan = lanEnabled(options.lan, lanSettings);
    const bindHost = lan ? LAN_BIND_HOST : LOOPBACK_HOST;
    const wantedPort = firstPort(options.port, lan, lanSettings, DEFAULT_PORT);
    for (let attempt = 0; ; attempt += 1) {
      const port = await findFreePort(wantedPort, bindHost, { strict: options.port !== undefined });
      if (port === null) {
        say(options.port ? t.portInUse(options.port) : t.noFreePort(wantedPort));
        return EXIT.NO_PORT;
      }
      clearHandoff(layout.dataDir);
      log.line(`starting the server on ${bindHost}:${port}${lan ? " (other devices allowed)" : ""}`);
      serverLog.line(`---- launcher: server start ${manifest.version} on ${bindHost}:${port}`);
      // Finding 87c: the stored LAN port was busy — slips printed for it name another address now (the card says so).
      const movedFrom = lan && lanSettings.port != null && port !== lanSettings.port ? lanSettings.port : undefined;
      started = startServer(layout, port, serverLog, instance, serverEndpoint, manifest.version, options.noHello === true, lan, movedFrom);
      const current = started;
      // The server may open the database only once it listens on the endpoint the lock names (lock.ts, invariant (I)).
      if (await current.listening) current.child.send({ type: "go" });
      const outcome = await waitForHealth(port, LOOPBACK_HOST, () => current.exited() || readStartError(layout.dataDir) !== null);
      if (outcome === "healthy") break;
      const startError = readStartError(layout.dataDir);
      if (startError) {
        await stopServer(current, log);
        const { text, code } = startErrorText(startError, manifest.version, layout.dataDir, options.lang ?? "en");
        log.line(`start error ${startError.code}: ${startError.message}`);
        say(text);
        return code;
      }
      if (outcome === "timeout") await stopServer(current, log);
      const recent = tail(serverLog.file());
      // The port was taken between the check and the server's listen: try the next one.
      if (/EADDRINUSE/.test(recent) && options.port === undefined && attempt < 3) continue;
      say(t.serverDidNotStart(outcome === "timeout" ? t.serverNoAnswer : t.serverExitCode(current.exitCode()), serverLog.file(), recent));
      return EXIT.SERVER_FAILED;
    }
    const server = started;
    lock.markReady({ port: server.port, serverPid: server.child.pid });
    const url = `http://${LOOPBACK_HOST}:${server.port}`;
    log.line(`server answers at ${url} after ${Date.now() - t0} ms`);

    // Older versions' app directories, unless another data directory's launcher runs one (finding 27).
    const cleanup = await acquireMaintenance(home, owner, 0);
    if (cleanup) {
      try {
        const inUse = await liveAppVersions(home, (address, id) => probeEndpoint(address, id));
        removeObsoleteApps(home, manifest.version, { isAlive: processIsAlive, log: (l) => log.line(l), inUse });
      } finally {
        cleanup.release();
      }
    } else {
      log.line("maintenance lock busy: older app directories are left for a later start");
    }

    say(t.runningAt(url));
    if (lan) {
      rememberLanPort(layout.dataDir, lanSettings, server.port);
      const addresses = currentLanAddresses();
      const first = addresses.find((a) => a.address === lanSettings.preferredAddress) ?? addresses[0];
      const qr = first && process.stdout.isTTY ? await terminalQr(`http://${first.address}:${server.port}`) : "";
      for (const line of lanConsoleLines({ t, port: server.port, wantedPort, addresses, preferred: lanSettings.preferredAddress, platform: process.platform, exe: process.execPath, qr })) say(line);
      log.line(`other devices: ${addresses.map((a) => `${a.address} (${a.interfaceName})`).join(", ") || "no address"} on port ${server.port}`);
    }
    say(t.dataLine(layout.dataDir));
    say(t.logsLine(layout.logsDir));
    say(t.closeToStop);

    let link: string | null = null;
    for (let i = 0; i < 40 && !link; i += 1) {
      link = takeSignInLink(layout.dataDir);
      if (!link) await sleep(250);
    }
    const adminYml = path.join(layout.dataDir, "admin.yml");
    if (!link) say(t.noLinkMade(adminYml));
    else if (!options.openBrowser) say(t.signIn(link));
    else if (await openBrowser(link)) say(t.openedLink);
    else say(t.noBrowserForLink(link));

    // New sign-in links on request (a second start, Enter here): forwarded to the server (finding 25).
    const sweeper = new PickupSweeper(layout.dataDir);
    const forwardRequests = () => {
      for (const id of claimSignInRequests(layout.dataDir)) {
        try {
          server.child.send({ type: "sign-in-link", id });
          sweeper.track(id);
          log.line("forwarded a sign-in link request to the server");
        } catch {
          // the server is gone: the exit handler reports it
        }
      }
      for (const id of sweeper.sweep()) log.line(`removed a sign-in link nobody took (${id.slice(0, 8)}…)`);
    };

    if (process.stdin.isTTY) {
      say(t.enterForLink);
      let busy = false;
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", () => {
        if (busy || stopping) return;
        busy = true;
        void requestSignInLink(layout.dataDir)
          .then(async (fresh) => {
            if (!fresh) say(t.noNewLink(adminYml));
            else if (!options.openBrowser) say(t.newSignInLink(fresh));
            else if (await openBrowser(fresh)) say(t.openedSignedIn);
            else say(t.noBrowserForLink(fresh));
          })
          .finally(() => {
            busy = false;
          });
      });
      process.stdin.resume();
    }

    return await new Promise<ExitCode>((resolve) => {
      const stop = async (why: string) => {
        if (stopping) return;
        stopping = true;
        clearInterval(poll);
        log.line(`${why}: stopping the server`);
        say(t.stopping);
        const t1 = Date.now();
        const code = await stopServer(server, log);
        log.line(`server stopped (exit ${code}) in ${Date.now() - t1} ms`);
        resolve(EXIT.OK);
      };
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void stop(signal));
      const poll = setInterval(() => {
        if (existsSync(stopRequestFile(layout.dataDir))) {
          rmSync(stopRequestFile(layout.dataDir), { force: true });
          void stop("--stop");
          return;
        }
        forwardRequests();
      }, 500);
      poll.unref();
      server.child.once("exit", (code) => {
        clearInterval(poll);
        if (stopping) return;
        log.line(`server exited unexpectedly (code ${code})`);
        say(t.stoppedUnexpectedly(code, serverLog.file(), tail(serverLog.file())));
        resolve(EXIT.SERVER_FAILED);
      });
    });
  } catch (err) {
    // Finding 90: every failure says why — on the console and in launcher.log — with its own exit code.
    const failure = classifyStartupError(err, t, log.file());
    log.line(failure.logLine);
    say(failure.text);
    return failure.code;
  } finally {
    if (started && !started.exited()) await stopServer(started, log);
    // Only the holder's own hand-over files: a second start must not touch the running instance's.
    if (lock) clearHandoff(layout.dataDir);
    lock?.release();
    if (registered) unregisterAppUser(home, instance);
    endpoint.close();
    log.line("launcher exit");
    log.close();
    serverLog.close();
  }
}

async function main(): Promise<void> {
  const role = process.env[SERVER_ROLE_VAR];
  if (role) return runServerMode(role);

  // A single executable repeats the binary at argv[1] (Node's SEA); `node launcher.cjs` has the script there.
  const parsed = parseArgs(process.argv.slice(2));
  const lang: Lang = detectLang({ explicit: "lang" in parsed ? parsed.lang : undefined, env: process.env, intlLocale: intlLocale() });
  const t = messages(lang);
  let code: ExitCode;
  if (parsed.command === "help") {
    const version = embeddedVersion();
    const home = resolveHome({ env: process.env, platform: process.platform, homedir: os.homedir() });
    say(t.help(version, path.join(home, appDirName(version), "licenses")));
    code = EXIT.OK;
  } else if (parsed.command === "version") {
    say(embeddedVersion());
    code = EXIT.OK;
  } else if (parsed.command === "error") {
    process.stderr.write(`${t.usage(parsed.error)}\n`);
    code = EXIT.USAGE;
  } else {
    try {
      code = await run({ ...parsed, lang }, t);
    } catch (err) {
      // Before the log exists (creating the data directory): the console only.
      const failure = classifyStartupError(err, t, "-");
      say(failure.text);
      code = failure.code;
    }
  }
  await pauseOnError(code, t);
  process.exit(code);
}

void main();
