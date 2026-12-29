import { spawn, execFileSync } from "node:child_process";
import { writeFile, readFile, unlink, access } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ChildProcess } from "node:child_process";
import type { PairingEngine, PairingInput, PairingOutput } from "./types";
import { pairingInputToTrf, teamPairingInputToTrf, buildReverseIdMap } from "./trf-writer";
import { collectWithdrawnPairingNumbers, parsePairingOutput } from "./output-parser";
import { createInterface } from "node:readline";

/**
 * Timeout for a single pairing round once the request reaches the daemon.
 * Configurable via JAVAFO_TIMEOUT_MS so heavily-loaded CI hosts can grant
 * more headroom without a code change.
 */
const TIMEOUT_MS = Number(process.env.JAVAFO_TIMEOUT_MS) || 60_000;

/**
 * Timeout for the daemon's initial JVM warmup + READY handshake. Cold JVM
 * start is normally <500ms even under 4-way contention, so the default is
 * deliberately generous; override via JAVAFO_START_TIMEOUT_MS if needed.
 */
const START_TIMEOUT_MS = Number(process.env.JAVAFO_START_TIMEOUT_MS) || 60_000;
const DAEMON_JAVA_SOURCE = join(dirname(fileURLToPath(import.meta.url)), "JaVaFoDaemon.java");

/**
 * Resolve the path to the java executable.
 * Checks JAVA_PATH env var first, falls back to "java" (resolved via PATH on both Linux and Windows).
 */
function getJavaPath(): string {
  return process.env.JAVA_PATH ?? "java";
}

/**
 * Resolve the path to the javafo.jar file.
 * Checks JAVAFO_PATH env var first, then bin/ relative to project root.
 * The JAR is cross-platform — no OS-specific variants needed.
 */
function getJarPath(): string {
  if (process.env.JAVAFO_PATH) {
    return process.env.JAVAFO_PATH;
  }
  return join(process.cwd(), "bin", "javafo.jar");
}

/**
 * Check that Java is available on the system.
 */
function checkJava(javaPath: string): void {
  try {
    execFileSync(javaPath, ["-version"], { stdio: "pipe", timeout: 10_000 });
  } catch {
    throw new Error(
      "JaVaFo requires Java Runtime Environment — install Java 8+ and ensure `java` is on your PATH"
    );
  }
}

/**
 * Compile the JaVaFoDaemon wrapper if not already compiled.
 * The .class file is placed next to the .java source.
 */
function ensureDaemonCompiled(javaPath: string): string {
  const sourceDir = dirname(DAEMON_JAVA_SOURCE);
  const classFile = join(sourceDir, "JaVaFoDaemon.class");

  // Recompile when the .class is missing OR older than the .java source.
  // The .class is a gitignored build artifact: a stale one left over from an
  // earlier protocol revision (e.g. bare "READY" vs "##JAVAFO-DAEMON-READY##")
  // would run silently and never complete the handshake, surfacing only as a
  // 60s "failed to start within timeout". An mtime check makes a source edit
  // always rebuild the class.
  const stale =
    !existsSync(classFile) ||
    statSync(classFile).mtimeMs < statSync(DAEMON_JAVA_SOURCE).mtimeMs;

  if (stale) {
    const javacPath = javaPath.replace(/java$/, "javac").replace(/java\.exe$/, "javac.exe");
    try {
      execFileSync(javacPath, [DAEMON_JAVA_SOURCE], { stdio: "pipe", timeout: 30_000 });
    } catch (err) {
      throw new Error(
        `Failed to compile JaVaFoDaemon.java: ${err instanceof Error ? err.message : err}`
      );
    }
  }

  return sourceDir;
}

// Shared daemon process — lazily started, reused across engine instances.
//
// The daemon multiplexes every pairing request over ONE stdin/stdout pipe and
// processes them strictly serially. The protocol therefore only supports a
// single in-flight request at a time. Because the daemon is a module-level
// singleton, concurrent callers (e.g. multiple Playwright workers hitting one
// dev server, or two rounds firing at once) would otherwise stomp on the
// shared response handler — the second caller overwrites the first's
// `pendingResolve`, the daemon's first OK resolves the wrong request, and the
// second OK is dropped, leaving the first caller to hang until its timeout.
//
// We serialize all daemon access through `requestChain`: each request awaits
// the previous one, so exactly one request owns `pendingResolve` at any moment.
let daemonProcess: ChildProcess | null = null;
let daemonReady: Promise<void> | null = null;
let pendingResolve: ((value: string) => void) | null = null;
let requestChain: Promise<void> = Promise.resolve();

/**
 * Bounded tail of the daemon's stderr. JaVaFo writes its diagnostics (stack
 * traces, TRF parse errors) there, while the ERROR marker on stdout carries
 * only a one-line summary. The tail is cleared when a request is sent, so an
 * error carries the output of the failed request only (requests are
 * serialized, see `requestChain`), and attached to the thrown error the way
 * bbp-engine.ts attaches bbpPairings' stderr.
 */
const STDERR_TAIL_MAX = 2_000;
let stderrTail = "";

function appendStderr(chunk: unknown): void {
  stderrTail = (stderrTail + String(chunk)).slice(-STDERR_TAIL_MAX);
}

/** `message`, plus the stderr tail when there is one. */
function withStderr(message: string): string {
  const tail = stderrTail.trim();
  return tail ? `${message} (stderr: ${tail})` : message;
}

function startDaemon(javaPath: string, jarPath: string, classDir: string): Promise<void> {
  if (daemonReady) return daemonReady;

  daemonReady = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill();
      daemonReady = null;
      reject(new Error(withStderr("JaVaFo daemon failed to start within timeout")));
    }, START_TIMEOUT_MS);

    stderrTail = "";

    const proc = spawn(javaPath, ["-cp", classDir, "JaVaFoDaemon", jarPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      daemonProcess = null;
      daemonReady = null;
      // Fail any in-flight request so it doesn't wait for its own timeout.
      if (pendingResolve) pendingResolve("##JAVAFO-DAEMON-ERROR## daemon process error");
      if (settled) return;
      settled = true;
      reject(new Error(`Failed to start JaVaFo daemon: ${err.message}`));
    });

    proc.on("exit", () => {
      clearTimeout(timer);
      daemonProcess = null;
      daemonReady = null;
      // A request that was waiting on this daemon must not hang to timeout.
      if (pendingResolve) pendingResolve("##JAVAFO-DAEMON-ERROR## daemon exited");
      if (settled) return;
      settled = true;
      reject(new Error(withStderr("JaVaFo daemon exited before becoming ready")));
    });

    // Drain stderr so JaVaFo doesn't deadlock when its stderr pipe buffer
    // fills (~64KB on Linux). JaVaFo can be chatty on withdrawal-heavy TRFs.
    // Only a bounded tail is kept, for the error of a failed request.
    proc.stderr?.on("data", appendStderr);

    const rl = createInterface({ input: proc.stdout! });
    rl.on("line", (line) => {
      // Only marker lines are protocol — everything else is JaVaFo chatter
      // and is ignored. Markers always start with "##JAVAFO-DAEMON-".
      if (line === "##JAVAFO-DAEMON-READY##") {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        daemonProcess = proc;
        resolve();
        return;
      }
      if (
        line === "##JAVAFO-DAEMON-OK##" ||
        line.startsWith("##JAVAFO-DAEMON-ERROR##")
      ) {
        if (pendingResolve) {
          const cb = pendingResolve;
          pendingResolve = null;
          cb(line);
        }
      }
      // Anything else: ignore (JaVaFo diagnostic stdout)
    });
  });

  return daemonReady;
}

/**
 * Send a single pairing request to the daemon and wait for its response.
 * Callers MUST hold the request-chain lock (see runJaVaFo) so that only one
 * request is in flight — `pendingResolve` is shared, single-slot state.
 */
function sendDaemonRequest(inputPath: string, outputPath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (!daemonProcess?.stdin?.writable) {
      reject(new Error("JaVaFo daemon is not running"));
      return;
    }

    const timer = setTimeout(() => {
      pendingResolve = null;
      reject(new Error(withStderr("JaVaFo pairing engine timed out")));
    }, TIMEOUT_MS);

    pendingResolve = (line: string) => {
      clearTimeout(timer);
      if (line === "##JAVAFO-DAEMON-OK##") {
        resolve();
      } else if (line.startsWith("##JAVAFO-DAEMON-ERROR##")) {
        reject(
          new Error(
            withStderr(
              `JaVaFo pairing failed: ${line.slice("##JAVAFO-DAEMON-ERROR##".length).trim()}`,
            ),
          ),
        );
      } else {
        // Should never happen — the readline filter only forwards markers.
        try { daemonProcess?.kill(); } catch { /* ignore */ }
        daemonProcess = null;
        daemonReady = null;
        reject(new Error(`Unexpected daemon response: ${line}`));
      }
    };

    // This request's diagnostics only (earlier requests' chatter is dropped).
    stderrTail = "";
    daemonProcess.stdin.write(`${inputPath} -p ${outputPath}\n`);
  });
}

async function runJaVaFo(
  javaPath: string,
  jarPath: string,
  inputPath: string,
  outputPath: string
): Promise<void> {
  const classDir = ensureDaemonCompiled(javaPath);
  // Serialize the entire start + request cycle. Concurrent callers queue
  // behind one another so only one request ever owns `pendingResolve`, and
  // only one caller drives daemon startup. Errors don't poison the chain.
  const run = requestChain.then(async () => {
    await startDaemon(javaPath, jarPath, classDir);
    await sendDaemonRequest(inputPath, outputPath);
  });
  requestChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export class JaVaFoEngine implements PairingEngine {
  async generatePairings(input: PairingInput): Promise<PairingOutput> {
    const javaPath = getJavaPath();
    const jarPath = getJarPath();

    checkJava(javaPath);

    try {
      await access(jarPath);
    } catch {
      throw new Error(
        "javafo.jar not found — run `npm run install-javafo`"
      );
    }

    const targetRound = input.gameHistory.length + 1;
    // JaVaFo dialect: JaVaFo ignores the TRF26 250/152 codes, so acceleration
    // and initial color reach it via XXA/XXC extension lines (see TrfDialect).
    const trfContent = pairingInputToTrf(input, targetRound, { dialect: "javafo" });

    const id = randomUUID();
    const inputPath = join(tmpdir(), `javafo-input-${id}.trf`);
    const outputPath = join(tmpdir(), `javafo-output-${id}.trf`);

    try {
      // mode 0o600 — see comment in bbp-engine.ts. TRF files contain
      // tournament rosters; owner-only perms prevent co-tenant reads.
      await writeFile(inputPath, trfContent, { encoding: "utf-8", mode: 0o600 });
      await runJaVaFo(javaPath, jarPath, inputPath, outputPath);

      const outputContent = await readFile(outputPath, "utf-8");
      const reverseIdMap = buildReverseIdMap(input.players);
      const withdrawnNumbers = collectWithdrawnPairingNumbers(input.players);
      return parsePairingOutput(outputContent, reverseIdMap, input.players.length, withdrawnNumbers);
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  }

  async generatePairingsWithTrf(
    input: PairingInput,
    cumulativeScores: Map<string, number>
  ): Promise<PairingOutput> {
    const javaPath = getJavaPath();
    const jarPath = getJarPath();

    checkJava(javaPath);

    try {
      await access(jarPath);
    } catch {
      throw new Error(
        "javafo.jar not found — run `npm run install-javafo`"
      );
    }

    const targetRound = input.gameHistory.length + 1;
    // JaVaFo dialect — see generatePairings above.
    const trfContent = teamPairingInputToTrf(input, targetRound, cumulativeScores, {
      dialect: "javafo",
    });

    const id = randomUUID();
    const inputPath = join(tmpdir(), `javafo-input-${id}.trf`);
    const outputPath = join(tmpdir(), `javafo-output-${id}.trf`);

    try {
      // mode 0o600 — see comment in bbp-engine.ts. TRF files contain
      // tournament rosters; owner-only perms prevent co-tenant reads.
      await writeFile(inputPath, trfContent, { encoding: "utf-8", mode: 0o600 });
      await runJaVaFo(javaPath, jarPath, inputPath, outputPath);

      const outputContent = await readFile(outputPath, "utf-8");
      const reverseIdMap = buildReverseIdMap(input.players);
      const withdrawnNumbers = collectWithdrawnPairingNumbers(input.players);
      return parsePairingOutput(outputContent, reverseIdMap, input.players.length, withdrawnNumbers);
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  }
}
