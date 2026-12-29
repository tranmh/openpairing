/**
 * The binary's background work (docs/plans/offline-single-binary.md,
 * Phase 3b, A.5 and D): the push of checked-out tournaments / events when
 * they changed — on a timer and at once after a round was completed — and
 * the rating-list download job. Offline profile only (started by
 * ./startup.ts; the round-completed call is a no-op elsewhere).
 *
 * Never blocks or slows a request: every attempt runs detached on the timer
 * or a `setImmediate`, the dirty check builds the payload (one read per
 * unit), and a failure is logged loudly (code only, never the token) and
 * shown quietly (the unit's `lastError`, the status dot in the UI). One sync
 * action at a time per unit (`withUnitLock`), shared with the local routes'
 * "Push now" / "Check in".
 */
import {
  backgroundPushDue,
  localSyncStatus,
  parseLocalState,
  BACKGROUND_PUSH_INTERVAL_MS,
} from "./sync";
import type { BinaryContext } from "./binary-sync";

type UnitKey = `tournament:${string}` | `event:${string}`;

interface UnitTimer {
  lastAttemptAt: number | null;
  failures: number;
}

interface BackgroundState {
  timer: ReturnType<typeof setInterval> | null;
  /** The unit's action under way (settled when it ends, never rejects). */
  running: Map<UnitKey, Promise<void>>;
  timers: Map<UnitKey, UnitTimer>;
  tickRunning: boolean;
  ratingJob: RatingJob | null;
}

export interface RatingJob {
  remoteId: string;
  state: "running" | "done" | "failed";
  received: number;
  total: number;
  error: { code: string; params: Record<string, string | number> } | null;
  startedAt: string;
  finishedAt: string | null;
}

const KEY = Symbol.for("openpairing.offline.background-sync");

function state(): BackgroundState {
  const g = globalThis as unknown as Record<symbol, BackgroundState | undefined>;
  if (!g[KEY]) g[KEY] = { timer: null, running: new Map(), timers: new Map(), tickRunning: false, ratingJob: null };
  return g[KEY] as BackgroundState;
}

/** A sync action of this unit is under way (manual or background). */
export class UnitBusyError extends Error {
  constructor() {
    super("UNIT_BUSY");
    this.name = "UnitBusyError";
  }
}

/**
 * Run `fn` as the unit's only sync action. While another runs: `UnitBusyError`
 * at once, or — `waitMs` (the arbiter's own "Upload now" / "Check in", which
 * often lands while the background push of the round just completed is under
 * way) — after waiting for it to end, up to `waitMs`.
 */
export async function withUnitLock<T>(kind: "tournament" | "event", id: string, fn: () => Promise<T>, opts: { waitMs?: number } = {}): Promise<T> {
  const key = `${kind}:${id}` as UnitKey;
  const s = state();
  const deadline = Date.now() + (opts.waitMs ?? 0);
  for (let current = s.running.get(key); current; current = s.running.get(key)) {
    const left = deadline - Date.now();
    if (left <= 0) throw new UnitBusyError();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([current, new Promise<void>((resolve) => (timer = setTimeout(resolve, left)))]);
    clearTimeout(timer);
  }
  let release!: () => void;
  s.running.set(key, new Promise<void>((resolve) => (release = resolve)));
  try {
    return await fn();
  } finally {
    s.running.delete(key);
    release();
  }
}

/** The timer of the background push (idempotent; `unref`: never keeps the process alive). */
export function startBackgroundSync(makeContext: () => Promise<BinaryContext>, intervalMs: number = BACKGROUND_PUSH_INTERVAL_MS / 2): void {
  const s = state();
  if (s.timer) return;
  s.timer = setInterval(() => void backgroundTick(makeContext), intervalMs);
  s.timer.unref?.();
}

export function stopBackgroundSync(): void {
  const s = state();
  if (s.timer) clearInterval(s.timer);
  s.timer = null;
}

/** A round was completed: the unit is pushed at the next chance (the attempt runs detached). */
export function noteRoundCompleted(tournamentId: string, makeContext: () => Promise<BinaryContext>): void {
  const s = state();
  s.timers.set(`tournament:${tournamentId}`, { lastAttemptAt: null, failures: 0 });
  setImmediate(() => void backgroundTick(makeContext, { only: tournamentId }));
}

/**
 * One pass over every checked-out unit: push the dirty ones that are due
 * (`backgroundPushDue`: interval, backoff after failures, never two at once).
 * A tournament of a checked-out event goes with its event.
 */
export async function backgroundTick(makeContext: () => Promise<BinaryContext>, opts: { only?: string; nowMs?: number } = {}): Promise<number> {
  const s = state();
  const owns = !opts.only;
  if (owns) {
    if (s.tickRunning) return 0;
    s.tickRunning = true;
  }
  let pushed = 0;
  try {
    const ctx = await makeContext();
    const { readConnection } = await import("./sync-connection");
    if (!(await readConnection(ctx.client))) return 0;
    const { pushTournament, pushEvent, localTournamentHash, localEventHash } = await import("./binary-sync");
    const nowMs = opts.nowMs ?? Date.now();
    const events = await ctx.client.event.findMany({ where: { remoteId: { not: null } }, select: { id: true, remoteId: true, remoteRevision: true, syncState: true } });
    const units: { kind: "tournament" | "event"; id: string; remoteId: string | null; remoteRevision: number | null; syncState: string | null }[] = [
      ...events.map((e) => ({ kind: "event" as const, ...e })),
    ];
    if (opts.only) {
      const t = await ctx.client.tournament.findUnique({ where: { id: opts.only }, select: { id: true, eventId: true, remoteId: true, remoteRevision: true, syncState: true } });
      const st = parseLocalState(t?.syncState);
      if (t && st.eventId) units.splice(0, units.length, ...units.filter((u) => u.id === st.eventId));
      else if (t) units.splice(0, units.length, { kind: "tournament", ...t });
    } else {
      const tournaments = await ctx.client.tournament.findMany({ where: { remoteId: { not: null } }, select: { id: true, remoteId: true, remoteRevision: true, syncState: true } });
      for (const t of tournaments) if (!parseLocalState(t.syncState).eventId) units.push({ kind: "tournament", ...t });
    }
    for (const u of units) {
      const key = `${u.kind}:${u.id}` as UnitKey;
      const st = parseLocalState(u.syncState);
      const pre = localSyncStatus({ remoteId: u.remoteId, remoteRevision: u.remoteRevision, state: st }, null);
      if (pre !== "checked-out-clean" && pre !== "pushing") continue;
      const hash = pre === "pushing" ? null : u.kind === "tournament" ? await localTournamentHash(ctx.client, u.id) : await localEventHash(ctx.client, u.id);
      const status = localSyncStatus({ remoteId: u.remoteId, remoteRevision: u.remoteRevision, state: st }, hash);
      const timer = s.timers.get(key) ?? { lastAttemptAt: null, failures: 0 };
      if (!backgroundPushDue(status, { now: nowMs, lastAttemptAt: timer.lastAttemptAt, failures: timer.failures, running: s.running.has(key) })) continue;
      timer.lastAttemptAt = nowMs;
      s.timers.set(key, timer);
      try {
        await withUnitLock(u.kind, u.id, () =>
          u.kind === "tournament" ? pushTournament(ctx, u.id, { checkin: false, onlyWhenDirty: true }) : pushEvent(ctx, u.id, { checkin: false, onlyWhenDirty: true }),
        );
        timer.failures = 0;
        pushed++;
      } catch (err) {
        if (err instanceof UnitBusyError) continue;
        timer.failures++;
        const code = (err as { code?: string }).code ?? (err as Error).name;
        console.warn(`[offline-sync] background push of ${u.kind} ${u.id} failed (${code}); attempt ${timer.failures}`);
      }
    }
  } catch (err) {
    console.warn("[offline-sync] background sync pass failed:", (err as Error).message);
  } finally {
    if (owns) s.tickRunning = false;
  }
  return pushed;
}

// ── the rating-list download job ─────────────────────────────────────────

export function ratingJob(): RatingJob | null {
  return state().ratingJob;
}

/** Start a download in the background; false when one runs. */
export function startRatingJob(remoteId: string, total: number, run: (onProgress: (received: number) => void) => Promise<void>): boolean {
  const s = state();
  if (s.ratingJob?.state === "running") return false;
  const job: RatingJob = { remoteId, state: "running", received: 0, total, error: null, startedAt: new Date().toISOString(), finishedAt: null };
  s.ratingJob = job;
  void run((received) => {
    job.received = received;
  })
    .then(() => {
      job.state = "done";
      job.received = job.total;
    })
    .catch((err: unknown) => {
      job.state = "failed";
      const e = err as { code?: string; params?: Record<string, string | number> };
      job.error = { code: e.code ?? "INTERNAL", params: e.params ?? {} };
      console.warn(`[offline-sync] rating list ${remoteId} download failed (${job.error.code})`);
    })
    .finally(() => {
      job.finishedAt = new Date().toISOString();
    });
  return true;
}
