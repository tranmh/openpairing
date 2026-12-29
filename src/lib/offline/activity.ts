/**
 * The per-account activity log of the offline app's contacts with this
 * server (docs/plans/offline-arbiter-activity.md): who connected, checked
 * out, pushed, checked in, released, re-downloaded a payload, uploaded, or
 * fetched a rating list — and when, from which installation, with which
 * outcome (refusals and errors included).
 *
 * One wrapper around the route, no per-return edits:
 *
 *   export const POST = tracked("checkout", route(…, async (request, { id }) => {
 *     const { session } = authed(await requireTournamentAccess(id, …));
 *     noteSyncActor(request, { userId: session.user.id, targetType: "tournament", targetId: id });
 *     …
 *   }));
 *
 * `tracked` sees the final answer of every path (success, refusal, `exit()`,
 * Zod 400, mapped 5xx). No actor noted (a 401 / 404 before the guard) →
 * nothing is stored. The status polls are a per-account daily counter
 * (`OfflineUserStatDaily`), not a row each; a successful `connect` /
 * `ratingListList` is stored at most once an hour per account and
 * installation (`COLLAPSED_KINDS`). On a 2xx with valid
 * `x-openpairing-*` headers it also counts the operation anonymously
 * (`recordSync`: `OfflineInstallation` + `OfflineStatDaily`), as the sync
 * routes did before this log existed.
 *
 * What is stored: account, time, kind, outcome, HTTP status, refusal code,
 * source (app / web), installation number, app version, operating system,
 * device label, target (type, id, name snapshot). No IP address, no user
 * agent. Deleted with the account; pruned after 24 months
 * (`jobs/offline-stats-prune.ts`).
 *
 * Never throws, never changes the answer. Gated by `offline.statsEnabled`;
 * nothing happens in the offline profile.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { isOfflineProfile } from "./profile";
import { STAT_KINDS, offlineStatsEnabled, recordSync, syncCallerOf, utcDay, type SyncStatKind } from "./stats";

/** The kinds stored as a row each. */
export const ACTIVITY_KINDS = [
  "connect",
  "checkout",
  "push",
  "checkin",
  "release",
  "payload",
  "upload",
  "ratingListList",
  "ratingListDownload",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
/** What `tracked` takes: a row kind, or the status poll (a daily counter). */
export type TrackedKind = ActivityKind | "status";

export const ACTIVITY_OUTCOMES = ["ok", "refused", "error"] as const;
export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number];
export const ACTIVITY_TARGET_TYPES = ["tournament", "event", "ratingList"] as const;
export type ActivityTargetType = (typeof ACTIVITY_TARGET_TYPES)[number];

/** Rows and counters older than this are pruned by the nightly job. */
export const ACTIVITY_RETENTION_MONTHS = 24;

/**
 * Kinds the binary asks for far more often than the arbiter acts: `connect`
 * (`GET /api/offline/server`: the connect, the connection check, every page
 * and search of the "take offline" list, the fallbacks of a refused checkout
 * or upload) and `ratingListList` (the rating-list card's load and its 1.5 s
 * poll while a download runs). Their successes are stored at most once per
 * account, installation (or the web) and kind in this window; a refusal or
 * an error is always stored. In memory: the platform runs one replica.
 */
export const COLLAPSED_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>(["connect", "ratingListList"]);
export const COLLAPSE_WINDOW_MS = 60 * 60_000;
const collapsed = new Map<string, number>();
/** Entries beyond which the expired ones are swept (bounds the map). */
const COLLAPSE_SWEEP_AT = 10_000;

/** Should this success be stored now (and remember it)? */
function takeCollapseSlot(key: string, nowMs: number): boolean {
  const last = collapsed.get(key);
  if (last !== undefined && nowMs - last < COLLAPSE_WINDOW_MS) return false;
  if (collapsed.size >= COLLAPSE_SWEEP_AT) {
    for (const [k, at] of collapsed) if (nowMs - at >= COLLAPSE_WINDOW_MS) collapsed.delete(k);
  }
  collapsed.set(key, nowMs);
  return true;
}

/** Is this success one of a collapsed kind already stored within the window? */
function isCollapsed(kind: ActivityKind, status: number, key: string, now: Date): boolean {
  if (outcomeOf(status) !== "ok" || !COLLAPSED_KINDS.has(kind)) return false;
  return !takeCollapseSlot(key, now.getTime());
}

/** Test seam: forget the collapse window. */
export function resetActivityCollapse(): void {
  collapsed.clear();
}

/** Bounds of the stored strings. */
export const ACTIVITY_LIMITS = { code: 64, device: 100, targetId: 64, targetName: 200 } as const;

export interface SyncActor {
  userId: string;
  targetType?: ActivityTargetType;
  targetId?: string;
  /** The target's name when the route already read it (else one read in the recorder). */
  targetName?: string | null;
  device?: string | null;
  /** Record nothing for this request (a resumed download). */
  skip?: boolean;
}

const actors = new WeakMap<Request, SyncActor>();

/**
 * Note who is calling (the route, right after its guard). A second call
 * merges into the first (the device is known only after the body was read).
 */
export function noteSyncActor(request: Request, actor: Partial<SyncActor>): void {
  const prev = actors.get(request);
  const next = { ...prev, ...actor };
  if (!next.userId) return;
  actors.set(request, next as SyncActor);
}

/** The outcome of an HTTP status: 4xx refused, 5xx error, else ok. */
export function outcomeOf(status: number): ActivityOutcome {
  if (status >= 500) return "error";
  if (status >= 400) return "refused";
  return "ok";
}

function bound(value: string | null | undefined, max: number): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return v ? v.slice(0, max) : null;
}

/** The refusal `code` of a JSON answer ≥ 400 (read from a clone; a success's body is never touched). */
export async function refusalCodeOf(res: Response): Promise<string | null> {
  if (res.status < 400) return null;
  if (!(res.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) return null;
  try {
    const body = (await res.clone().json()) as { code?: unknown } | null;
    return typeof body?.code === "string" ? bound(body.code, ACTIVITY_LIMITS.code) : null;
  } catch {
    return null;
  }
}

type Client = Pick<PrismaClient, "$executeRaw" | "offlineActivity" | "tournament" | "event" | "ratingList">;

export interface ActivityRow {
  at: Date;
  userId: string;
  kind: ActivityKind;
  outcome: ActivityOutcome;
  status: number;
  code: string | null;
  source: "app" | "web";
  installationId: string | null;
  appVersion: string | null;
  os: string | null;
  device: string | null;
  targetType: ActivityTargetType | null;
  targetId: string | null;
  targetName: string | null;
}

export async function writeActivity(client: Pick<PrismaClient, "offlineActivity">, row: ActivityRow): Promise<void> {
  await client.offlineActivity.create({ data: row });
}

/** +1 on one account's daily count; atomic (one statement), like `incrementDaily`. */
export async function incrementUserDaily(client: Pick<PrismaClient, "$executeRaw">, row: { userId: string; now: Date; kind: "status" }): Promise<void> {
  const day = utcDay(row.now);
  await client.$executeRaw`
    INSERT INTO "OfflineUserStatDaily" ("userId", "day", "kind", "count")
    VALUES (${row.userId}, ${day}::date, ${row.kind}, 1)
    ON CONFLICT ("userId", "day", "kind") DO UPDATE SET "count" = "OfflineUserStatDaily"."count" + 1`;
}

/** The target's name now (a snapshot): tournament / event name, a rating list's type and period. */
async function targetNameOf(client: Client, type: ActivityTargetType, id: string): Promise<string | null> {
  if (type === "tournament") return (await client.tournament.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  if (type === "event") return (await client.event.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  const list = await client.ratingList.findUnique({ where: { id }, select: { type: true, validityPeriod: true } });
  return list ? [list.type, list.validityPeriod].filter(Boolean).join(" ") : null;
}

function isSyncStatKind(kind: TrackedKind): kind is SyncStatKind {
  // `TrackedKind` holds neither "hello" nor "download": a stat kind here is a sync kind.
  return (STAT_KINDS as readonly string[]).includes(kind);
}

const warn = (what: string, err: unknown) => console.warn(`[offline-activity] ${what} not recorded:`, (err as Error)?.message ?? err);

/**
 * Record `res` as `kind` for the actor noted on `request`. Never throws.
 * Exported for tests; routes use `tracked`.
 */
export async function recordActivity(request: Request, kind: TrackedKind, res: Response, now: Date = new Date()): Promise<void> {
  try {
    if (isOfflineProfile()) return;
    const actor = actors.get(request);
    if (!actor || actor.skip) return;
    if (!(await offlineStatsEnabled())) return;
    const caller = syncCallerOf(request.headers);
    const success = res.status >= 200 && res.status < 300;
    const { db } = await import("@/lib/db");
    const client = db as unknown as Client;
    const jobs: Promise<void>[] = [];

    // The anonymous totals, as before this log (the status poll without an account).
    if (success && caller && isSyncStatKind(kind)) {
      jobs.push(recordSync(db, caller, kind, kind === "status" ? null : actor.userId, now).catch((err) => warn(`${kind} total`, err)));
    }

    if (kind === "status") {
      if (success && caller) jobs.push(incrementUserDaily(db, { userId: actor.userId, now, kind }).catch((err) => warn("status poll", err)));
    } else if (!isCollapsed(kind, res.status, `${actor.userId}|${caller?.installationId ?? "web"}|${kind}`, now)) {
      jobs.push(
        (async () => {
          const targetType = actor.targetType ?? null;
          const targetId = bound(actor.targetId, ACTIVITY_LIMITS.targetId);
          let targetName = actor.targetName ?? null;
          if (targetName === null && targetType && targetId) {
            targetName = await targetNameOf(client, targetType, targetId).catch(() => null);
          }
          await writeActivity(client, {
            at: now,
            userId: actor.userId,
            kind,
            outcome: outcomeOf(res.status),
            status: res.status,
            code: await refusalCodeOf(res),
            source: caller ? "app" : "web",
            installationId: caller?.installationId ?? null,
            appVersion: caller?.appVersion ?? null,
            os: caller?.os ?? null,
            device: bound(actor.device, ACTIVITY_LIMITS.device),
            targetType,
            targetId,
            targetName: bound(targetName, ACTIVITY_LIMITS.targetName),
          });
        })().catch((err) => warn(kind, err)),
      );
    }
    await Promise.all(jobs);
  } catch (err) {
    warn(kind, err);
  }
}

/**
 * Wrap a route handler (the outside of `route(…)`): after the answer exists,
 * record it for the actor the handler noted. Same signature in and out; the
 * answer is returned unchanged (a streamed body is not read).
 */
export function tracked<R extends Request, C>(
  kind: TrackedKind,
  handler: (request: R, ctx?: C) => Promise<Response>,
): (request: R, ctx?: C) => Promise<Response> {
  return async (request, ctx) => {
    const res = await handler(request, ctx);
    await recordActivity(request, kind, res);
    actors.delete(request);
    return res;
  };
}
