/**
 * What the offline start-up hands over to the launcher of the binary
 * (docs/plans/offline-single-binary.md, Phase 2), through two files in the
 * data directory — never by the launcher reading log text:
 *
 * - `sign-in-link`: the owner's one-time sign-in link (mode 0600; the
 *   launcher reads it, deletes it and opens the browser on it). Written
 *   instead of printing the link, so the link is in no log.
 * - `start-error.json`: why the start-up could not open the database
 *   (`{ code, migrations?, message }`), e.g. an older binary on a newer
 *   database (`UNKNOWN_MIGRATION_IN_DATABASE`), which the launcher shows in
 *   words.
 *
 * - `sign-in-link.<request id>`: a fresh one-time link asked for by a second
 *   start of the binary while this one runs (finding 25), or by the first
 *   launcher's "press Enter" — see "Sign-in link requests" below.
 *
 * Only when `OPENPAIRING_LAUNCHER=1` (set by the launcher); without it — a
 * development server in the profile — the link is printed as before.
 *
 * **Sign-in link requests.** A second start finds the data directory locked
 * by a running instance. It writes `sign-in-requests/<id>.req` (a random
 * id); the running launcher picks it up (deletes it at once), sends its
 * server the IPC message `{ type: "sign-in-link", id }`; the server's
 * start-up mints a new owner link (`sign-in-link.ts`) and writes
 * `sign-in-link.<id>` here (empty: none could be made); the second launcher
 * reads and deletes it and opens the browser on it. Trust boundary: only
 * someone who can write the data directory can ask, and the link comes back
 * into that directory (mode 0600) — the same people who can read the owner's
 * password (`admin.yml`) and the database itself. Concurrent requests carry
 * their own ids. A request older than `SIGN_IN_REQUEST_TTL_MS` (its asker was
 * killed) is dropped unanswered, and a link nobody took within
 * `SIGN_IN_LINK_PICKUP_MS` is deleted by the running launcher: the raw token
 * exists only in that file (the database keeps its hash), so a deleted file
 * leaves no usable link behind.
 *
 * Dependency-free (`node:fs`, `node:path`), so the launcher bundle shares the
 * file names and the reader with the start-up.
 */
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export const LAUNCHER_VAR = "OPENPAIRING_LAUNCHER";
export const SIGN_IN_LINK_FILE = "sign-in-link";
export const START_ERROR_FILE = "start-error.json";

export type StartErrorCode =
  | "UNKNOWN_MIGRATION_IN_DATABASE"
  | "FAILED_MIGRATION_IN_DATABASE"
  | "MIGRATION_FAILED"
  | "START_FAILED";

export interface StartError {
  code: StartErrorCode;
  migrations?: string[];
  message: string;
}

export function launcherHandoffRequested(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env[LAUNCHER_VAR] === "1";
}

export const SIGN_IN_REQUESTS_DIR = "sign-in-requests";
export const SIGN_IN_REQUEST_TTL_MS = 20_000;
export const SIGN_IN_LINK_PICKUP_MS = 30_000;

export function handoffFile(dataDir: string, name: typeof SIGN_IN_LINK_FILE | typeof START_ERROR_FILE): string {
  return path.join(dataDir, name);
}

/** A request id: random hex, so it is safe in a file name. */
export function isSignInRequestId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f]{16,64}$/.test(id);
}

export interface SignInLinkRequestMessage {
  type: "sign-in-link";
  id: string;
}

/** The launcher's IPC message asking the server for a new sign-in link. */
export function isSignInLinkRequestMessage(m: unknown): m is SignInLinkRequestMessage {
  return typeof m === "object" && m !== null && (m as { type?: unknown }).type === "sign-in-link" && isSignInRequestId((m as { id?: unknown }).id);
}

export function signInRequestsDir(dataDir: string): string {
  return path.join(dataDir, SIGN_IN_REQUESTS_DIR);
}

export function requestedSignInLinkFile(dataDir: string, id: string): string {
  if (!isSignInRequestId(id)) throw new Error(`not a sign-in request id: ${id}`);
  return path.join(dataDir, `${SIGN_IN_LINK_FILE}.${id}`);
}

/** The server's answer to request `id`: the link, or "" when none could be made. */
export function writeRequestedSignInLink(dataDir: string, id: string, url: string | null): void {
  writeAtomic(requestedSignInLinkFile(dataDir, id), url ? `${url}\n` : "");
}

/** The answer to request `id`, read and deleted: `undefined` while there is none yet, `null` = no link could be made. */
export function takeRequestedSignInLink(dataDir: string, id: string): string | null | undefined {
  const file = requestedSignInLinkFile(dataDir, id);
  let url: string;
  try {
    url = readFileSync(file, "utf8").trim();
  } catch {
    return undefined;
  }
  rmSync(file, { force: true });
  return url || null;
}

/** Writes `content` to `file` atomically (temp file + rename), mode 0600. */
function writeAtomic(file: string, content: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, content, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
}

export function writeSignInLink(dataDir: string, url: string): void {
  writeAtomic(handoffFile(dataDir, SIGN_IN_LINK_FILE), `${url}\n`);
}

/** Reads and deletes the sign-in link (null when not there yet). */
export function takeSignInLink(dataDir: string): string | null {
  const file = handoffFile(dataDir, SIGN_IN_LINK_FILE);
  let url: string;
  try {
    url = readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
  rmSync(file, { force: true });
  return url || null;
}

/** The start error of a failed database open: the migration runner's refusal by its `code`, else generic. */
export function classifyStartError(err: unknown): StartError {
  for (let e: unknown = err, depth = 0; e && depth < 8; depth += 1) {
    const candidate = e as { name?: string; code?: unknown; migrations?: unknown; migration?: unknown; message?: string; cause?: unknown };
    if (candidate.name === "MigrationRefusedError" && (candidate.code === "UNKNOWN_MIGRATION_IN_DATABASE" || candidate.code === "FAILED_MIGRATION_IN_DATABASE")) {
      return {
        code: candidate.code,
        migrations: Array.isArray(candidate.migrations) ? candidate.migrations.map(String) : [],
        message: String(candidate.message ?? ""),
      };
    }
    if (candidate.name === "MigrationFailedError") {
      return { code: "MIGRATION_FAILED", migrations: candidate.migration ? [String(candidate.migration)] : [], message: String(candidate.message ?? "") };
    }
    e = candidate.cause;
  }
  return { code: "START_FAILED", message: err instanceof Error ? err.message : String(err) };
}

export function writeStartError(dataDir: string, error: StartError): void {
  writeAtomic(handoffFile(dataDir, START_ERROR_FILE), JSON.stringify(error));
}

export function readStartError(dataDir: string): StartError | null {
  try {
    const parsed = JSON.parse(readFileSync(handoffFile(dataDir, START_ERROR_FILE), "utf8")) as StartError;
    return typeof parsed?.code === "string" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Removes every hand-over file — the start's link, the start error, pending
 * sign-in requests and answers nobody took (the launcher, before it starts
 * the server: nothing stale is read, no link lies around).
 */
export function clearHandoff(dataDir: string): void {
  rmSync(handoffFile(dataDir, SIGN_IN_LINK_FILE), { force: true });
  rmSync(handoffFile(dataDir, START_ERROR_FILE), { force: true });
  rmSync(signInRequestsDir(dataDir), { recursive: true, force: true });
  let names: string[] = [];
  try {
    names = readdirSync(dataDir);
  } catch {
    // no data directory yet
  }
  for (const name of names) if (name.startsWith(`${SIGN_IN_LINK_FILE}.`)) rmSync(path.join(dataDir, name), { force: true });
}
