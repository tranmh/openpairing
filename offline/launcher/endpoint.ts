/**
 * The liveness endpoint of a running OpenPairing (docs/plans/offline-single-binary.md,
 * Phase 2, finding 26): every launcher, and every server it starts, listens
 * on a local endpoint of its own for its whole life and answers each
 * connection with `OPENPAIRING <instance id>`. The single-instance lock
 * (`lock.ts`) and the app-directory registry (`app-users.ts`) name these
 * endpoints, so "is the holder still running?" is asked of the operating
 * system's endpoint table, not of a process id that a reboot may have handed
 * to an unrelated program.
 *
 * - Windows: a named pipe `\\.\pipe\openpairing-<id>` (machine-wide
 *   namespace). The name exists while any handle of the listening process is
 *   open; the system closes them when the process ends, however it ends
 *   (crash, kill, power cut + reboot). Connecting to a name that does not
 *   exist fails with ENOENT.
 * - Linux: a unix socket file `openpairing-<id16>.sock`, in the data
 *   directory when the path fits the 108-byte limit of `sun_path` (then it is
 *   visible to exactly those who can see the database), else in
 *   `$XDG_RUNTIME_DIR`, the temporary directory, or `/tmp` (the first whose
 *   path fits). The path is recorded where it is needed (the lock, the
 *   registry), so a contender never has to derive it from its own
 *   environment. After the process ends, connecting fails with ECONNREFUSED
 *   (the file stays: removed by a clean exit, or later by `removeDeadSockets`)
 *   — or ENOENT once the file is gone.
 *
 * `probeEndpoint` therefore reads only ENOENT and ECONNREFUSED as "nobody
 * listens there" (a fact the kernel states); an answer with the expected id
 * is "alive"; anything else (a timeout, a busy pipe, an error of another
 * kind) is "unknown", which every caller treats as alive.
 *
 * The id is random per process start, so one endpoint name is never used by
 * two processes, and an endpoint found dead stays dead.
 */
import { chmodSync, readdirSync, statSync, unlinkSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const ENDPOINT_GREETING = "OPENPAIRING";
export const PROBE_TIMEOUT_MS = 3000;
/** `sun_path` holds 108 bytes on Linux, including the terminating NUL; keep a margin. */
export const UNIX_PATH_MAX = 100;
const SOCKET_PREFIX = "openpairing-";

export type EndpointRole = "launcher" | "server";

/** The endpoint's file / pipe name for a role. */
export function endpointName(id: string, role: EndpointRole, platform: NodeJS.Platform): string {
  const suffix = role === "server" ? "-s" : "";
  return platform === "win32" ? `${SOCKET_PREFIX}${id}${suffix}` : `${SOCKET_PREFIX}${id.slice(0, 16)}${suffix}.sock`;
}

export interface EndpointInputs {
  platform: NodeJS.Platform;
  dataDir: string;
  id: string;
  role: EndpointRole;
  env: Readonly<Record<string, string | undefined>>;
  tmpdir?: string;
}

/**
 * The addresses to try, in order: one pipe name on Windows; on Linux the
 * data directory, `$XDG_RUNTIME_DIR`, the temporary directory, `/tmp` —
 * those whose full path fits `sun_path`.
 */
export function endpointCandidates({ platform, dataDir, id, role, env, tmpdir = os.tmpdir() }: EndpointInputs): string[] {
  const name = endpointName(id, role, platform);
  if (platform === "win32") return [`\\\\.\\pipe\\${name}`];
  const runtime = env.XDG_RUNTIME_DIR?.trim();
  const dirs = [dataDir, ...(runtime && path.posix.isAbsolute(runtime) ? [runtime] : []), tmpdir, "/tmp"];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    const full = path.posix.join(dir, name);
    if (seen.has(full) || Buffer.byteLength(full, "utf8") > UNIX_PATH_MAX) continue;
    seen.add(full);
    out.push(full);
  }
  return out;
}

export interface Endpoint {
  address: string;
  /** Stops listening (a unix socket file is removed by it). */
  close(): void;
}

function listenOn(address: string, id: string): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.end(`${ENDPOINT_GREETING} ${id}\n`);
    });
    server.once("error", reject);
    server.listen({ path: address, exclusive: true }, () => {
      server.removeListener("error", reject);
      server.on("error", () => {});
      resolve(server);
    });
  });
}

/**
 * Listens on the first candidate that works. The server is unref'd: it never
 * keeps the process alive by itself, and the operating system closes it when
 * the process ends.
 */
export async function listenEndpoint(candidates: readonly string[], id: string, platform: NodeJS.Platform = process.platform): Promise<Endpoint> {
  let lastError: unknown = new Error("no address to listen on");
  for (const address of candidates) {
    try {
      const server = await listenOn(address, id);
      if (platform !== "win32") {
        try {
          chmodSync(address, 0o600);
        } catch {
          // a file system without modes: the directory's rights apply
        }
      }
      server.unref();
      let closed = false;
      return {
        address,
        close() {
          if (closed) return;
          closed = true;
          server.close();
        },
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export type ProbeResult = "alive" | "dead" | "unknown";

/**
 * Asks the endpoint who listens there: "alive" (it answers with `id`),
 * "dead" (the system says nobody listens: ENOENT / ECONNREFUSED, or a
 * listener answering with another id), "unknown" (no clear answer — callers
 * treat it as alive).
 */
export function probeEndpoint(address: string, id: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<ProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    let received = "";
    const done = (r: ProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(r);
    };
    const socket = net.connect({ path: address });
    const timer = setTimeout(() => done("unknown"), timeoutMs);
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      received += chunk;
      const newline = received.indexOf("\n");
      if (newline >= 0) done(received.slice(0, newline).trim() === `${ENDPOINT_GREETING} ${id}` ? "alive" : "dead");
      else if (received.length > 512) done("dead");
    });
    socket.on("end", () => done(received.trim() === `${ENDPOINT_GREETING} ${id}` ? "alive" : "unknown"));
    socket.on("error", (err: NodeJS.ErrnoException) => done(err.code === "ENOENT" || err.code === "ECONNREFUSED" ? "dead" : "unknown"));
  });
}

/**
 * Removes socket files of dead launchers / servers in `dir` (a killed process
 * leaves its file behind). Only files older than `minAgeMs` that refuse a
 * connection: a socket being bound right now is young, and a live one answers.
 */
export async function removeDeadSockets(dir: string, keep: ReadonlySet<string>, now = Date.now(), minAgeMs = 60_000): Promise<string[]> {
  if (process.platform === "win32") return [];
  const removed: string[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return removed;
  }
  for (const name of names) {
    if (!name.startsWith(SOCKET_PREFIX) || !name.endsWith(".sock")) continue;
    const full = path.join(dir, name);
    if (keep.has(full)) continue;
    try {
      const st = statSync(full);
      if (!st.isSocket() || now - st.mtimeMs < minAgeMs) continue;
    } catch {
      continue;
    }
    const refused = await new Promise<boolean>((resolve) => {
      const s = net.connect({ path: full });
      s.on("connect", () => {
        s.destroy();
        resolve(false);
      });
      s.on("error", (err: NodeJS.ErrnoException) => resolve(err.code === "ECONNREFUSED"));
    });
    if (!refused) continue;
    try {
      unlinkSync(full);
      removed.push(name);
    } catch {
      // gone meanwhile
    }
  }
  return removed;
}
