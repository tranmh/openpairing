import { EventEmitter } from "node:events";
import { db } from "@/lib/db";

export type JobKind =
  | "DWZ_SYNC"
  | "FIDE_SYNC"
  | "DB_BACKUP"
  | "BACKUP_PURGE"
  | "CLUB_REFRESH"
  | "RANKING_REFRESH"
  | "PERCENTILE_BACKFILL"
  | "MILESTONE_BACKFILL"
  | "INGEST_SYNC"
  | "INGEST_BACKFILL"
  | "PUSH_PRUNE";
export type JobTrigger = "MANUAL" | "CRON";

const FLUSH_DEBOUNCE_MS = 250;

// Live emitters keyed by JobRun.id. Single-replica only — see
// docs/plans/super-admin-panel.md "Risks / open questions" for the
// multi-replica caveat.
const emitters = new Map<string, EventEmitter>();
const buffers = new Map<string, string>();

export function getEmitter(jobRunId: string): EventEmitter | undefined {
  return emitters.get(jobRunId);
}

export function getBufferedOutput(jobRunId: string): string {
  return buffers.get(jobRunId) ?? "";
}

interface RunJobOpts {
  kind: JobKind;
  trigger: JobTrigger;
  triggeredById?: string;
  work: (log: (line: string) => void) => Promise<{ metadata?: unknown } | void>;
}

async function createRunRow(opts: Omit<RunJobOpts, "work">): Promise<{ id: string }> {
  const run = await db.jobRun.create({
    data: {
      kind: opts.kind,
      trigger: opts.trigger,
      status: "RUNNING",
      triggeredById: opts.triggeredById ?? null,
    },
    select: { id: true },
  });
  emitters.set(run.id, new EventEmitter());
  buffers.set(run.id, "");
  return run;
}

async function executeJobRun(
  id: string,
  work: RunJobOpts["work"],
): Promise<void> {
  const emitter = emitters.get(id) ?? new EventEmitter();
  if (!emitters.has(id)) emitters.set(id, emitter);
  if (!buffers.has(id)) buffers.set(id, "");

  let pendingFlush: ReturnType<typeof setTimeout> | null = null;

  const flush = async () => {
    pendingFlush = null;
    const output = buffers.get(id) ?? "";
    await db.jobRun.update({ where: { id }, data: { output } }).catch(() => {
      // A flush failure is non-fatal; the terminal update re-writes the buffer.
    });
  };

  const scheduleFlush = () => {
    if (pendingFlush) return;
    pendingFlush = setTimeout(() => void flush(), FLUSH_DEBOUNCE_MS);
  };

  const log = (line: string) => {
    const ts = new Date().toISOString();
    const formatted = `[${ts}] ${line}`;
    buffers.set(id, (buffers.get(id) ?? "") + formatted + "\n");
    // Emit the formatted (timestamped) line so SSE clients see the same shape
    // that lands in JobRun.output. Without this the live tail renders raw
    // lines and the persisted blob renders timestamped lines, producing a
    // visual snap when status flips to terminal and the panel reloads.
    emitter.emit("line", formatted);
    scheduleFlush();
  };

  try {
    const result = (await work(log)) ?? {};
    if (pendingFlush) {
      clearTimeout(pendingFlush);
      pendingFlush = null;
    }
    await db.jobRun.update({
      where: { id },
      data: {
        status: "SUCCESS",
        finishedAt: new Date(),
        output: buffers.get(id) ?? "",
        metadata: (result.metadata ?? null) as never,
      },
    });
    emitter.emit("end", { status: "SUCCESS", metadata: result.metadata });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack ?? "" : "";
    log(`ERROR: ${message}`);
    if (stack) log(stack);
    if (pendingFlush) {
      clearTimeout(pendingFlush);
      pendingFlush = null;
    }
    await db.jobRun.update({
      where: { id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        output: buffers.get(id) ?? "",
        error: message,
      },
    });
    emitter.emit("end", { status: "FAILED", error: message });
    throw err;
  } finally {
    emitters.delete(id);
    buffers.delete(id);
  }
}

/**
 * Persist + orchestrate one job run. Creates a `JobRun` row, hands `work` a
 * `log()` callback that streams output both to the in-memory emitter (for
 * SSE) and to the persisted `output` column (debounced). Always finalizes
 * the row to SUCCESS or FAILED, even on throw.
 */
export async function runJob(opts: RunJobOpts): Promise<{ id: string }> {
  const run = await createRunRow(opts);
  await executeJobRun(run.id, opts.work);
  return run;
}

/**
 * Like runJob but resolves as soon as the row is created — `work` runs in the
 * background. Used by manual-trigger API routes that need to return a
 * JobRun.id immediately so the UI can subscribe to the SSE stream while
 * the job is still running.
 */
export async function startJobInBackground(
  opts: RunJobOpts,
): Promise<{ id: string }> {
  const run = await createRunRow(opts);
  void executeJobRun(run.id, opts.work).catch(() => {
    // The orchestrator persists FAILED + error to the row already.
  });
  return run;
}
