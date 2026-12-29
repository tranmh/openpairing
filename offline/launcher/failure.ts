/**
 * Finding 90: no launcher exit without its reason. An error thrown during
 * the start (a file operation in the data directory, the lock, the unpack)
 * is mapped to the exit code that names its cause, with a console text; only
 * an error nobody foresaw stays `INTERNAL` (1) — and even then the console
 * and `launcher.log` carry it (`launcher.ts`).
 *
 * Order of the rules:
 * - full disk (ENOSPC, EDQUOT) → DISK_FULL;
 * - a transient sharing refusal that outlasted its retry budget
 *   (`lock.ts` `retryTransientSync` marks it `fileBusy`) → DATA_DIR_BUSY;
 * - read-only / no permission (EROFS, EACCES, EPERM) → DATA_DIR_NOT_WRITABLE;
 * - anything else → INTERNAL.
 */
import { EXIT, type ExitCode, type Messages } from "./messages";

export interface StartupFailure {
  code: ExitCode;
  text: string;
  /** One line for `launcher.log`. */
  logLine: string;
}

interface FsLikeError {
  code?: string;
  errno?: number;
  path?: string;
  dest?: string;
  syscall?: string;
  fileBusy?: boolean;
  message?: string;
  stack?: string;
}

/**
 * Linux errno values libuv does not name (finding 98: a user quota on the data directory's file system — EDQUOT,
 * 122 — reached Node as "Unknown system error -122" without a code, and the launcher exited 1 "unexpected").
 */
const LINUX_UNNAMED_ERRNO: Record<number, string> = { [-122]: "EDQUOT" };

function errnoName(e: FsLikeError): string {
  if (typeof e.code === "string" && /^E[A-Z]+$/.test(e.code)) return e.code;
  if (typeof e.errno === "number" && process.platform === "linux" && LINUX_UNNAMED_ERRNO[e.errno]) return LINUX_UNNAMED_ERRNO[e.errno];
  const unknown = /Unknown system error (-?\d+)/.exec(`${e.code ?? ""} ${e.message ?? ""}`);
  if (unknown && process.platform === "linux") return LINUX_UNNAMED_ERRNO[Number(unknown[1])] ?? "";
  return typeof e.code === "string" ? e.code : "";
}

export function classifyStartupError(err: unknown, t: Messages, logFile: string): StartupFailure {
  const e = (typeof err === "object" && err !== null ? err : {}) as FsLikeError;
  const code = errnoName(e);
  const file = e.dest ?? e.path ?? "?";
  const what = `${code}${e.syscall ? ` ${e.syscall}` : ""}`;
  if (code === "ENOSPC" || code === "EDQUOT") {
    return { code: EXIT.DISK_FULL, text: t.diskFull(file, what), logLine: `disk full: ${what} ${file}` };
  }
  if (e.fileBusy) {
    return { code: EXIT.DATA_DIR_BUSY, text: t.dataDirBusy(file, what), logLine: `file stayed locked after retries: ${what} ${file}` };
  }
  if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
    return { code: EXIT.DATA_DIR_NOT_WRITABLE, text: t.dataDirNotWritable(file, what), logLine: `not writable: ${what} ${file}` };
  }
  const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
  return { code: EXIT.INTERNAL, text: t.unexpectedError(detail, logFile), logLine: `unexpected error: ${detail}` };
}
