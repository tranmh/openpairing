/**
 * The binary's sync decisions, as pure functions (docs/plans/offline-single-
 * binary.md, Phase 3b, A.1): what state a local tournament (or event) is in,
 * what the arbiter may do next, whether it changed since the last push, and
 * when the background push runs.
 *
 * Where the state lives (LOCAL database, columns of the 3a migration):
 * `remoteId` / `remoteBaseUrl` / `remoteRevision` name the online original
 * and the revision of the last successful exchange; `syncState` holds
 * `LocalSyncState` (JSON). On the laptop the server's checkout columns
 * (`checkedOutAt` …) are never set — they would lock the laptop's own
 * writes through `requireTournamentAccess`.
 *
 * **Dirty = the payload's hash differs from the hash at the last successful
 * import / push.** The hash is SHA-256 over the sync payload
 * (`buildSyncPayload`: every carried row with its id, plus the pushed
 * Tournament columns) in a canonical form (keys sorted, `exportedAt`
 * dropped). It cannot miss a change the push would carry — it covers exactly
 * what the push sends, a child-row edit that leaves the Tournament row alone
 * included — and it never calls a tournament dirty for a change the push
 * would not carry (an `updatedAt` mark would: a read-only page view that
 * touches nothing does not, but a server-only column would). Cost: one
 * payload build (≈ 1 MB, tens of ms for 500 players), run by the timer only
 * for checked-out tournaments.
 */
import { createHash } from "node:crypto";

/** The local sync state of a tournament or event (`syncState` on the laptop). */
export interface LocalSyncState {
  v: 1;
  /** Payload hash at the last successful import or push (null: never synced). */
  baseHash: string | null;
  /** A push sent and not yet answered: retried with the SAME id (3a's idempotency). */
  pendingPush: { pushId: string; hash: string; checkin: boolean; startedAt: string } | null;
  /** The last failed exchange (shown as the status dot / line; cleared by a success). */
  lastError: { code: string; message: string; at: string } | null;
  /** The server answered CHECKOUT_RELEASED: the tournament is local-only now. */
  released: { at: string; reason: string } | null;
  /** The server answered SYNC_REVISION_MISMATCH: someone else pushed. */
  conflict: { serverRevision: number; at: string } | null;
  /** Checked in (the lock online is gone; the local copy is kept, read-write, not synced). */
  checkedInAt: string | null;
  lastPushAt: string | null;
  /** A tournament taken offline as part of an event: the event's id (the event is the sync unit). */
  eventId: string | null;
}

export const EMPTY_LOCAL_STATE: LocalSyncState = Object.freeze({
  v: 1,
  baseHash: null,
  pendingPush: null,
  lastError: null,
  released: null,
  conflict: null,
  checkedInAt: null,
  lastPushAt: null,
  eventId: null,
}) as LocalSyncState;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** The stored text as a `LocalSyncState`; anything unreadable reads as empty. */
export function parseLocalState(stored: string | null | undefined): LocalSyncState {
  if (!stored) return { ...EMPTY_LOCAL_STATE };
  let raw: Record<string, unknown> | null;
  try {
    raw = obj(JSON.parse(stored));
  } catch {
    raw = null;
  }
  if (!raw || raw.v !== 1) return { ...EMPTY_LOCAL_STATE };
  const pp = obj(raw.pendingPush);
  const le = obj(raw.lastError);
  const rel = obj(raw.released);
  const con = obj(raw.conflict);
  return {
    v: 1,
    baseHash: str(raw.baseHash),
    pendingPush:
      pp && str(pp.pushId) && str(pp.hash)
        ? { pushId: pp.pushId as string, hash: pp.hash as string, checkin: pp.checkin === true, startedAt: str(pp.startedAt) ?? "" }
        : null,
    lastError: le && str(le.code) ? { code: le.code as string, message: str(le.message) ?? "", at: str(le.at) ?? "" } : null,
    released: rel && str(rel.at) ? { at: rel.at as string, reason: str(rel.reason) ?? "" } : null,
    conflict: con && typeof con.serverRevision === "number" ? { serverRevision: con.serverRevision, at: str(con.at) ?? "" } : null,
    checkedInAt: str(raw.checkedInAt),
    lastPushAt: str(raw.lastPushAt),
    eventId: str(raw.eventId),
  };
}

export function serializeLocalState(state: LocalSyncState): string {
  return JSON.stringify(state);
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** Every element an object with a string `id`: a list of database rows. */
function isRowList(value: unknown[]): value is { id: string }[] {
  return value.length > 0 && value.every((v) => v !== null && typeof v === "object" && !Array.isArray(v) && typeof (v as { id?: unknown }).id === "string");
}

/**
 * JSON with object keys sorted. A list of rows (objects with an `id`) is
 * sorted by id: the database has no row order, and rows that tie on the
 * backup's ORDER BY (players added in one bulk insert, all with the same
 * creation time and no starting rank yet) may come back in any order. Any
 * other array keeps its order (tiebreak lists, board orders: order is data).
 * `drop`: keys left out at every depth (the volatile `exportedAt`, which an
 * event payload carries once per tournament).
 */
export function canonicalJson(value: unknown, drop: ReadonlySet<string> = NO_KEYS): string {
  if (Array.isArray(value)) {
    const items = isRowList(value) ? [...value].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) : value;
    return `[${items.map((v) => canonicalJson(v, drop)).join(",")}]`;
  }
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).filter((k) => rec[k] !== undefined && !drop.has(k)).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k], drop)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The keys of a payload that change on every build without a data change (at any depth). */
const VOLATILE_KEYS: ReadonlySet<string> = new Set(["exportedAt"]);

/** SHA-256 (hex) of a sync payload (a tournament's or an event's) in canonical form, without its volatile keys. */
export function payloadHash(payload: unknown): string {
  return createHash("sha256").update(canonicalJson(payload, VOLATILE_KEYS)).digest("hex");
}

export type LocalSyncStatus =
  | "local-only"
  | "checked-out-clean"
  | "checked-out-dirty"
  | "pushing"
  | "conflict"
  | "released-by-server"
  | "checked-in";

export interface LocalSyncRow {
  remoteId: string | null;
  remoteRevision: number | null;
  state: LocalSyncState;
}

/**
 * The state of a local tournament or event. `currentHash` is the payload
 * hash now (null when not computed: then a checked-out row reads as clean
 * unless a push is pending — the caller computes it when it needs "dirty").
 */
export function localSyncStatus(row: LocalSyncRow, currentHash: string | null): LocalSyncStatus {
  if (!row.remoteId) return "local-only";
  if (row.state.released) return "released-by-server";
  if (row.state.checkedInAt) return "checked-in";
  if (row.state.conflict) return "conflict";
  if (row.state.pendingPush) return "pushing";
  if (currentHash !== null && currentHash !== row.state.baseHash) return "checked-out-dirty";
  return "checked-out-clean";
}

export type SyncAction = "push" | "checkin" | "upload" | "uploadAsNew" | "retryPush" | "fetchStatus" | "forget";

/**
 * What the arbiter may do with a tournament in this state. `connected`:
 * a token is stored; `demo`: recorded demo data (never synced); `viaEvent`:
 * the tournament belongs to a checked-out event (the event is the unit: its
 * actions are the event's, the tournament has none of its own).
 */
export function allowedActions(
  status: LocalSyncStatus,
  opts: { connected: boolean; demo: boolean; viaEvent?: boolean },
): SyncAction[] {
  if (opts.demo || opts.viaEvent) return [];
  const net = (a: SyncAction[]) => (opts.connected ? a : []);
  switch (status) {
    case "local-only":
      return net(["upload"]);
    case "checked-out-clean":
    case "checked-out-dirty":
      return net(["push", "checkin"]);
    case "pushing":
      return net(["retryPush"]);
    case "conflict":
      return net(["fetchStatus", "uploadAsNew"]);
    case "released-by-server":
      return [...net(["uploadAsNew"]), "forget"];
    case "checked-in":
      return ["forget"];
  }
}

/** A remote checkout as the server's status route reports it. */
export interface RemoteCheckout {
  checkedOut: boolean;
  holderId: string | null;
  device: string | null;
}

export type RemoteRowState = "available" | "held-here" | "held-here-missing" | "held-by-other";

/**
 * A tournament / event of the server's list, seen from this laptop:
 * `held-here-missing` is the crash case (the server committed the checkout,
 * the local import never finished): offer "download again".
 */
export function remoteRowState(remote: RemoteCheckout, me: { userId: string; device: string }, presentLocally: boolean): RemoteRowState {
  if (!remote.checkedOut) return "available";
  if (remote.holderId === me.userId && remote.device === me.device) return presentLocally ? "held-here" : "held-here-missing";
  return "held-by-other";
}

/** Background push: every this often per dirty checked-out tournament; backoff after failures. */
export const BACKGROUND_PUSH_INTERVAL_MS = 60_000;
export const BACKGROUND_PUSH_MAX_BACKOFF_MS = 15 * 60_000;

/**
 * Is a background push due? Only for a checked-out tournament that is dirty
 * or has a push pending (a retry), after the interval, doubled per
 * consecutive failure up to the cap; never two at once (`running`).
 */
export function backgroundPushDue(
  status: LocalSyncStatus,
  t: { now: number; lastAttemptAt: number | null; failures: number; running: boolean },
): boolean {
  if (t.running) return false;
  if (status !== "checked-out-dirty" && status !== "pushing") return false;
  if (t.lastAttemptAt === null) return true;
  const wait = Math.min(BACKGROUND_PUSH_INTERVAL_MS * 2 ** Math.max(0, t.failures), BACKGROUND_PUSH_MAX_BACKOFF_MS);
  return t.now - t.lastAttemptAt >= wait;
}

/** The refusal codes of the server that end the checkout from this laptop's view. */
export const RELEASED_CODES = new Set(["CHECKOUT_RELEASED"]);

/** The state after a server refusal of a push (pure). Network errors keep `pendingPush` for the retry. */
export function stateAfterRefusal(
  state: LocalSyncState,
  refusal: { code: string; message: string; releasedAt?: string; reason?: string; syncRevision?: number },
  now: Date,
): LocalSyncState {
  const at = now.toISOString();
  const lastError = { code: refusal.code, message: refusal.message, at };
  if (RELEASED_CODES.has(refusal.code)) {
    return { ...state, pendingPush: null, lastError, released: { at: refusal.releasedAt ?? at, reason: refusal.reason ?? "" } };
  }
  if (refusal.code === "SYNC_REVISION_MISMATCH") {
    return { ...state, pendingPush: null, lastError, conflict: { serverRevision: refusal.syncRevision ?? -1, at } };
  }
  // Everything else (outdated app, not allowed, payload refused…): the push
  // did not happen; a new attempt makes a new push id.
  return { ...state, pendingPush: null, lastError };
}
