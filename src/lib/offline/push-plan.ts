/**
 * The decisions of the offline sync's server routes, as pure functions
 * (docs/plans/offline-single-binary.md, Phase 3a): the stored sync state of a
 * tournament (`Tournament.syncState`), the push / check-in decision
 * (`planPush`: replay, refuse or apply), the version check, the FIDE-mode
 * rule of a push, and the bound on the safety backups a checkout piles up.
 *
 * Pure: no database access, no translation. The refusal codes are the
 * `code` of the routes' 409 / 403 answers; their texts live in the
 * `offlineSync` namespace (`errors.<CODE>`).
 */
import type { LineupNotice } from "@/lib/league/lineup-recheck";

/**
 * The push answer as stored in `Tournament.syncState` for a retry: ids only.
 * The tournament row is read whole by routes any arbiter with read access
 * may call (GET /api/tournaments/[id]), so the registrations' personal data
 * is never copied into it; a replay reads the rows again by id
 * (`replayPushAnswer`, ./push-apply.ts).
 */
export interface StoredPushAnswer {
  syncRevision: number;
  registrationIds: string[];
  teamRegistrationIds: string[];
  checkedIn: boolean;
}

/** The registrations the push answer hands down (rows of the payload's shape, ids included). */
export interface PushAnswer {
  syncRevision: number;
  /** Registrations made online since the checkout / the last push, not yet sent. */
  registrations: Record<string, unknown>[];
  teamRegistrations: Record<string, unknown>[];
  /** The push released the checkout (check-in). */
  checkedIn: boolean;
  /**
   * Team leagues, Phase 4: the cross-team lineup rules the binary could not
   * check (lock-in, forfeit cap, same day across the season), violated by a
   * pushed lineup and not accepted — explained notices; the push applied.
   */
  lineupNotices?: LineupNotice[];
}

/** How the last checkout ended without a check-in (the break-glass release). */
export interface SyncRelease {
  byId: string;
  at: string;
  reason: string;
}

/** `Tournament.syncState`. */
export interface SyncState {
  /** The last applied push (or check-in): its id, its user and its answer — a retry gets the same answer. */
  lastPush: { pushId: string; userId: string; answer: StoredPushAnswer } | null;
  /** The registrations the laptop has (sent down at the checkout or in a push answer, or pushed up). */
  registrationIds: string[];
  teamRegistrationIds: string[];
  /** The last break-glass release (a push of the old laptop is told so). */
  release: SyncRelease | null;
  /**
   * Phase 3b: the tournament is checked out as part of this event (the event
   * is the sync unit: its own push / check-in / release, never the
   * tournament's). Null otherwise.
   */
  eventId?: string | null;
}

export const EMPTY_SYNC_STATE: SyncState = Object.freeze({
  lastPush: null,
  registrationIds: [],
  teamRegistrationIds: [],
  release: null,
}) as SyncState;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

function storedAnswer(a: Record<string, unknown>): StoredPushAnswer {
  return {
    syncRevision: typeof a.syncRevision === "number" ? a.syncRevision : 0,
    registrationIds: strings(a.registrationIds),
    teamRegistrationIds: strings(a.teamRegistrationIds),
    checkedIn: a.checkedIn === true,
  };
}

/** What `syncState` keeps of an answer: its ids. */
export function storePushAnswer(answer: PushAnswer): StoredPushAnswer {
  const ids = (rows: Record<string, unknown>[]) => rows.map((r) => r.id).filter((id): id is string => typeof id === "string");
  return {
    syncRevision: answer.syncRevision,
    registrationIds: ids(answer.registrations),
    teamRegistrationIds: ids(answer.teamRegistrations),
    checkedIn: answer.checkedIn,
  };
}

/** The stored JSON text (or a parsed value) as a `SyncState`; anything unreadable reads as empty. */
export function parseSyncState(stored: unknown): SyncState {
  let raw = stored;
  if (typeof stored === "string") {
    try {
      raw = JSON.parse(stored);
    } catch {
      raw = null;
    }
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_SYNC_STATE };
  const r = raw as Record<string, unknown>;
  const lp = r.lastPush as Record<string, unknown> | null | undefined;
  const lastPush =
    lp && typeof lp === "object" && typeof lp.pushId === "string" && typeof lp.userId === "string" && lp.answer && typeof lp.answer === "object"
      ? { pushId: lp.pushId, userId: lp.userId, answer: storedAnswer(lp.answer as Record<string, unknown>) }
      : null;
  const rel = r.release as Record<string, unknown> | null | undefined;
  const release =
    rel && typeof rel === "object" && typeof rel.byId === "string" && typeof rel.at === "string"
      ? { byId: rel.byId, at: rel.at, reason: typeof rel.reason === "string" ? rel.reason : "" }
      : null;
  return {
    lastPush,
    registrationIds: strings(r.registrationIds),
    teamRegistrationIds: strings(r.teamRegistrationIds),
    release,
    ...(typeof r.eventId === "string" ? { eventId: r.eventId } : {}),
  };
}

/** `Tournament.syncState` as stored (JSON text). */
export function serializeSyncState(state: SyncState): string {
  return JSON.stringify(state);
}

export interface ClientVersion {
  backupVersion: string;
  migrationHead: string;
}

export const SYNC_REFUSAL_CODES = [
  "OFFLINE_APP_OUTDATED",
  "SERVER_OUTDATED",
  "NOT_CHECKED_OUT",
  "CHECKOUT_RELEASED",
  "CHECKOUT_HELD_BY_OTHER",
  "SYNC_REVISION_MISMATCH",
  "ALREADY_CHECKED_OUT",
  "CHECKOUT_ONLINE_GAMES_RUNNING",
  "SYNC_PAYLOAD_OTHER_TOURNAMENT",
  "SYNC_TEST_COPY_MISMATCH",
  "SYNC_FIDE_MODE",
  "SYNC_ID_COLLISION",
  "SYNC_PAYLOAD_TOO_LARGE",
  "SYNC_NOT_ALLOWED",
  // Phase 3b
  "CHECKED_OUT_WITH_EVENT",
  "EVENT_TOURNAMENT_CHECKED_OUT",
  "SYNC_EVENT_TOURNAMENT_MISSING",
  "SYNC_PAYLOAD_OTHER_EVENT",
  // Phase 3b review (finding 70)
  "SYNC_ID_NOT_RECORD_ID",
  // The rating-list routes need an arbiter account (docs/plans/offline-arbiter-activity.md)
  "ARBITER_ACCOUNT_REQUIRED",
] as const;

export type SyncRefusalCode = (typeof SYNC_REFUSAL_CODES)[number];

export interface SyncRefusal {
  code: SyncRefusalCode;
  status: 400 | 403 | 409 | 413;
  params?: Record<string, string | number>;
  /** Extra top-level fields of the answer (`syncRevision`, …). */
  extra?: Record<string, unknown>;
}

/**
 * The refusal of a payload whose ids the server may not create
 * (`clientIdProblem`, ./sync-payload.ts): an id that is not record-id shaped
 * (400) or a new tournament id equal to a stored public slug (409).
 */
export function clientIdRefusal(problem: { code: "SYNC_ID_NOT_RECORD_ID" | "SYNC_ID_COLLISION"; model: string; id: string }): SyncRefusal {
  return problem.code === "SYNC_ID_NOT_RECORD_ID"
    ? { code: "SYNC_ID_NOT_RECORD_ID", status: 400, params: { model: problem.model } }
    : { code: "SYNC_ID_COLLISION", status: 409, params: { model: problem.model } };
}

/** A dotted version ("1.1") as comparable numbers. */
function versionParts(v: string): number[] {
  return v.split(".").map((p) => Number.parseInt(p, 10) || 0);
}

function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The binary and the server are one code base: they sync only at the same
 * backup format AND the same migration head (a binary on an older schema
 * would push defaults over columns it does not know; a newer one — between a
 * download and a server rollback — writes what the server cannot read).
 * Migration names start with their UTC timestamp, so the names compare.
 */
export function versionRefusal(client: ClientVersion, server: ClientVersion): SyncRefusal | null {
  const backup = compareVersions(client.backupVersion, server.backupVersion);
  const head = client.migrationHead === server.migrationHead ? 0 : client.migrationHead < server.migrationHead ? -1 : 1;
  const order = backup !== 0 ? backup : head;
  if (order === 0) return null;
  const params = {
    clientVersion: `${client.backupVersion} / ${client.migrationHead}`,
    serverVersion: `${server.backupVersion} / ${server.migrationHead}`,
  };
  return order < 0
    ? { code: "OFFLINE_APP_OUTDATED", status: 409, params }
    : { code: "SERVER_OUTDATED", status: 409, params };
}

/** The tournament's sync columns, as the plan reads them. */
export interface SyncRow {
  checkedOutAt: Date | null;
  checkedOutById: string | null;
  checkedOutDevice: string | null;
  syncRevision: number;
  syncState: SyncState;
}

export interface PushRequest {
  userId: string;
  pushId: string;
  baseRevision: number;
  client: ClientVersion;
}

export type PushDecision =
  | { kind: "replay"; answer: StoredPushAnswer }
  | { kind: "refuse"; refusal: SyncRefusal }
  | { kind: "apply" };

/**
 * A push or check-in, decided on the tournament's sync columns:
 *
 * 1. The same `pushId` as the last applied push of this user → its stored
 *    answer again, nothing written (the network dropped after the commit).
 * 2. Another version than the server's → OFFLINE_APP_OUTDATED / SERVER_OUTDATED.
 * 3. Not checked out → CHECKOUT_RELEASED (the break-glass released it: the
 *    binary offers "upload as a new tournament") or NOT_CHECKED_OUT.
 * 4. Checked out by someone else → CHECKOUT_HELD_BY_OTHER (an admin does not
 *    push for the holder).
 * 5. `baseRevision` ≠ `syncRevision` → SYNC_REVISION_MISMATCH with the
 *    server's revision.
 * 6. Otherwise apply.
 */
export function planPush(row: SyncRow, req: PushRequest, server: ClientVersion): PushDecision {
  const last = row.syncState.lastPush;
  if (last && last.pushId === req.pushId && last.userId === req.userId) return { kind: "replay", answer: last.answer };
  const version = versionRefusal(req.client, server);
  if (version) return { kind: "refuse", refusal: version };
  if (row.syncState.eventId && row.checkedOutAt !== null) {
    return { kind: "refuse", refusal: { code: "CHECKED_OUT_WITH_EVENT", status: 409 } };
  }
  if (row.checkedOutAt === null) {
    const rel = row.syncState.release;
    return {
      kind: "refuse",
      refusal: rel
        ? { code: "CHECKOUT_RELEASED", status: 409, params: { at: rel.at }, extra: { releasedAt: rel.at, reason: rel.reason } }
        : { code: "NOT_CHECKED_OUT", status: 409 },
    };
  }
  if (row.checkedOutById !== req.userId) {
    return { kind: "refuse", refusal: { code: "CHECKOUT_HELD_BY_OTHER", status: 403 } };
  }
  if (req.baseRevision !== row.syncRevision) {
    return {
      kind: "refuse",
      refusal: {
        code: "SYNC_REVISION_MISMATCH",
        status: 409,
        params: { serverRevision: row.syncRevision, baseRevision: req.baseRevision },
        extra: { syncRevision: row.syncRevision },
      },
    };
  }
  return { kind: "apply" };
}

/**
 * The FIDE-mode change a push may carry. A revocation is final (FIDE mode is
 * revoked by the break-glass of a blocked action, offline as online): a
 * revoked tournament stays revoked, an active one may stay active or be
 * revoked but not fall back to "never enabled". Enabling it offline passed
 * the same enable rules there (one code base).
 */
export function fideModePushRefusal(serverMode: string, pushedMode: string | undefined): SyncRefusal | null {
  if (pushedMode === undefined || pushedMode === serverMode) return null;
  const allowed = (serverMode === "ACTIVE" && pushedMode === "REVOKED") || (serverMode === "NONE" && pushedMode === "ACTIVE");
  return allowed
    ? null
    : { code: "SYNC_FIDE_MODE", status: 409, params: { serverMode, pushedMode } };
}

/** The checkout request, decided on the sync columns. */
export function checkoutRefusal(row: Pick<SyncRow, "checkedOutAt" | "checkedOutDevice">, holderName: string | null, runningOnlineGames: number): SyncRefusal | null {
  if (row.checkedOutAt !== null) {
    return {
      code: "ALREADY_CHECKED_OUT",
      status: 409,
      params: {
        holder: holderName ?? "?",
        device: row.checkedOutDevice ?? "?",
        since: row.checkedOutAt.toISOString(),
      },
    };
  }
  if (runningOnlineGames > 0) {
    return { code: "CHECKOUT_ONLINE_GAMES_RUNNING", status: 409, params: { count: runningOnlineGames } };
  }
  return null;
}

/** The safety backups (`BEFORE_SYNC_PUSH`) kept: the first of the checkout and the latest N. */
export const SYNC_SAFETY_BACKUPS_KEPT = 5;

/**
 * The safety backups a push may delete. Every push snapshots the online
 * state first (`createRestoreSafetyBackup`, BEFORE_SYNC_PUSH); over an event
 * with a push per round they would pile up. Kept: the first one taken since
 * the current checkout (the online state the laptop started from) and the
 * latest `keep`; every other BEFORE_SYNC_PUSH backup of the tournament goes
 * (older checkouts' included — the regular backup purge never sees them
 * first). Pure.
 */
export function syncBackupsToPrune(
  backups: readonly { id: string; createdAt: Date }[],
  checkedOutAt: Date | null,
  keep: number = SYNC_SAFETY_BACKUPS_KEPT,
): string[] {
  const sorted = [...backups].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const kept = new Set(sorted.slice(Math.max(0, sorted.length - keep)).map((b) => b.id));
  if (checkedOutAt) {
    const first = sorted.find((b) => b.createdAt.getTime() >= checkedOutAt.getTime());
    if (first) kept.add(first.id);
  }
  return sorted.filter((b) => !kept.has(b.id)).map((b) => b.id);
}

/**
 * Which online registrations a push deletes and which it keeps (sync-state):
 * a registration in the payload is rewritten from it; one the laptop has been
 * sent but no longer pushes was deleted there; one it was never sent was
 * made online since the last checkout / push — kept and returned. Pure.
 */
export function splitRegistrations(
  online: readonly string[],
  payloadIds: ReadonlySet<string>,
  sent: ReadonlySet<string>,
): { remove: string[]; keepNew: string[] } {
  const remove: string[] = [];
  const keepNew: string[] = [];
  for (const id of online) {
    if (payloadIds.has(id) || sent.has(id)) remove.push(id);
    else keepNew.push(id);
  }
  return { remove, keepNew };
}
