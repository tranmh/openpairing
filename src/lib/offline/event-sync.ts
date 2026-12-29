/**
 * Whole events as one sync unit (docs/plans/offline-single-binary.md,
 * Phase 3b, C): the Event row and ALL its tournaments go offline, are pushed
 * and checked in together, under one revision (`Event.syncRevision`).
 *
 * **The lock.** An event checkout sets the checkout columns on the Event row
 * AND on every tournament of the event (marked `syncState.eventId`), so the
 * per-tournament guard in `requireTournamentAccess` blocks every arbiter
 * write of each tournament with no new seam, and the tournament's own sync
 * routes refuse it (`CHECKED_OUT_WITH_EVENT`): the event is pushed, checked
 * in and released as a whole. Event-level writes are blocked by the event's
 * own columns (`requireEventAccess(id, { eventLock: true })` on the event
 * PUT, the DELETE's `checkoutLock`, `assertEventAttachable` for attaching a
 * tournament).
 *
 * **One transaction.** Checkout, push, check-in and release each run in ONE
 * transaction for the whole event, in the global lock order
 * (src/lib/CLAUDE.md, the player move's rule for several tournaments): the
 * rounds of every tournament (tournament id ascending), then their players,
 * then their Stage / Team rows, then the Tournament rows (id ascending), the
 * Event row last; re-run when a round appeared while it waited
 * (`rerunOnRoundSetChange`). Measured with a 12-tournament event: see the
 * plan's "Phase 3b result" — it fits `TOURNAMENT_WRITE_TX` by far, so no
 * multi-transaction protocol is needed.
 *
 * **Payload.** `{ sync: { version, kind: "event", eventId }, event: {…},
 * tournaments: SyncPayload[] }` — each tournament exactly as a single
 * checkout's payload. A tournament created on the laptop inside the event
 * goes up with the event push (id-keeping create, already checked out with
 * the event); a tournament of the event online must be in every push (the
 * laptop cannot delete one: refused locally, `SYNC_EVENT_TOURNAMENT_MISSING`
 * here).
 */
import type { LineupNotice } from "@/lib/league/lineup-recheck";
import { refreshSquadSnapshots } from "@/lib/league/squad-store";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  hasStartedRound,
  lockPlayersForDeletion,
  lockTournamentRounds,
  lockTournamentRows,
  lockTournamentStagesAndTeams,
  readTournamentRoundIds,
} from "@/lib/rounds/lock";
import { rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { DEVICE_LABEL_MAX } from "./checkout";
import { importSyncPayloadTx, SyncImportConflictError } from "./import-sync";
import { applyEventTournamentPushTx, replayPushAnswer, type PushOutcome } from "./push-apply";
import {
  clientIdRefusal,
  parseSyncState,
  planPush,
  serializeSyncState,
  type ClientVersion,
  type SyncRefusal,
  type SyncRelease,
} from "./push-plan";
import { buildSyncPayload, clientIdProblem, foreignIdCollision, PAYLOAD_ROW_ID_RE, readSyncVersion, syncPayloadSchema, type SyncPayload } from "./sync-payload";

type Tx = Prisma.TransactionClient;
type Rec = Record<string, unknown>;

export const EVENT_SYNC_VERSION = 1;
/** The most tournaments one event payload carries (an event of 10–20 is common). */
export const EVENT_MAX_TOURNAMENTS = 100;

/**
 * The Event columns the laptop edits and a push writes; everything else (slug, owner, image) is the server's.
 * The league season columns (`kind`, `seasonLabel`, `previousSeasonId`) are the server's too: a season is
 * administered online only (src/lib/league/CLAUDE.md), so an event checked out to a laptop stays what it was.
 * So are the squad-list settings of Phase 4 (`squadDeadline`, `participationDeadline`): the binary reads the
 * squads from each team's snapshot (`Team.squadSnapshot`); the guest quota and lock-in are division rules
 * (`Tournament.leagueLineupRules`, WTO port phase 1) and travel with the division.
 */
export const EVENT_PUSH_FIELDS = [
  "name",
  "description",
  "location",
  "latitude",
  "longitude",
  "dateFrom",
  "dateTo",
  "organizer",
  "website",
  "email",
] as const;

const eventFieldsSchema = z
  .object({
    id: z.string().regex(PAYLOAD_ROW_ID_RE), // the server's event id: an event only comes down, never created from a client
    name: z.string().min(1).max(300),
    description: z.string().max(20_000).nullable(),
    location: z.string().max(500).nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    dateFrom: z.union([z.string(), z.date()]).nullable(),
    dateTo: z.union([z.string(), z.date()]).nullable(),
    organizer: z.string().max(500).nullable(),
    website: z.string().max(2000).nullable(),
    email: z.string().max(500).nullable(),
  })
  .strict();

export interface EventSyncPayload {
  sync: { version: typeof EVENT_SYNC_VERSION; kind: "event"; eventId: string };
  event: z.infer<typeof eventFieldsSchema>;
  tournaments: SyncPayload[];
}

/** The event payload, every tournament as strictly as a single push checks it. */
export const eventSyncPayloadSchema = z
  .object({
    sync: z.object({ version: z.literal(EVENT_SYNC_VERSION), kind: z.literal("event"), eventId: z.string() }).strict(),
    event: eventFieldsSchema,
    tournaments: z.array(syncPayloadSchema).max(EVENT_MAX_TOURNAMENTS),
  })
  .superRefine((v, ctx) => {
    if (v.sync.eventId !== v.event.id) ctx.addIssue({ code: "custom", path: ["sync", "eventId"], message: "names another event" });
    const seen = new Set<string>();
    v.tournaments.forEach((t, i) => {
      const id = (t.tournament as Rec).id as string;
      if (seen.has(id)) ctx.addIssue({ code: "custom", path: ["tournaments", i], message: `tournament ${id} twice` });
      seen.add(id);
    });
  }) as unknown as z.ZodType<EventSyncPayload>;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

type EventReader = Pick<Tx, "event" | "tournament">;

/** The event's payload; null when the event does not exist. */
export async function buildEventPayload(eventId: string, client: Tx | PrismaClient): Promise<EventSyncPayload | null> {
  const reader = client as unknown as EventReader;
  const event = await reader.event.findUnique({
    where: { id: eventId },
    select: { id: true, ...Object.fromEntries(EVENT_PUSH_FIELDS.map((f) => [f, true])) } as Prisma.EventSelect,
  });
  if (!event) return null;
  const e = event as unknown as Rec;
  const tournaments = await reader.tournament.findMany({ where: { eventId }, select: { id: true }, orderBy: { id: "asc" } });
  const payloads: SyncPayload[] = [];
  for (const t of tournaments) {
    const p = await buildSyncPayload(t.id, client as never);
    if (p) payloads.push(p);
  }
  return {
    sync: { version: EVENT_SYNC_VERSION, kind: "event", eventId },
    event: {
      id: eventId,
      name: e.name as string,
      description: (e.description as string | null) ?? null,
      location: (e.location as string | null) ?? null,
      latitude: (e.latitude as number | null) ?? null,
      longitude: (e.longitude as number | null) ?? null,
      dateFrom: iso(e.dateFrom as Date | null),
      dateTo: iso(e.dateTo as Date | null),
      organizer: (e.organizer as string | null) ?? null,
      website: (e.website as string | null) ?? null,
      email: (e.email as string | null) ?? null,
    },
    tournaments: payloads,
  };
}

/** The Event columns of a payload, as Prisma writes them. */
export function eventColumns(e: EventSyncPayload["event"]) {
  const date = (v: string | Date | null) => (v === null ? null : new Date(v));
  return {
    name: e.name,
    description: e.description,
    location: e.location,
    latitude: e.latitude,
    longitude: e.longitude,
    dateFrom: date(e.dateFrom),
    dateTo: date(e.dateTo),
    organizer: e.organizer,
    website: e.website,
    email: e.email,
  };
}

/** `Event.syncState` (server). */
export interface EventSyncState {
  lastPush: { pushId: string; userId: string; answer: StoredEventAnswer } | null;
  release: SyncRelease | null;
}

export interface StoredEventAnswer {
  syncRevision: number;
  checkedIn: boolean;
  tournaments: Record<string, { registrationIds: string[]; teamRegistrationIds: string[] }>;
}

export interface EventPushAnswer {
  syncRevision: number;
  checkedIn: boolean;
  tournaments: Record<string, { registrations: Rec[]; teamRegistrations: Rec[]; lineupNotices?: LineupNotice[] }>;
}

export function parseEventSyncState(stored: string | null): EventSyncState {
  try {
    const raw = stored ? (JSON.parse(stored) as Partial<EventSyncState>) : null;
    return { lastPush: raw?.lastPush ?? null, release: raw?.release ?? null };
  } catch {
    return { lastPush: null, release: null };
  }
}

const RELEASE = { checkedOutAt: null, checkedOutById: null, checkedOutDevice: null } as const;

async function lockEventRow(tx: Tx, eventId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`;
  return rows.length > 0;
}

/**
 * The global lock order over several tournaments (the player move's rule):
 * rounds of each (id ascending), players, Stage / Team rows, Tournament
 * rows, then the Event row. Answers whether a round appeared meanwhile.
 */
async function lockEventWide(tx: Tx, eventId: string, tournamentIds: string[]): Promise<boolean> {
  const ids = [...tournamentIds].sort();
  const locked = new Map<string, Set<string>>();
  for (const id of ids) locked.set(id, new Set(await lockTournamentRounds(tx, id)));
  const started = new Map<string, boolean>();
  for (const id of ids) started.set(id, await hasStartedRound(tx, id));
  for (const id of ids) if (started.get(id)) await lockTournamentStagesAndTeams(tx, id);
  for (const id of ids) await lockPlayersForDeletion(tx, id, null);
  for (const id of ids) if (!started.get(id)) await lockTournamentStagesAndTeams(tx, id);
  await lockTournamentRows(tx, ids);
  await lockEventRow(tx, eventId);
  for (const id of ids) {
    const now = await readTournamentRoundIds(tx, id);
    if (now.some((r) => !locked.get(id)?.has(r))) return true;
  }
  return false;
}

export type EventCheckoutOutcome =
  | { kind: "checkedOut"; payload: EventSyncPayload; syncRevision: number }
  | { kind: "refuse"; refusal: SyncRefusal };

/**
 * Take the event offline: refused while the event or one of its tournaments
 * is checked out, or an online game runs in one of them. Sets the lock on
 * the Event row and every tournament, records the registrations sent down
 * per tournament, builds the payload in the same transaction.
 */
export async function checkoutEventTx(
  tx: Tx,
  args: { eventId: string; userId: string; device: string; now?: Date },
): Promise<EventCheckoutOutcome> {
  const tournaments = await tx.tournament.findMany({ where: { eventId: args.eventId }, select: { id: true }, orderBy: { id: "asc" } });
  await lockTournamentRows(tx, tournaments.map((t) => t.id));
  await lockEventRow(tx, args.eventId);
  const event = await tx.event.findUniqueOrThrow({
    where: { id: args.eventId },
    select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
  });
  if (event.checkedOutAt) {
    const holder = event.checkedOutById ? await tx.user.findUnique({ where: { id: event.checkedOutById }, select: { name: true } }) : null;
    return {
      kind: "refuse",
      refusal: {
        code: "ALREADY_CHECKED_OUT",
        status: 409,
        params: { holder: holder?.name ?? "?", device: event.checkedOutDevice ?? "?", since: event.checkedOutAt.toISOString() },
      },
    };
  }
  const rows = await tx.tournament.findMany({
    where: { eventId: args.eventId },
    select: { id: true, name: true, checkedOutAt: true, syncRevision: true, syncState: true },
    orderBy: { id: "asc" },
  });
  const held = rows.find((r) => r.checkedOutAt !== null);
  if (held) return { kind: "refuse", refusal: { code: "EVENT_TOURNAMENT_CHECKED_OUT", status: 409, params: { tournament: held.name } } };
  const running = await tx.onlineGame.count({ where: { tournamentId: { in: rows.map((r) => r.id) }, status: { in: ["ACTIVE", "PAUSED"] } } });
  if (running > 0) return { kind: "refuse", refusal: { code: "CHECKOUT_ONLINE_GAMES_RUNNING", status: 409, params: { count: running } } };

  const now = args.now ?? new Date();
  const device = args.device.slice(0, DEVICE_LABEL_MAX);
  for (const r of rows) {
    const [regs, teamRegs] = await Promise.all([
      tx.registration.findMany({ where: { tournamentId: r.id }, select: { id: true } }),
      tx.teamRegistration.findMany({ where: { tournamentId: r.id }, select: { id: true } }),
    ]);
    await tx.tournament.update({
      where: { id: r.id },
      data: {
        checkedOutAt: now,
        checkedOutById: args.userId,
        checkedOutDevice: device,
        syncRevision: r.syncRevision + 1,
        syncState: serializeSyncState({
          ...parseSyncState(r.syncState),
          registrationIds: regs.map((x) => x.id),
          teamRegistrationIds: teamRegs.map((x) => x.id),
          release: null,
          eventId: args.eventId,
        }),
      },
    });
  }
  const syncRevision = event.syncRevision + 1;
  await tx.event.update({
    where: { id: args.eventId },
    data: {
      checkedOutAt: now,
      checkedOutById: args.userId,
      checkedOutDevice: device,
      syncRevision,
      syncState: JSON.stringify({ ...parseEventSyncState(event.syncState), release: null }),
    },
  });
  // Team leagues, Phase 4: each division in league mode takes its teams'
  // squad lists along as read-only snapshots (the binary keeps no season rows).
  for (const t of await tx.tournament.findMany({ where: { eventId: args.eventId, leagueLineups: true }, select: { id: true } })) {
    await refreshSquadSnapshots(tx, t.id, now);
  }
  const payload = await buildEventPayload(args.eventId, tx);
  if (!payload) throw new Error(`[offline-sync] event ${args.eventId} vanished during its checkout`);
  return { kind: "checkedOut", payload, syncRevision };
}

export interface EventPushArgs {
  eventId: string;
  payload: EventSyncPayload | null;
  userId: string;
  pushId: string;
  baseRevision: number;
  client: ClientVersion;
  release: boolean;
  now?: Date;
}

type AppliedTournament = Extract<PushOutcome, { kind: "applied" }> & { tournamentId: string };

export type EventPushOutcome =
  | { kind: "applied"; answer: EventPushAnswer; applied: AppliedTournament[]; tournamentIds: string[] }
  | { kind: "replay"; answer: EventPushAnswer }
  | { kind: "refuse"; refusal: SyncRefusal };

async function replayEventAnswer(tx: Pick<Tx, "registration" | "teamRegistration">, stored: StoredEventAnswer): Promise<EventPushAnswer> {
  const tournaments: EventPushAnswer["tournaments"] = {};
  for (const [tid, ids] of Object.entries(stored.tournaments)) {
    const a = await replayPushAnswer(tx, { syncRevision: stored.syncRevision, checkedIn: stored.checkedIn, ...ids });
    tournaments[tid] = { registrations: a.registrations, teamRegistrations: a.teamRegistrations };
  }
  return { syncRevision: stored.syncRevision, checkedIn: stored.checkedIn, tournaments };
}

/**
 * Push (or check in) the whole event in one transaction: the event's
 * revision decides (`planPush` on the Event row), every tournament of the
 * event online must be in the payload, a tournament of the payload that the
 * server does not know is created with its ids inside the event (already
 * checked out with it), every other one goes through the push writer.
 */
export async function runEventPush(client: PrismaClient, args: EventPushArgs): Promise<EventPushOutcome> {
  const server = await readSyncVersion(client);
  return rerunOnRoundSetChange((finalAttempt) =>
    client.$transaction(async (tx): Promise<EventPushOutcome | typeof RERUN> => {
      const existing = await tx.tournament.findMany({ where: { eventId: args.eventId }, select: { id: true }, orderBy: { id: "asc" } });
      const changed = await lockEventWide(tx, args.eventId, existing.map((t) => t.id));
      if (changed && !finalAttempt) return RERUN;
      const event = await tx.event.findUnique({
        where: { id: args.eventId },
        select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
      });
      if (!event) return { kind: "refuse", refusal: { code: "NOT_CHECKED_OUT", status: 409 } };
      const state = parseEventSyncState(event.syncState);
      const decision = planPush(
        {
          ...event,
          syncState: { lastPush: null, registrationIds: [], teamRegistrationIds: [], release: state.release },
        },
        { userId: args.userId, pushId: args.pushId, baseRevision: args.baseRevision, client: args.client },
        server,
      );
      if (state.lastPush && state.lastPush.pushId === args.pushId && state.lastPush.userId === args.userId) {
        return { kind: "replay", answer: await replayEventAnswer(tx, state.lastPush.answer) };
      }
      if (decision.kind === "refuse") return decision;
      const now = args.now ?? new Date();
      const answer: EventPushAnswer = { syncRevision: event.syncRevision + 1, checkedIn: args.release, tournaments: {} };
      const applied: AppliedTournament[] = [];
      const touched: string[] = [];
      const base = { userId: args.userId, pushId: args.pushId, baseRevision: args.baseRevision, client: args.client, release: args.release, now };

      if (args.payload) {
        if (args.payload.event.id !== args.eventId) return { kind: "refuse", refusal: { code: "SYNC_PAYLOAD_OTHER_EVENT", status: 409 } };
        const pushedIds = new Set(args.payload.tournaments.map((t) => (t.tournament as Rec).id as string));
        const missing = existing.find((t) => !pushedIds.has(t.id));
        if (missing) return { kind: "refuse", refusal: { code: "SYNC_EVENT_TOURNAMENT_MISSING", status: 409, params: { tournamentId: missing.id } } };
        const existingIds = new Set(existing.map((t) => t.id));
        for (const p of [...args.payload.tournaments].sort((a, b) => ((a.tournament as Rec).id as string).localeCompare((b.tournament as Rec).id as string))) {
          const tid = (p.tournament as Rec).id as string;
          if (existingIds.has(tid)) {
            const out = await applyEventTournamentPushTx(tx, { ...base, tournamentId: tid, payload: p, eventId: args.eventId });
            if (out.kind === "refuse") return out;
            applied.push({ ...out, tournamentId: tid });
            answer.tournaments[tid] = { registrations: out.answer.registrations, teamRegistrations: out.answer.teamRegistrations };
          } else {
            // A tournament made on the laptop inside the event: new online, with its ids.
            if (await tx.tournament.findUnique({ where: { id: tid }, select: { id: true } })) {
              return { kind: "refuse", refusal: { code: "SYNC_PAYLOAD_OTHER_EVENT", status: 409, params: { tournamentId: tid } } };
            }
            // Every id of a tournament made on the laptop is created here: record-id shaped, no stored slug (finding 70).
            const problem = await clientIdProblem(tx, null, p as unknown as Rec);
            if (problem) return { kind: "refuse", refusal: clientIdRefusal(problem) };
            const model = await foreignIdCollision(tx, tid, p as unknown as Rec);
            if (model) return { kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model } } };
            try {
              await importSyncPayloadTx(tx, p, {
                createdById: args.userId,
                eventId: args.eventId,
                extra: args.release
                  ? { syncRevision: 1, lastPushAt: now }
                  : {
                      checkedOutAt: event.checkedOutAt ?? now,
                      checkedOutById: args.userId,
                      checkedOutDevice: event.checkedOutDevice,
                      syncRevision: 1,
                      lastPushAt: now,
                      syncState: serializeSyncState({ lastPush: null, registrationIds: [], teamRegistrationIds: [], release: null, eventId: args.eventId }),
                    },
              });
            } catch (err) {
              if (err instanceof SyncImportConflictError) return { kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model: "tournament" } } };
              throw err;
            }
            answer.tournaments[tid] = { registrations: [], teamRegistrations: [] };
          }
          touched.push(tid);
        }
        await tx.event.update({ where: { id: args.eventId }, data: eventColumns(args.payload.event) });
      } else {
        if (!args.release) return { kind: "refuse", refusal: { code: "SYNC_EVENT_TOURNAMENT_MISSING", status: 409 } };
        // Check in without changes: every tournament released, nothing rewritten.
        for (const t of existing) {
          const row = await tx.tournament.findUniqueOrThrow({ where: { id: t.id }, select: { syncState: true } });
          const { eventId: _e, ...rest } = parseSyncState(row.syncState);
          void _e;
          await tx.tournament.update({ where: { id: t.id }, data: { ...RELEASE, lastPushAt: now, syncState: serializeSyncState(rest) } });
          answer.tournaments[t.id] = { registrations: [], teamRegistrations: [] };
        }
      }
      if (args.release && args.payload) {
        // The push writer released each tournament; drop their event marker.
        for (const tid of touched) {
          const row = await tx.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncState: true } });
          const { eventId: _e, ...rest } = parseSyncState(row.syncState);
          void _e;
          await tx.tournament.update({ where: { id: tid }, data: { ...RELEASE, syncState: serializeSyncState(rest) } });
        }
      }
      const stored: StoredEventAnswer = {
        syncRevision: answer.syncRevision,
        checkedIn: answer.checkedIn,
        tournaments: Object.fromEntries(
          Object.entries(answer.tournaments).map(([tid, a]) => [
            tid,
            {
              registrationIds: a.registrations.map((r) => r.id as string),
              teamRegistrationIds: a.teamRegistrations.map((r) => r.id as string),
            },
          ]),
        ),
      };
      await tx.event.update({
        where: { id: args.eventId },
        data: {
          syncRevision: answer.syncRevision,
          lastPushAt: now,
          syncState: JSON.stringify({ lastPush: { pushId: args.pushId, userId: args.userId, answer: stored }, release: null } satisfies EventSyncState),
          ...(args.release ? RELEASE : {}),
        },
      });
      return { kind: "applied", answer, applied, tournamentIds: touched.length ? touched : existing.map((t) => t.id) };
    }, TOURNAMENT_WRITE_TX),
  );
}

export type EventReleaseOutcome =
  | { kind: "released"; holderId: string | null; syncRevision: number }
  | { kind: "refuse"; refusal: SyncRefusal };

/** Break-glass for an event (a lost laptop): every lock goes, the revision moves on. */
export async function releaseEventCheckoutTx(
  tx: Tx,
  args: { eventId: string; byId: string; reason: string; now?: Date },
): Promise<EventReleaseOutcome> {
  const tournaments = await tx.tournament.findMany({ where: { eventId: args.eventId }, select: { id: true }, orderBy: { id: "asc" } });
  await lockTournamentRows(tx, tournaments.map((t) => t.id));
  await lockEventRow(tx, args.eventId);
  const event = await tx.event.findUniqueOrThrow({
    where: { id: args.eventId },
    select: { checkedOutAt: true, checkedOutById: true, syncRevision: true, syncState: true },
  });
  if (!event.checkedOutAt) return { kind: "refuse", refusal: { code: "NOT_CHECKED_OUT", status: 409 } };
  const at = (args.now ?? new Date()).toISOString();
  const release = { byId: args.byId, at, reason: args.reason };
  const rows = await tx.tournament.findMany({ where: { eventId: args.eventId }, select: { id: true, syncRevision: true, syncState: true } });
  for (const r of rows) {
    const { eventId: _e, ...rest } = parseSyncState(r.syncState);
    void _e;
    await tx.tournament.update({
      where: { id: r.id },
      data: { ...RELEASE, syncRevision: r.syncRevision + 1, syncState: serializeSyncState({ ...rest, release }) },
    });
  }
  const syncRevision = event.syncRevision + 1;
  await tx.event.update({
    where: { id: args.eventId },
    data: { ...RELEASE, syncRevision, syncState: JSON.stringify({ ...parseEventSyncState(event.syncState), release }) },
  });
  return { kind: "released", holderId: event.checkedOutById, syncRevision };
}

/** The event's lock state (same shape as a tournament's status). */
export async function readEventCheckoutStatus(client: Pick<Tx, "event" | "user">, eventId: string) {
  const row = await client.event.findUnique({
    where: { id: eventId },
    select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, lastPushAt: true },
  });
  if (!row) return null;
  const holder = row.checkedOutById ? await client.user.findUnique({ where: { id: row.checkedOutById }, select: { id: true, name: true } }) : null;
  return {
    checkedOut: row.checkedOutAt !== null,
    holder: row.checkedOutById ? { id: row.checkedOutById, name: holder?.name ?? null } : null,
    device: row.checkedOutDevice,
    since: row.checkedOutAt?.toISOString() ?? null,
    lastPushAt: row.lastPushAt?.toISOString() ?? null,
    syncRevision: row.syncRevision,
  };
}
