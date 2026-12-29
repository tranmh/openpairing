// In-process PGN poller. Started from src/instrumentation.ts (same lifecycle
// as the other crons). Single-replica only — same documented caveat as
// src/lib/jobs/runner.ts.
//
// Every 5 s the tick scans ACTIVE PGN_URL sources that are due per their
// pollSeconds and runs fetch → ingest. One JobRun row is written per source
// *activation* (not per poll) for the admin job log; per-poll lines append to
// that row's output.

import { db } from "@/lib/db";
import { BroadcastFetchError, fetchPgn } from "./fetch-pgn";
import { ingestPgnText } from "./ingest";
import { reconcileLiveChessConnections, stopAllLiveChessConnections } from "./livechess/supervisor";

const TICK_MS = 5_000;
const MAX_RUN_OUTPUT = 64 * 1024;

let timer: NodeJS.Timeout | null = null;
let ticking = false;

interface ActivationRun {
  jobRunId: string;
  output: string;
}

// JobRun per activation, keyed by source id. In-memory: after a process
// restart a fresh activation row is started and the old one stays RUNNING —
// acceptable for an admin log, noted here.
const activations = new Map<string, ActivationRun>();

export function startBroadcastPoller(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick().catch((err) => console.error("[Broadcast] poll tick failed:", err));
  }, TICK_MS);
  timer.unref?.();
  console.log("[Broadcast] PGN poller started (5s tick)");
}

/** Test/shutdown hook. */
export function stopBroadcastPoller(): void {
  if (timer) clearInterval(timer);
  timer = null;
  ticking = false;
  stopAllLiveChessConnections();
}

/** Exported for tests and for the upload route to trigger an immediate poll. */
export async function tick(): Promise<void> {
  if (ticking) return; // a slow previous tick is still running
  ticking = true;
  try {
    const sources = await db.broadcastSource.findMany({
      where: { status: "ACTIVE", kind: "PGN_URL" },
      select: {
        id: true,
        url: true,
        pollSeconds: true,
        lastPolledAt: true,
        lastModified: true,
        tournamentId: true,
      },
    });

    const activeIds = new Set(sources.map((s) => s.id));
    for (const [sourceId, run] of activations) {
      if (!activeIds.has(sourceId)) await finalizeActivation(sourceId, run);
    }

    const now = Date.now();
    const due = sources.filter(
      (s) => !s.lastPolledAt || now - s.lastPolledAt.getTime() >= s.pollSeconds * 1000,
    );
    for (const source of due) {
      await pollSource(source);
    }

    // Part B: reconcile ACTIVE LIVECHESS WebSocket connections on the same
    // single-replica tick (start/stop, status, lastError, auto-reconnect).
    await reconcileLiveChessConnections().catch((err) =>
      console.error("[Broadcast] LiveChess reconcile failed:", err),
    );
  } finally {
    ticking = false;
  }
}

type PollableSource = {
  id: string;
  url: string | null;
  lastModified: string | null;
  tournamentId: string;
};

async function pollSource(source: PollableSource): Promise<void> {
  const run = await ensureActivation(source);
  const log = (line: string) => appendOutput(run, line);

  try {
    if (!source.url) throw new BroadcastFetchError("INVALID_URL", "source has no URL");
    const result = await fetchPgn(source.url, { ifModifiedSince: source.lastModified });
    if (result.status === "not-modified") {
      await db.broadcastSource.update({
        where: { id: source.id },
        data: { lastPolledAt: new Date(), lastError: null },
      });
      return;
    }
    await ingestPgnText(source.id, result.text, { log });
    if (result.lastModified !== source.lastModified) {
      await db.broadcastSource.update({
        where: { id: source.id },
        data: { lastModified: result.lastModified },
      });
    }
    await flushOutput(run);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`ERROR: ${message}`);
    // Fetch problems are often transient (venue Wi-Fi) — keep polling and
    // surface lastError; only a vanished source row stops the loop.
    const transient = err instanceof BroadcastFetchError && err.code !== "INVALID_URL" && err.code !== "BLOCKED_URL";
    await db.broadcastSource
      .update({
        where: { id: source.id },
        data: {
          lastPolledAt: new Date(),
          lastError: message,
          ...(transient ? {} : { status: "ERROR" }),
        },
      })
      .catch(() => activations.delete(source.id));
    await flushOutput(run);
  }
}

async function ensureActivation(source: PollableSource): Promise<ActivationRun> {
  const existing = activations.get(source.id);
  if (existing) return existing;
  const row = await db.jobRun.create({
    data: {
      kind: "BROADCAST_POLL",
      trigger: "CRON",
      status: "RUNNING",
      metadata: { sourceId: source.id, tournamentId: source.tournamentId },
    },
    select: { id: true },
  });
  const run: ActivationRun = { jobRunId: row.id, output: "" };
  appendOutput(run, `polling activated for source ${source.id}`);
  activations.set(source.id, run);
  return run;
}

function appendOutput(run: ActivationRun, line: string): void {
  run.output += `[${new Date().toISOString()}] ${line}\n`;
  if (run.output.length > MAX_RUN_OUTPUT) {
    run.output = run.output.slice(run.output.length - MAX_RUN_OUTPUT);
  }
}

async function flushOutput(run: ActivationRun): Promise<void> {
  await db.jobRun
    .update({ where: { id: run.jobRunId }, data: { output: run.output } })
    .catch(() => {});
}

async function finalizeActivation(sourceId: string, run: ActivationRun): Promise<void> {
  activations.delete(sourceId);
  appendOutput(run, "polling deactivated (source paused, errored, or removed)");
  await db.jobRun
    .update({
      where: { id: run.jobRunId },
      data: { status: "SUCCESS", finishedAt: new Date(), output: run.output },
    })
    .catch(() => {});
}
