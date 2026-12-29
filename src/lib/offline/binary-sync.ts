/**
 * The binary's side of the sync (docs/plans/offline-single-binary.md,
 * Phase 3b, A.3–A.6, C): connect, take a tournament or an event offline,
 * push, check in, upload a tournament made here, download again after a
 * crash, and what happens to the local copy afterwards. Offline profile only
 * (the local routes under `api/offline/local/` are 404 elsewhere).
 *
 * Every function takes a `BinaryContext` — the LOCAL database client, the
 * local owner, the device label, the token key — so the integration tests
 * run it against a PGlite laptop and a PostgreSQL server in one process.
 *
 * **Users on import.** The server's users do not exist here: the local owner
 * owns every imported tournament and event; collaborators are not carried
 * (server-only); `Player.userId`, claim codes, profile links and a
 * registration's account (`_userId`) are left empty (`importSyncPayloadTx`,
 * the user-link rule). None of them is needed offline, and the server keeps
 * its own values for the same row ids on every push (3a's server-kept
 * columns) — so they come back unchanged without the binary ever holding
 * them. Proven by the integration test with collaborators, a claimed player
 * and a registration with an account.
 *
 * **Local safety snapshots.** Before a sync replaces or re-keys a local
 * tournament (re-take after a check-in, upload as new with new ids), its
 * sync payload is written to `<data dir>/sync-safety/` (the latest 5 per
 * tournament kept) — outside the database, so the snapshot survives the
 * replacement (a `TournamentBackup` row would be deleted with a re-keyed
 * tournament).
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { planBackupRows } from "@/lib/backup-write";
import { generateSlug } from "@/lib/slug";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { DEVICE_LABEL_MAX } from "./checkout";
import { deleteTournamentAsTheRouteDoes } from "./demo-data/remove";
import { isDemoData } from "./demo-data/store";
import { buildEventPayload, eventColumns, eventSyncPayloadSchema, type EventSyncPayload } from "./event-sync";
import { importSyncPayloadTx, replaceFromSyncPayloadTx } from "./import-sync";
import { syncClientInfo, syncFiles, syncKey, type SyncClientInfo } from "./installation";
import { versionRefusal } from "./push-plan";
import {
  allowedActions,
  localSyncStatus,
  parseLocalState,
  payloadHash,
  serializeLocalState,
  stateAfterRefusal,
  EMPTY_LOCAL_STATE,
  type LocalSyncState,
  type LocalSyncStatus,
  type SyncAction,
} from "./sync";
import {
  describeSyncError,
  normalizeServerUrl,
  SyncClient,
  SyncClientError,
  type ClientVersions,
  type ServerInfo,
} from "./sync-client";
import {
  deleteConnection,
  openToken,
  publicConnection,
  readConnection,
  sealToken,
  writeConnection,
  type PublicConnection,
} from "./sync-connection";
import { buildSyncPayload, readSyncVersion, syncPayloadSchema, type SyncPayload } from "./sync-payload";

type Tx = Prisma.TransactionClient;
type Rec = Record<string, unknown>;

export interface BinaryContext {
  /** The LOCAL database. */
  client: PrismaClient;
  /** The local owner (owns what is taken offline). */
  ownerId: string;
  /** This computer's label (sent with the checkout; the server shows it). */
  device: string;
  info: SyncClientInfo;
  /** The token key (./installation.ts `syncKey`). */
  key: Buffer;
  /** Where safety snapshots go (null: none, tests). */
  safetyDir: string | null;
  /** `client` is the app's own database (image files follow its tournaments); false in tests. */
  appDatabase: boolean;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  now?: () => Date;
}

/** The running binary's context (the app's database and data directory). */
export async function defaultBinaryContext(ownerId: string): Promise<BinaryContext> {
  const { db } = await import("@/lib/db");
  return {
    client: db,
    ownerId,
    device: deviceLabel(),
    info: syncClientInfo(),
    key: syncKey(),
    safetyDir: syncFiles().safetyDir,
    appDatabase: true,
  };
}

/** The computer's name as the device label. */
export function deviceLabel(): string {
  return (hostname().trim() || "OpenPairing offline").slice(0, DEVICE_LABEL_MAX);
}

/** A refusal of the binary itself (before or after a network call), with the code the UI translates. */
export class BinarySyncError extends Error {
  constructor(
    readonly code: string,
    readonly params: Record<string, string | number> = {},
    readonly serverMessage: string | null = null,
    readonly status: number = 409,
  ) {
    super(code);
    this.name = "BinarySyncError";
  }
}

/** Any error of a sync action as `{ code, params, serverMessage }` (the local routes answer it). */
export function explainSyncFailure(err: unknown): { code: string; params: Record<string, string | number>; serverMessage: string | null; status: number } {
  if (err instanceof BinarySyncError) return { code: err.code, params: err.params, serverMessage: err.serverMessage, status: err.status };
  if (err instanceof SyncClientError) {
    const d = describeSyncError(err);
    return { code: d.code, params: {}, serverMessage: d.serverMessage, status: 502 };
  }
  throw err;
}

const now = (ctx: BinaryContext) => (ctx.now ? ctx.now() : new Date());

async function versions(ctx: BinaryContext): Promise<ClientVersions> {
  return readSyncVersion(ctx.client);
}

// ── connection ───────────────────────────────────────────────────────────

export interface ConnectResult {
  connection: PublicConnection;
  server: ServerInfo;
  compatible: boolean;
  /** "update the offline app" / "the server is older" — null when the versions match. */
  versionCode: string | null;
}

/**
 * Connect: verify the token with the server's cheap authenticated call
 * (`GET /api/offline/server`: who, sync on, version, release), refuse an
 * account that cannot manage tournaments, store the connection with the
 * token encrypted. A 401 / 404 is answered as TOKEN_INVALID / SYNC_DISABLED
 * and nothing is stored.
 */
export async function connect(ctx: BinaryContext, input: { baseUrl: string; token: string }): Promise<ConnectResult> {
  const baseUrl = normalizeServerUrl(input.baseUrl);
  const token = input.token.trim();
  if (!/^opk_[A-Za-z0-9_-]{10,200}$/.test(token)) throw new BinarySyncError("TOKEN_FORMAT", {}, null, 400);
  const sync = new SyncClient({ baseUrl, token, info: ctx.info, fetchImpl: ctx.fetchImpl, sleepImpl: ctx.sleepImpl });
  const server = await sync.serverInfo();
  if (!server.canManageTournaments) throw new BinarySyncError("TOKEN_NOT_ARBITER", { name: server.account.name ?? server.account.email ?? "?" }, null, 403);
  const v = versionRefusal(await versions(ctx), server.serverVersion);
  const stored = {
    baseUrl,
    token: sealToken(token, ctx.key, baseUrl),
    account: server.account,
    connectedAt: now(ctx).toISOString(),
  };
  await writeConnection(ctx.client, stored);
  return { connection: publicConnection(stored), server, compatible: v === null, versionCode: v?.code ?? null };
}

export async function disconnect(ctx: BinaryContext): Promise<void> {
  await deleteConnection(ctx.client);
}

export async function currentConnection(ctx: BinaryContext): Promise<PublicConnection | null> {
  const c = await readConnection(ctx.client);
  return c ? publicConnection(c) : null;
}

/**
 * The client of the stored connection; NOT_CONNECTED without one,
 * TOKEN_UNREADABLE when this key cannot open the token or the stored URL is
 * not the one the token was verified against (finding 71 (b): the token is
 * sealed with its URL). The URL comes from the store only — no caller can
 * pass one; `connect` is the only way to change it, and it takes URL and
 * token together and verifies them before storing.
 */
export async function connectedClient(ctx: BinaryContext): Promise<SyncClient> {
  const c = await readConnection(ctx.client);
  if (!c) throw new BinarySyncError("NOT_CONNECTED");
  const token = openToken(c.token, ctx.key, c.baseUrl);
  if (!token) throw new BinarySyncError("TOKEN_UNREADABLE");
  return new SyncClient({ baseUrl: c.baseUrl, token, info: ctx.info, fetchImpl: ctx.fetchImpl, sleepImpl: ctx.sleepImpl });
}

/**
 * The client for a unit linked to `remoteBaseUrl`: refused (OTHER_SERVER,
 * before any request) when the connection points at another server — a
 * tournament taken offline from one server is never pushed, checked in or
 * asked about at another (finding 71 (b)).
 */
async function clientForUnit(ctx: BinaryContext, remoteBaseUrl: string | null): Promise<SyncClient> {
  const sync = await connectedClient(ctx);
  if (remoteBaseUrl && remoteBaseUrl !== sync.baseUrl) {
    throw new BinarySyncError("OTHER_SERVER", { server: remoteBaseUrl, connected: sync.baseUrl }, null, 409);
  }
  return sync;
}

// ── local state ──────────────────────────────────────────────────────────

const SYNC_SELECT = { id: true, name: true, eventId: true, remoteId: true, remoteBaseUrl: true, remoteRevision: true, syncState: true } as const;

interface LocalRow {
  id: string;
  name: string;
  remoteId: string | null;
  remoteBaseUrl: string | null;
  remoteRevision: number | null;
  syncState: string | null;
}

async function writeTournamentState(client: Pick<Tx, "tournament">, id: string, state: LocalSyncState, extra: Prisma.TournamentUpdateInput = {}) {
  await client.tournament.update({ where: { id }, data: { syncState: serializeLocalState(state), ...extra } });
}

async function writeEventState(client: Pick<Tx, "event">, id: string, state: LocalSyncState, extra: Prisma.EventUpdateInput = {}) {
  await client.event.update({ where: { id }, data: { syncState: serializeLocalState(state), ...extra } });
}

/** The local payload's hash (dirty detection, ./sync.ts). */
export async function localTournamentHash(client: PrismaClient, tournamentId: string): Promise<string | null> {
  const p = await buildSyncPayload(tournamentId, client);
  return p ? payloadHash(p) : null;
}

export async function localEventHash(client: PrismaClient, eventId: string): Promise<string | null> {
  const p = await buildEventPayload(eventId, client);
  return p ? payloadHash(p) : null;
}

/** Write a JSON snapshot of the tournament before a sync replaces it (latest 5 per tournament kept). */
async function safetySnapshot(ctx: BinaryContext, tournamentId: string, reason: string): Promise<string | null> {
  if (!ctx.safetyDir) return null;
  const payload = await buildSyncPayload(tournamentId, ctx.client);
  if (!payload) return null;
  // Run-time paths: never traced into the hosted build (finding 31).
  mkdirSync(/*turbopackIgnore: true*/ ctx.safetyDir, { recursive: true });
  const stamp = now(ctx).toISOString().replace(/[:.]/g, "-");
  const file = path.join(/*turbopackIgnore: true*/ ctx.safetyDir, `${tournamentId}-${stamp}-${reason}.json`);
  writeFileSync(/*turbopackIgnore: true*/ file, JSON.stringify(payload), { mode: 0o600 });
  const mine = readdirSync(/*turbopackIgnore: true*/ ctx.safetyDir).filter((f) => f.startsWith(`${tournamentId}-`)).sort();
  for (const old of mine.slice(0, Math.max(0, mine.length - 5))) {
    rmSync(path.join(/*turbopackIgnore: true*/ ctx.safetyDir, old), { force: true });
  }
  return file;
}

/** Handed-down registrations become local rows with their ids (re-delivery is idempotent). */
async function storeRegistrations(tx: Tx, tournamentId: string, registrations: Rec[], teamRegistrations: Rec[]): Promise<number> {
  if (registrations.length === 0 && teamRegistrations.length === 0) return 0;
  const plan = planBackupRows(
    tournamentId,
    { registrations, teamRegistrations },
    { sameTournament: false, existingUserIds: new Set() },
    (r) => r.id as string,
  );
  const a = plan.registration.length
    ? await tx.registration.createMany({ data: plan.registration as Prisma.RegistrationCreateManyInput[], skipDuplicates: true })
    : { count: 0 };
  const b = plan.teamRegistration.length
    ? await tx.teamRegistration.createMany({ data: plan.teamRegistration as Prisma.TeamRegistrationCreateManyInput[], skipDuplicates: true })
    : { count: 0 };
  return a.count + b.count;
}

// ── take offline ─────────────────────────────────────────────────────────

export interface TakeOfflineResult {
  kind: "tournament" | "event";
  id: string;
  tournamentIds: string[];
  syncRevision: number;
  replaced: boolean;
}

/**
 * "Take offline": the server's checkout, then the payload into the local
 * database with its ids. A tournament (or event) the laptop has already —
 * a re-take after a check-in — is replaced in place after a safety
 * snapshot. When the server answers ALREADY_CHECKED_OUT for this user's own
 * checkout (a previous attempt committed online and the import never
 * finished here), the payload is fetched again instead (`downloadAgain`).
 */
export async function takeOffline(ctx: BinaryContext, kind: "tournament" | "event", remoteId: string): Promise<TakeOfflineResult> {
  const sync = await connectedClient(ctx);
  const v = await versions(ctx);
  let answer: { payload: Rec; syncRevision: number };
  try {
    answer = await sync.checkout(kind, remoteId, ctx.device, v);
  } catch (err) {
    if (err instanceof SyncClientError && err.code === "ALREADY_CHECKED_OUT") {
      const info = await sync.serverInfo();
      if (info.checkouts.some((c) => c.kind === kind && c.id === remoteId)) return downloadAgain(ctx, kind, remoteId);
    }
    throw err;
  }
  return importRemote(ctx, sync.baseUrl, kind, answer.payload, answer.syncRevision);
}

/** The payload of this user's open checkout again, into the local database (the crash case). */
export async function downloadAgain(ctx: BinaryContext, kind: "tournament" | "event", remoteId: string): Promise<TakeOfflineResult> {
  const sync = await connectedClient(ctx);
  const answer = await sync.payload(kind, remoteId);
  return importRemote(ctx, sync.baseUrl, kind, answer.payload, answer.syncRevision);
}

async function importRemote(ctx: BinaryContext, baseUrl: string, kind: "tournament" | "event", raw: Rec, syncRevision: number): Promise<TakeOfflineResult> {
  if (kind === "tournament") {
    const payload = parsePayload(raw);
    const { replaced } = await importOneTournament(ctx, payload, { baseUrl, syncRevision, eventId: null });
    const id = (payload.tournament as Rec).id as string;
    return { kind, id, tournamentIds: [id], syncRevision, replaced };
  }
  const parsed = eventSyncPayloadSchema.safeParse(raw);
  if (!parsed.success) throw new BinarySyncError("PAYLOAD_INVALID", {}, null, 502);
  const payload = parsed.data;
  const eventId = payload.event.id;
  const existing = await ctx.client.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (existing) {
    await ctx.client.event.update({ where: { id: eventId }, data: eventColumns(payload.event) });
  } else {
    await ctx.client.event.create({
      data: { id: eventId, ...eventColumns(payload.event), publicSlug: generateSlug(payload.event.name), createdById: ctx.ownerId },
    });
  }
  let replaced = Boolean(existing);
  for (const t of payload.tournaments) {
    const r = await importOneTournament(ctx, t, { baseUrl, syncRevision, eventId });
    replaced ||= r.replaced;
  }
  const hash = await localEventHash(ctx.client, eventId);
  await writeEventState(ctx.client, eventId, { ...EMPTY_LOCAL_STATE, baseHash: hash }, { remoteId: eventId, remoteBaseUrl: baseUrl, remoteRevision: syncRevision });
  return { kind, id: eventId, tournamentIds: payload.tournaments.map((t) => (t.tournament as Rec).id as string), syncRevision, replaced };
}

function parsePayload(raw: unknown): SyncPayload {
  const parsed = syncPayloadSchema.safeParse(raw);
  if (!parsed.success) throw new BinarySyncError("PAYLOAD_INVALID", {}, null, 502);
  return parsed.data;
}

async function importOneTournament(
  ctx: BinaryContext,
  payload: SyncPayload,
  opts: { baseUrl: string; syncRevision: number; eventId: string | null },
): Promise<{ replaced: boolean }> {
  const id = (payload.tournament as Rec).id as string;
  const exists = await ctx.client.tournament.findUnique({ where: { id }, select: { id: true } });
  const remote = { remoteId: id, remoteBaseUrl: opts.baseUrl, remoteRevision: opts.syncRevision };
  if (exists) {
    await safetySnapshot(ctx, id, "retake");
    await ctx.client.$transaction(
      (tx) => replaceFromSyncPayloadTx(tx, payload, { ...remote, eventId: opts.eventId }),
      TOURNAMENT_WRITE_TX,
    );
  } else {
    await ctx.client.$transaction(
      (tx) =>
        importSyncPayloadTx(tx, payload, {
          createdById: ctx.ownerId,
          eventId: opts.eventId,
          remote: { baseUrl: opts.baseUrl, revision: opts.syncRevision, remoteId: id },
        }),
      TOURNAMENT_WRITE_TX,
    );
  }
  const hash = await localTournamentHash(ctx.client, id);
  await writeTournamentState(ctx.client, id, { ...EMPTY_LOCAL_STATE, baseHash: hash, eventId: opts.eventId }, remote);
  return { replaced: Boolean(exists) };
}

// ── push / check in ──────────────────────────────────────────────────────

export interface PushResult {
  syncRevision: number;
  registrationsAdded: number;
  checkedIn: boolean;
  /** The push was a no-op on the network: nothing changed and no check-in. */
  skipped: boolean;
  /** Team leagues, Phase 4: the server's cross-team lineup notices (the push applied). */
  lineupNotices?: { code: string; matchId: string; roundNumber: number; side: "home" | "away"; team: string; boards: number[]; players: string[] }[];
}

/** May this tournament be synced at all? Demo data never; a tournament of a checked-out event only with the event. */
async function assertSyncable(ctx: BinaryContext, row: LocalRow & { eventId?: string | null }): Promise<LocalSyncState> {
  if (await isDemoData({ tournamentId: row.id }, ctx.client)) throw new BinarySyncError("DEMO_DATA", { name: row.name });
  const state = parseLocalState(row.syncState);
  if (state.eventId) throw new BinarySyncError("VIA_EVENT", { name: row.name });
  return state;
}

/**
 * Push (or check in) a checked-out tournament: the payload built here, the
 * push id kept across retries (a lost answer is replayed by the server, 3a),
 * the handed-down registrations stored, the new revision and the payload's
 * hash recorded. A refusal changes the local state (`stateAfterRefusal`):
 * CHECKOUT_RELEASED → local-only with "upload as new", SYNC_REVISION_MISMATCH
 * → conflict; a network error keeps the pending push for the retry.
 */
export async function pushTournament(ctx: BinaryContext, tournamentId: string, opts: { checkin: boolean; onlyWhenDirty?: boolean }): Promise<PushResult> {
  const row = await ctx.client.tournament.findUnique({ where: { id: tournamentId }, select: SYNC_SELECT });
  if (!row) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
  const state = await assertSyncable(ctx, row);
  const status = localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state }, null);
  if (!row.remoteId || !["checked-out-clean", "checked-out-dirty", "pushing"].includes(status)) {
    throw new BinarySyncError("WRONG_STATE", { status });
  }
  const payload = await buildSyncPayload(tournamentId, ctx.client);
  if (!payload) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
  const hash = payloadHash(payload);
  if (opts.onlyWhenDirty && !opts.checkin && !state.pendingPush && hash === state.baseHash) {
    return { syncRevision: row.remoteRevision ?? 0, registrationsAdded: 0, checkedIn: false, skipped: true };
  }
  const sync = await clientForUnit(ctx, row.remoteBaseUrl);
  const v = await versions(ctx);
  const pending = state.pendingPush ?? { pushId: newPushId(), hash, checkin: opts.checkin, startedAt: now(ctx).toISOString() };
  // Recorded before the request: a crash or a lost answer retries with the same id.
  await writeTournamentState(ctx.client, tournamentId, { ...state, pendingPush: pending });
  let answer;
  try {
    answer = await sync.push(row.remoteId, {
      payload,
      baseRevision: row.remoteRevision ?? 0,
      pushId: pending.pushId,
      versions: v,
      checkin: opts.checkin || pending.checkin,
    });
  } catch (err) {
    await recordFailure(ctx, tournamentId, { ...state, pendingPush: pending }, err, "tournament");
    throw err;
  }
  const at = now(ctx).toISOString();
  const added = await ctx.client.$transaction(async (tx) => {
    const n = await storeRegistrations(tx, tournamentId, answer.registrations, answer.teamRegistrations);
    await writeTournamentState(
      tx,
      tournamentId,
      {
        ...state,
        // What the server has now is what was first sent under this id.
        baseHash: pending.hash,
        pendingPush: null,
        lastError: null,
        conflict: null,
        lastPushAt: at,
        checkedInAt: answer.checkedIn ? at : null,
      },
      { remoteRevision: answer.syncRevision },
    );
    return n;
  });
  // Handed-down registrations changed the local payload: re-base so they do not read as a local change.
  if (added > 0 && !answer.checkedIn && hash === pending.hash) {
    const fresh = await localTournamentHash(ctx.client, tournamentId);
    const s = parseLocalState((await ctx.client.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { syncState: true } })).syncState);
    await writeTournamentState(ctx.client, tournamentId, { ...s, baseHash: fresh });
  }
  return {
    syncRevision: answer.syncRevision,
    registrationsAdded: added,
    checkedIn: answer.checkedIn,
    skipped: false,
    ...(answer.lineupNotices?.length ? { lineupNotices: answer.lineupNotices } : {}),
  };
}

async function recordFailure(ctx: BinaryContext, id: string, state: LocalSyncState, err: unknown, kind: "tournament" | "event"): Promise<void> {
  const d = describeSyncError(err);
  // Quiet in the UI (a status line), loud in the log — never the token (the client never puts it in an error).
  const details = err instanceof SyncClientError && err.kind === "http" ? JSON.stringify(err.details.body?.details ?? "").slice(0, 500) : "";
  console.warn(`[offline-sync] ${kind} ${id}: ${d.code} (HTTP ${d.status ?? "-"}) ${d.serverMessage ?? (err instanceof Error ? err.message : "")} ${details}`.trim());
  const refusal = err instanceof SyncClientError && err.kind === "http" && err.code;
  const next = refusal
    ? stateAfterRefusal(
        state,
        {
          code: d.code,
          message: d.serverMessage ?? "",
          releasedAt: typeof err.details.body?.releasedAt === "string" ? err.details.body.releasedAt : undefined,
          reason: typeof err.details.body?.reason === "string" ? err.details.body.reason : undefined,
          syncRevision: typeof err.details.body?.syncRevision === "number" ? err.details.body.syncRevision : undefined,
        },
        now(ctx),
      )
    : { ...state, lastError: { code: d.code, message: d.serverMessage ?? "", at: now(ctx).toISOString() } };
  if (kind === "tournament") await writeTournamentState(ctx.client, id, next);
  else await writeEventState(ctx.client, id, next);
}

function newPushId(): string {
  return `p${crypto.randomUUID().replace(/-/g, "")}`;
}

// ── upload ───────────────────────────────────────────────────────────────

export interface UploadResult {
  tournamentId: string;
  syncRevision: number;
  idsKept: boolean;
  previousId: string;
}

/**
 * "Upload to openpairing.org": a tournament made here (local-only) goes up
 * with its ids and comes back checked out to this device; one whose
 * checkout was released online (or that met a revision conflict) goes up
 * as a NEW tournament with new ids (`newIds`) — the online original is
 * never overwritten — and the local copy is replaced by the answer (safety
 * snapshot first). Demo data and a tournament of a checked-out event are
 * refused before any network call.
 *
 * Crash after the server's commit, answer lost: the retry meets
 * SYNC_ID_COLLISION; when the server lists that id as this user's checkout,
 * the local tournament adopts it (revision from the server, `baseHash` null
 * → dirty → the next push sends whatever changed meanwhile).
 */
export async function uploadTournament(ctx: BinaryContext, tournamentId: string): Promise<UploadResult> {
  const row = await ctx.client.tournament.findUnique({ where: { id: tournamentId }, select: SYNC_SELECT });
  if (!row) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
  const state = await assertSyncable(ctx, row);
  if (row.eventId) {
    const ev = await ctx.client.event.findUnique({ where: { id: row.eventId }, select: { remoteId: true, syncState: true } });
    if (ev?.remoteId && !parseLocalState(ev.syncState).checkedInAt && !parseLocalState(ev.syncState).released) {
      throw new BinarySyncError("VIA_EVENT", { name: row.name });
    }
  }
  const status = localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state }, null);
  const newIds = status === "released-by-server" || status === "conflict";
  if (!newIds && status !== "local-only") throw new BinarySyncError("WRONG_STATE", { status });
  const payload = await buildSyncPayload(tournamentId, ctx.client);
  if (!payload) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
  const sync = await clientForUnit(ctx, row.remoteBaseUrl);
  const v = await versions(ctx);
  let answer;
  try {
    answer = await sync.upload({ payload, device: ctx.device, newIds, versions: v });
  } catch (err) {
    if (!newIds && err instanceof SyncClientError && err.code === "SYNC_ID_COLLISION") {
      const info = await sync.serverInfo();
      const mine = info.checkouts.find((c) => c.kind === "tournament" && c.id === tournamentId);
      if (mine) {
        await writeTournamentState(ctx.client, tournamentId, { ...EMPTY_LOCAL_STATE, baseHash: null }, {
          remoteId: tournamentId,
          remoteBaseUrl: sync.baseUrl,
          remoteRevision: mine.syncRevision,
        });
        return { tournamentId, syncRevision: mine.syncRevision, idsKept: true, previousId: tournamentId };
      }
    }
    throw err;
  }
  if (answer.idsKept) {
    const hash = payloadHash(payload);
    await writeTournamentState(ctx.client, tournamentId, { ...EMPTY_LOCAL_STATE, baseHash: hash, lastPushAt: now(ctx).toISOString() }, {
      remoteId: answer.tournamentId,
      remoteBaseUrl: sync.baseUrl,
      remoteRevision: answer.syncRevision,
    });
    return { tournamentId, syncRevision: answer.syncRevision, idsKept: true, previousId: tournamentId };
  }
  // New ids online: the local copy becomes the new online tournament's.
  await safetySnapshot(ctx, tournamentId, "upload-as-new");
  const fresh = parsePayload(answer.payload);
  await ctx.client.$transaction(
    (tx) =>
      importSyncPayloadTx(tx, fresh, {
        createdById: ctx.ownerId,
        eventId: row.eventId,
        remote: { baseUrl: sync.baseUrl, revision: answer.syncRevision, remoteId: answer.tournamentId },
      }),
    TOURNAMENT_WRITE_TX,
  );
  await deleteTournamentAsTheRouteDoes(tournamentId, ctx.appDatabase ? undefined : ctx.client);
  const hash = await localTournamentHash(ctx.client, answer.tournamentId);
  await writeTournamentState(ctx.client, answer.tournamentId, { ...EMPTY_LOCAL_STATE, baseHash: hash, lastPushAt: now(ctx).toISOString() });
  return { tournamentId: answer.tournamentId, syncRevision: answer.syncRevision, idsKept: false, previousId: tournamentId };
}

/** A checked-in or released tournament stops being linked: local-only, its data untouched. */
export async function forgetRemote(ctx: BinaryContext, kind: "tournament" | "event", id: string): Promise<void> {
  const data = { remoteId: null, remoteBaseUrl: null, remoteRevision: null, syncState: null };
  if (kind === "tournament") {
    const row = await ctx.client.tournament.findUnique({ where: { id }, select: SYNC_SELECT });
    if (!row) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
    const st = localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state: parseLocalState(row.syncState) }, null);
    if (st !== "checked-in" && st !== "released-by-server") throw new BinarySyncError("WRONG_STATE", { status: st });
    await ctx.client.tournament.update({ where: { id }, data });
  } else {
    const ev = await ctx.client.event.findUnique({ where: { id }, select: { remoteId: true, remoteRevision: true, syncState: true } });
    if (!ev) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
    const st = localSyncStatus({ remoteId: ev.remoteId, remoteRevision: ev.remoteRevision, state: parseLocalState(ev.syncState) }, null);
    if (st !== "checked-in" && st !== "released-by-server") throw new BinarySyncError("WRONG_STATE", { status: st });
    await ctx.client.$transaction(async (tx) => {
      await tx.event.update({ where: { id }, data });
      await tx.tournament.updateMany({ where: { eventId: id }, data });
    });
  }
}

/** The server's view of a tournament in conflict: released online → the local state says so. */
export async function refreshStatus(ctx: BinaryContext, kind: "tournament" | "event", id: string) {
  const linked =
    kind === "tournament"
      ? await ctx.client.tournament.findUnique({ where: { id }, select: { remoteBaseUrl: true } })
      : await ctx.client.event.findUnique({ where: { id }, select: { remoteBaseUrl: true } });
  const sync = await clientForUnit(ctx, linked?.remoteBaseUrl ?? null);
  const status = await sync.status(kind, id);
  if (!status.checkedOut) {
    const row =
      kind === "tournament"
        ? await ctx.client.tournament.findUnique({ where: { id }, select: { syncState: true } })
        : await ctx.client.event.findUnique({ where: { id }, select: { syncState: true } });
    if (row) {
      const st = parseLocalState(row.syncState);
      if (!st.checkedInAt) {
        const next = { ...st, released: st.released ?? { at: now(ctx).toISOString(), reason: "" }, pendingPush: null };
        if (kind === "tournament") await writeTournamentState(ctx.client, id, next);
        else await writeEventState(ctx.client, id, next);
      }
    }
  }
  return status;
}

// ── events ───────────────────────────────────────────────────────────────

/** Push (or check in) a checked-out event as one unit. */
export async function pushEvent(ctx: BinaryContext, eventId: string, opts: { checkin: boolean; onlyWhenDirty?: boolean }): Promise<PushResult> {
  const ev = await ctx.client.event.findUnique({ where: { id: eventId }, select: { id: true, name: true, remoteId: true, remoteBaseUrl: true, remoteRevision: true, syncState: true } });
  if (!ev) throw new BinarySyncError("NOT_FOUND", {}, null, 404);
  if (await isDemoData({ eventId }, ctx.client)) throw new BinarySyncError("DEMO_DATA", { name: ev.name });
  const state = parseLocalState(ev.syncState);
  const status = localSyncStatus({ remoteId: ev.remoteId, remoteRevision: ev.remoteRevision, state }, null);
  if (!ev.remoteId || !["checked-out-clean", "checked-out-dirty", "pushing"].includes(status)) throw new BinarySyncError("WRONG_STATE", { status });
  const payload = (await buildEventPayload(eventId, ctx.client)) as EventSyncPayload;
  for (const t of payload.tournaments) {
    const tid = (t.tournament as Rec).id as string;
    if (await isDemoData({ tournamentId: tid }, ctx.client)) throw new BinarySyncError("DEMO_DATA", { name: String((t.tournament as Rec).name ?? tid) });
  }
  const hash = payloadHash(payload);
  if (opts.onlyWhenDirty && !opts.checkin && !state.pendingPush && hash === state.baseHash) {
    return { syncRevision: ev.remoteRevision ?? 0, registrationsAdded: 0, checkedIn: false, skipped: true };
  }
  const sync = await clientForUnit(ctx, ev.remoteBaseUrl);
  const v = await versions(ctx);
  const pending = state.pendingPush ?? { pushId: newPushId(), hash, checkin: opts.checkin, startedAt: now(ctx).toISOString() };
  await writeEventState(ctx.client, eventId, { ...state, pendingPush: pending });
  let answer;
  try {
    answer = await sync.pushEvent(ev.remoteId, { payload, baseRevision: ev.remoteRevision ?? 0, pushId: pending.pushId, versions: v, checkin: opts.checkin || pending.checkin });
  } catch (err) {
    await recordFailure(ctx, eventId, { ...state, pendingPush: pending }, err, "event");
    throw err;
  }
  const at = now(ctx).toISOString();
  const tids = payload.tournaments.map((t) => (t.tournament as Rec).id as string);
  const added = await ctx.client.$transaction(async (tx) => {
    let n = 0;
    for (const [tid, regs] of Object.entries(answer.tournaments)) {
      if (tids.includes(tid)) n += await storeRegistrations(tx, tid, regs.registrations, regs.teamRegistrations);
    }
    // Every tournament of the event is now linked (a tournament made here inside the event included).
    for (const tid of tids) {
      await tx.tournament.update({
        where: { id: tid },
        data: {
          remoteId: tid,
          remoteBaseUrl: sync.baseUrl,
          remoteRevision: answer.syncRevision,
          syncState: serializeLocalState({ ...EMPTY_LOCAL_STATE, eventId, lastPushAt: at, checkedInAt: answer.checkedIn ? at : null }),
        },
      });
    }
    await writeEventState(
      tx,
      eventId,
      { ...state, baseHash: pending.hash, pendingPush: null, lastError: null, conflict: null, lastPushAt: at, checkedInAt: answer.checkedIn ? at : null },
      { remoteRevision: answer.syncRevision },
    );
    return n;
  });
  if (added > 0 && !answer.checkedIn && hash === pending.hash) {
    const fresh = await localEventHash(ctx.client, eventId);
    const s = parseLocalState((await ctx.client.event.findUniqueOrThrow({ where: { id: eventId }, select: { syncState: true } })).syncState);
    await writeEventState(ctx.client, eventId, { ...s, baseHash: fresh });
  }
  // Team leagues, Phase 4: the divisions' lineup notices, together.
  const lineupNotices = Object.values(answer.tournaments).flatMap((t) => t.lineupNotices ?? []);
  return {
    syncRevision: answer.syncRevision,
    registrationsAdded: added,
    checkedIn: answer.checkedIn,
    skipped: false,
    ...(lineupNotices.length ? { lineupNotices } : {}),
  };
}

// ── the "On this computer" list ──────────────────────────────────────────

export interface LocalSyncEntry {
  kind: "tournament" | "event";
  id: string;
  name: string;
  status: LocalSyncStatus;
  actions: SyncAction[];
  demo: boolean;
  eventId: string | null;
  remoteBaseUrl: string | null;
  remoteRevision: number | null;
  lastPushAt: string | null;
  lastError: { code: string; message: string; at: string } | null;
  released: { at: string; reason: string } | null;
  pendingRegistrations: number;
}

/** Every local event and tournament with its sync state (dirty computed for the checked-out ones). */
export async function listLocalSync(ctx: BinaryContext): Promise<LocalSyncEntry[]> {
  const connected = (await readConnection(ctx.client)) !== null;
  const [events, tournaments] = await Promise.all([
    ctx.client.event.findMany({ select: { id: true, name: true, remoteId: true, remoteBaseUrl: true, remoteRevision: true, syncState: true }, orderBy: { name: "asc" } }),
    ctx.client.tournament.findMany({ select: { ...SYNC_SELECT, _count: { select: { registrations: { where: { status: "PENDING" } } } } }, orderBy: { name: "asc" } }),
  ]);
  const out: LocalSyncEntry[] = [];
  const linkedEvents = new Set<string>();
  for (const e of events) {
    const state = parseLocalState(e.syncState);
    if (!e.remoteId) continue;
    const base = localSyncStatus({ remoteId: e.remoteId, remoteRevision: e.remoteRevision, state }, null);
    const hash = base === "checked-out-clean" ? await localEventHash(ctx.client, e.id) : null;
    const status = localSyncStatus({ remoteId: e.remoteId, remoteRevision: e.remoteRevision, state }, hash);
    const demo = await isDemoData({ eventId: e.id }, ctx.client);
    if (status !== "checked-in" && status !== "released-by-server") linkedEvents.add(e.id);
    out.push({
      kind: "event",
      id: e.id,
      name: e.name,
      status,
      actions: eventActions(status, { connected, demo }),
      demo,
      eventId: null,
      remoteBaseUrl: e.remoteBaseUrl,
      remoteRevision: e.remoteRevision,
      lastPushAt: state.lastPushAt,
      lastError: state.lastError,
      released: state.released,
      pendingRegistrations: tournaments.filter((t) => t.eventId === e.id).reduce((n, t) => n + t._count.registrations, 0),
    });
  }
  for (const t of tournaments) {
    const state = parseLocalState(t.syncState);
    const viaEvent = Boolean(t.eventId && linkedEvents.has(t.eventId));
    const base = localSyncStatus({ remoteId: t.remoteId, remoteRevision: t.remoteRevision, state }, null);
    const hash = base === "checked-out-clean" && !viaEvent ? await localTournamentHash(ctx.client, t.id) : null;
    const status = localSyncStatus({ remoteId: t.remoteId, remoteRevision: t.remoteRevision, state }, hash);
    const demo = await isDemoData({ tournamentId: t.id }, ctx.client);
    out.push({
      kind: "tournament",
      id: t.id,
      name: t.name,
      status,
      actions: allowedActions(status, { connected, demo, viaEvent }),
      demo,
      eventId: t.eventId,
      remoteBaseUrl: t.remoteBaseUrl,
      remoteRevision: t.remoteRevision,
      lastPushAt: state.lastPushAt,
      lastError: state.lastError,
      released: state.released,
      pendingRegistrations: t._count.registrations,
    });
  }
  return out;
}

/** An event's actions: no upload of a whole event made offline (its tournaments go up one by one, or inside an event taken offline). */
function eventActions(status: LocalSyncStatus, opts: { connected: boolean; demo: boolean }): SyncAction[] {
  return allowedActions(status, opts).filter((a) => a !== "upload" && a !== "uploadAsNew");
}
