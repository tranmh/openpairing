/**
 * Demo data in the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2c): load the one seed into the local database and remove exactly
 * what it created. Behind `/api/offline/demo-data`, offline profile only.
 *
 * Both run in the server process as a background job — the request answers
 * at once and the page polls `demoDataStatus()`. The seed writes row by row
 * (no long transaction): PGlite's one session serves the app's own requests
 * between the seed's statements, so the app stays usable and the progress
 * can be read while it runs. The job lives in this process
 * (`globalThis`, one per process); the record (`store.ts`) outlives it, so a
 * run killed with the process shows up as `incomplete` after a restart and
 * can be removed.
 */
import { db } from "@/lib/db";
import { newRowId } from "@/lib/row-id";
import type { SeedRootModel } from "../../../../prisma/seed/context";
import { changedTournamentIds, recordedRowCount, withRoot, type DemoDataRecord } from "./record";
import { claimDemoDataLoad, readDemoDataRecord, writeDemoDataRecord } from "./store";
import { tournamentDigests } from "./digest";
import { removeRecordedDemoData } from "./remove";
import type { ChangedDemoTournament, DemoDataProgress, DemoDataStatus } from "./status";

export type { DemoDataProgress, DemoDataStatus, DemoDataStatusState } from "./status";

interface Job {
  kind: "load" | "remove";
  progress: DemoDataProgress;
  error?: string;
}

interface JobSlot {
  job: Job | null;
  /** The last finished removal's kept users (shown once). */
  keptUserCount?: number;
  lastError?: string;
}

const SLOT_KEY = Symbol.for("openpairing.offline.demoDataJob");

function slot(): JobSlot {
  const holder = globalThis as unknown as Record<symbol, JobSlot | undefined>;
  return (holder[SLOT_KEY] ??= { job: null });
}

/** The state the page shows: the record, read fresh, and this process's job. */
export async function demoDataStatus(): Promise<DemoDataStatus> {
  const { job, keptUserCount, lastError } = slot();
  const record = await readDemoDataRecord();
  const tournamentCount = record?.rows.tournament.length ?? 0;
  if (job) {
    return {
      state: job.kind === "load" ? "loading" : "removing",
      progress: { ...job.progress },
      tournamentCount,
    };
  }
  if (!record) return { state: "none", tournamentCount: 0, ...(keptUserCount ? { keptUserCount } : {}) };
  if (record.state === "loaded") return { state: "loaded", tournamentCount };
  if (record.state === "failed") return { state: "failed", tournamentCount, error: record.error ?? lastError };
  // `loading` / `removing` with no job here: the process that ran it is gone.
  return { state: "incomplete", tournamentCount, ...(lastError ? { error: lastError } : {}) };
}

export type StartOutcome = { started: true } | { started: false; reason: "exists" | "busy" };

/**
 * Starts loading the demo data for `ownerId` (the signed-in local owner),
 * unless a job runs or a record exists (loaded, failed or incomplete: remove
 * it first). Returns at once; `whenDone` (tests) is the finished job.
 */
export async function startDemoDataLoad(
  ownerId: string,
  whenDone?: (promise: Promise<void>) => void,
): Promise<StartOutcome> {
  const s = slot();
  if (s.job) return { started: false, reason: "busy" };
  // Synchronously taken before the first await: a second request in this
  // process sees it at once; the INSERT below decides between processes.
  const job: Job = { kind: "load", progress: { done: 0, total: 1, phase: "accounts" } };
  s.job = job;
  let record: DemoDataRecord | null;
  try {
    record = await claimDemoDataLoad(new Date());
  } catch (error) {
    s.job = null;
    throw error;
  }
  if (!record) {
    s.job = null;
    return { started: false, reason: "exists" };
  }
  s.keptUserCount = undefined;
  s.lastError = undefined;
  const run = runLoad(ownerId, record, job).finally(() => {
    s.job = null;
  });
  whenDone?.(run);
  return { started: true };
}

async function runLoad(ownerId: string, initial: DemoDataRecord, job: Job): Promise<void> {
  let record = initial;
  const started = Date.now();
  try {
    const { seedDatabase, SEED_TOURNAMENT_COUNT } = await import("@/lib/offline/demo-data/seed-module");
    job.progress = { done: 0, total: SEED_TOURNAMENT_COUNT + 1, phase: "accounts" };
    const result = await seedDatabase(
      // The offline client: the seed runs on the server's own PGlite session.
      db,
      {
        accounts: "none",
        ownerId,
        cleanup: false,
        newRootId: async (model: SeedRootModel) => {
          const id = newRowId();
          record = withRoot(record, model, id);
          await writeDemoDataRecord(record);
          return id;
        },
        log: () => {},
        onProgress: (p) => {
          job.progress = { done: p.tournamentsCreated, total: p.tournamentsTotal + 1, phase: p.phase };
        },
      },
    );
    job.progress = { ...job.progress, phase: "finishing" };
    const digests = await tournamentDigests(result.tournamentIds);
    record = {
      ...record,
      state: "loaded",
      finishedAt: new Date().toISOString(),
      digests: Object.fromEntries(digests),
    };
    await writeDemoDataRecord(record);
    console.log(
      `[offline] demo data loaded: ${result.tournamentIds.length} tournaments, ${recordedRowCount(record)} recorded rows, ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[offline] loading the demo data failed:", error);
    slot().lastError = message;
    await writeDemoDataRecord({ ...record, state: "failed", error: message.slice(0, 2000) }).catch(() => {});
  }
}

export type RemovalStart =
  | { started: true }
  | { started: false; reason: "none" | "busy" }
  | { started: false; reason: "changed"; tournaments: ChangedDemoTournament[] };

/**
 * Starts removing the recorded demo data. A recorded tournament the user
 * changed since the load is removed too — but only with `confirmChanged`;
 * without it the answer names those tournaments.
 */
export async function startDemoDataRemoval(
  { confirmChanged }: { confirmChanged: boolean },
  whenDone?: (promise: Promise<void>) => void,
): Promise<RemovalStart> {
  const s = slot();
  if (s.job) return { started: false, reason: "busy" };
  const job: Job = { kind: "remove", progress: { done: 0, total: 1 } };
  s.job = job;
  try {
    const record = await readDemoDataRecord();
    if (!record) {
      s.job = null;
      return { started: false, reason: "none" };
    }
    if (!confirmChanged && record.state === "loaded") {
      const changed = changedTournamentIds(record, await tournamentDigests(record.rows.tournament));
      if (changed.length > 0) {
        const named = await db.tournament.findMany({
          where: { id: { in: changed } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        });
        s.job = null;
        return { started: false, reason: "changed", tournaments: named };
      }
    }
    await writeDemoDataRecord({ ...record, state: "removing" });
    s.keptUserCount = undefined;
    s.lastError = undefined;
    const run = removeRecordedDemoData(record, (p) => {
      job.progress = p;
    })
      .then((result) => {
        s.keptUserCount = result.keptUserIds.length || undefined;
        console.log(`[offline] demo data removed: ${result.tournamentsRemoved} tournaments`);
      })
      .catch((error) => {
        console.error("[offline] removing the demo data failed:", error);
        s.lastError = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        s.job = null;
      });
    whenDone?.(run);
    return { started: true };
  } catch (error) {
    s.job = null;
    throw error;
  }
}
