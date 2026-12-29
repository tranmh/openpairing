import { spawn } from "node:child_process";
import { statSync, mkdirSync, createWriteStream } from "node:fs";
import { createGzip } from "node:zlib";

const BACKUP_DIR = process.env.BACKUP_DIR || "/backups";

export interface DbBackupResult {
  filename: string;
  sizeBytes: number;
  path: string;
}

function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`
  );
}

/**
 * Run a full PostgreSQL dump of the configured DATABASE_URL, gzipped, into
 * BACKUP_DIR. Streams stdout and stderr line-by-line into `log` so the
 * JobRun history view shows progress as it happens.
 *
 * Implementation: spawn `bash -c "pg_dump $URL | gzip > $OUTPUT"`. The
 * shell handles the pipe; pg_dump reads connection info from the URL.
 * Container needs `postgresql-client` (Dockerfile change).
 */
export async function runDbBackup(
  log: (line: string) => void,
): Promise<DbBackupResult> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set; cannot run pg_dump.");
  }

  // Idempotent — no-op when the dir already exists (prod's mounted volume).
  // Without this, dev runs against a missing /backups fail with an opaque
  // bash redirect error.
  mkdirSync(BACKUP_DIR, { recursive: true });

  const filename = `openpairing2_${timestamp()}.sql.gz`;
  const path = `${BACKUP_DIR}/${filename}`;

  log(`[DB Backup] Writing ${path}`);
  // No shell. The previous implementation used `bash -c` with the path
  // interpolated into a string command — a misconfigured BACKUP_DIR
  // containing `$(...)` would have executed arbitrary commands as the
  // app user. We now spawn pg_dump directly and pipe its stdout through
  // a Node gzip stream into a file. No interpolation, no shell metachars.
  const proc = spawn(
    "pg_dump",
    ["--dbname", databaseUrl, "--no-owner", "--no-privileges"],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  const gzip = createGzip();
  const out = createWriteStream(path);
  proc.stdout.pipe(gzip).pipe(out);

  let stderrBuffer = "";
  const flushBuffer = (buf: string, prefix: string): string => {
    const lines = buf.split("\n");
    const tail = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length > 0) log(`${prefix}${line}`);
    }
    return tail;
  };
  proc.stderr.on("data", (chunk: Buffer) => {
    stderrBuffer += chunk.toString();
    stderrBuffer = flushBuffer(stderrBuffer, "");
  });

  await new Promise<void>((resolve, reject) => {
    let pgExitCode: number | null = null;
    let outClosed = false;
    const tryFinish = () => {
      if (pgExitCode === null || !outClosed) return;
      if (stderrBuffer.length > 0) log(stderrBuffer);
      if (pgExitCode === 0) resolve();
      else reject(new Error(`pg_dump exit code ${pgExitCode}`));
    };
    proc.on("close", (code) => {
      pgExitCode = code ?? -1;
      tryFinish();
    });
    proc.on("error", (err) => reject(err));
    out.on("close", () => {
      outClosed = true;
      tryFinish();
    });
    out.on("error", (err) => reject(err));
    gzip.on("error", (err) => reject(err));
  });

  const stat = statSync(path);
  log(`[DB Backup] Complete: ${filename} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
  return { filename, sizeBytes: stat.size, path };
}
