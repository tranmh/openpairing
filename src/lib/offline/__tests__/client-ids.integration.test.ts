/**
 * Finding 70 (docs/plans/offline-single-binary.md): every id a client makes
 * the SERVER create must be record-id shaped ("c" + 24, `RECORD_ID_RE`, the
 * shape the public slug rule refuses), and a new tournament's id must not
 * equal a stored public slug — otherwise an uploaded tournament could take
 * another tournament's (or event's) public URL in the `publicSlug OR id`
 * lookups. Ids that already exist as the tournament's own rows (a tournament
 * that came down from the server with a legacy id shape) still push.
 *
 * Covered: the upload route (`POST /api/offline/tournaments`), the single
 * push (`runPush`) and the event push (`runEventPush`, a tournament made on
 * the laptop inside the event). Each refusal has a stable code and leaves the
 * database as it was.
 *
 * Runs only under `npm run test:integration` (DATABASE_URL = a throwaway
 * database with the migrations applied).
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const session = { user: { id: "", role: "ADMIN" } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.user.id ? { ...session, expires: "2099-01-01" } : null)) }));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn, updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => key === "offline.syncEnabled"),
}));

import type { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { newRowId } from "@/lib/row-id";
import { checkoutTx } from "../checkout";
import { buildEventPayload, checkoutEventTx, runEventPush, type EventSyncPayload } from "../event-sync";
import { importSyncPayloadTx } from "../import-sync";
import { runPush } from "../push-apply";
import { buildSyncPayload, overTheWire, payloadIds, readSyncVersion, type SyncPayload, type SyncVersion } from "../sync-payload";
import { callRoute, inProcessDriver } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-sync-ids-${Date.now()}`;
const TAG = RUN.replace(/[^a-z0-9]/g, "").slice(-10);
const driver = inProcessDriver();
const createdTournaments: string[] = [];
const createdEvents: string[] = [];
let version: SyncVersion;

type Rec = Record<string, unknown>;

/** A 20+ character slug without a hyphen: well formed for the slug rule, and the old payload id pattern accepted it. */
const hyphenlessSlug = (n: number) => `shadow${TAG}${n}`.padEnd(22, "x");
/** A legacy id shape (not "c" + 24) the server may hold from before. */
const legacyId = (n: number) => `legacy${TAG}${n}`.padEnd(24, "q");

/** The payload with every id replaced by a fresh record id, `overrides[oldId]` where given. */
function rekey(payload: SyncPayload, overrides: Record<string, string> = {}): SyncPayload {
  const ids = [((payload.tournament as Rec).id as string), ...Object.values(payloadIds(payload as unknown as Rec)).flat()];
  let text = JSON.stringify(payload);
  for (const id of ids) text = text.split(id).join(overrides[id] ?? newRowId());
  return JSON.parse(text) as SyncPayload;
}

async function seededSwiss(): Promise<string> {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
  createdTournaments.push(t.id);
  await driver.addPlayersBulk(t.id, generatePlayers(6, { withEmails: true }));
  return t.id;
}

async function json(res: Response): Promise<Rec> {
  const text = await res.text();
  return text ? (JSON.parse(text) as Rec) : {};
}

const upload = (payload: unknown) =>
  callRoute("POST", "http://localhost/api/offline/tournaments", { payload, device: "laptop", newIds: false, client: version });

/** This run's rows only (other integration files write the same database in parallel). */
async function counts() {
  const mine = { createdById: session.user.id };
  const [tournaments, players, events] = await Promise.all([
    db.tournament.count({ where: mine }),
    db.player.count({ where: { tournament: mine } }),
    db.event.count({ where: mine }),
  ]);
  return { tournaments, players, events };
}

describe.skipIf(!haveDb)("finding 70 — ids a client makes the server create", () => {
  let template: SyncPayload;

  beforeAll(async () => {
    session.user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Ids Owner", role: "ADMIN" } })).id;
    version = await readSyncVersion(db);
    template = overTheWire((await buildSyncPayload(await seededSwiss()))!);
  }, 120_000);

  afterAll(async () => {
    const { deleteTournamentChildren } = await import("@/lib/backup-restore");
    const extra = await db.tournament.findMany({ where: { createdById: session.user.id }, select: { id: true } });
    for (const id of new Set([...createdTournaments, ...extra.map((t) => t.id)])) {
      await db
        .$transaction(async (tx) => {
          await deleteTournamentChildren(tx, id);
          await tx.tournamentBackup.deleteMany({ where: { tournamentId: id } });
          await tx.tournamentAuditEvent.deleteMany({ where: { tournamentId: id } });
          await tx.tournament.delete({ where: { id } });
        })
        .catch(() => {});
    }
    await db.event.deleteMany({ where: { id: { in: createdEvents } } }).catch(() => {});
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });

  test("upload: a record-id shaped payload is accepted (control)", async () => {
    const res = await upload(rekey(template));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  });

  test("upload: a tournament id equal to another tournament's hyphen-less slug → 400 SYNC_ID_NOT_RECORD_ID, nothing written", async () => {
    const victim = await seededSwiss();
    const slug = hyphenlessSlug(1);
    await db.tournament.update({ where: { id: victim }, data: { publicSlug: slug } });
    const before = await counts();
    const res = await upload(rekey(template, { [(template.tournament as Rec).id as string]: slug }));
    const body = await json(res);
    expect(res.status).toBe(400);
    expect(body.code).toBe("SYNC_ID_NOT_RECORD_ID");
    expect(await counts()).toEqual(before);
    // The public URL still resolves to the victim alone.
    expect(await db.tournament.findMany({ where: { OR: [{ publicSlug: slug }, { id: slug }] }, select: { id: true } })).toEqual([{ id: victim }]);
  });

  test("upload: a tournament id equal to a stored legacy (id-shaped) slug of a tournament or an event → 409 SYNC_ID_COLLISION, nothing written", async () => {
    const victim = await seededSwiss();
    const tSlug = newRowId();
    await db.tournament.update({ where: { id: victim }, data: { publicSlug: tSlug } });
    const eSlug = newRowId();
    const ev = await db.event.create({ data: { name: `${RUN} slug event`, publicSlug: eSlug, createdById: session.user.id } });
    createdEvents.push(ev.id);
    for (const slug of [tSlug, eSlug]) {
      const before = await counts();
      const res = await upload(rekey(template, { [(template.tournament as Rec).id as string]: slug }));
      const body = await json(res);
      expect(res.status, slug).toBe(409);
      expect(body.code).toBe("SYNC_ID_COLLISION");
      expect(await counts()).toEqual(before);
    }
  });

  test("upload: a child row id that is not record-id shaped (slug-shaped, legacy) → 400 SYNC_ID_NOT_RECORD_ID, nothing written", async () => {
    const playerId = (template.players as Rec[])[0].id as string;
    for (const bad of [hyphenlessSlug(2), legacyId(1)]) {
      const before = await counts();
      const res = await upload(rekey(template, { [playerId]: bad }));
      const body = await json(res);
      expect(res.status, bad).toBe(400);
      expect(body.code).toBe("SYNC_ID_NOT_RECORD_ID");
      expect(await counts()).toEqual(before);
    }
  });

  test("upload: a too-short, uppercase or path-like id → 400 (payload schema), nothing written", async () => {
    const tid = (template.tournament as Rec).id as string;
    const playerId = (template.players as Rec[])[0].id as string;
    const bads = ["cshort", newRowId().toUpperCase(), "c../../../etc/passwdxxxxxxx", "c%2f..%2fadminxxxxxxxxxxx", "c/public/tournaments/xxxxx"];
    for (const bad of bads) {
      for (const which of [tid, playerId]) {
        const before = await counts();
        const res = await upload(rekey(template, { [which]: bad }));
        expect(res.status, `${which === tid ? "tournament" : "player"} ${bad}`).toBe(400);
        expect(await counts()).toEqual(before);
      }
    }
  });

  test("push: a tournament that came down with legacy ids pushes back; a NEW row with a legacy / slug-shaped id is refused", async () => {
    // A tournament the server holds with legacy-shaped ids (imported as such; the import keeps ids).
    const legacyTournamentId = legacyId(9);
    const playerIds = (template.players as Rec[]).map((p) => p.id as string);
    const legacyPayload = rekey(template, {
      [(template.tournament as Rec).id as string]: legacyTournamentId,
      [playerIds[0]]: legacyId(10),
    });
    await db.$transaction((tx) => importSyncPayloadTx(tx, legacyPayload, { createdById: session.user.id }));
    createdTournaments.push(legacyTournamentId);
    const out = await db.$transaction((tx) => checkoutTx(tx, { tournamentId: legacyTournamentId, userId: session.user.id, device: "laptop" }));
    if (out.kind !== "checkedOut") throw new Error(JSON.stringify(out));
    const down = overTheWire(out.payload) as SyncPayload;
    let revision = out.syncRevision;

    // Pushed back unchanged (existing legacy ids): accepted.
    const ok = await runPush(db as PrismaClient, {
      tournamentId: legacyTournamentId, payload: down, userId: session.user.id, pushId: `p-${newRowId()}`, baseRevision: revision, client: version, release: false,
    });
    expect(ok.kind, JSON.stringify(ok)).toBe("applied");
    if (ok.kind === "applied") revision = ok.answer.syncRevision;

    // A new player with a slug-shaped / legacy id: refused, nothing written.
    for (const bad of [hyphenlessSlug(3), legacyId(11)]) {
      const withNew = structuredClone(down);
      (withNew.players as Rec[]).push({ ...(withNew.players as Rec[])[1], id: bad, startingRank: 99, name: "New, Player" });
      const before = await db.player.count({ where: { tournamentId: legacyTournamentId } });
      const refused = await runPush(db as PrismaClient, {
        tournamentId: legacyTournamentId, payload: withNew, userId: session.user.id, pushId: `p-${newRowId()}`, baseRevision: revision, client: version, release: false,
      });
      expect(refused.kind).toBe("refuse");
      if (refused.kind === "refuse") {
        expect(refused.refusal.code).toBe("SYNC_ID_NOT_RECORD_ID");
        expect(refused.refusal.status).toBe(400);
      }
      expect(await db.player.count({ where: { tournamentId: legacyTournamentId } })).toBe(before);
      expect(await db.player.findUnique({ where: { id: bad } })).toBeNull();
    }

    // A new player with a record id: accepted.
    const withGood = structuredClone(down);
    (withGood.players as Rec[]).push({ ...(withGood.players as Rec[])[1], id: newRowId(), startingRank: 99, name: "New, Player" });
    const good = await runPush(db as PrismaClient, {
      tournamentId: legacyTournamentId, payload: withGood, userId: session.user.id, pushId: `p-${newRowId()}`, baseRevision: revision, client: version, release: false,
    });
    expect(good.kind, JSON.stringify(good)).toBe("applied");
  });

  test("event push: a tournament made inside the event with a slug-shaped id or a stored slug → refused, nothing written", async () => {
    const ev = await db.event.create({ data: { name: `${RUN} event`, publicSlug: `${RUN}-event`, createdById: session.user.id } });
    createdEvents.push(ev.id);
    const member = await seededSwiss();
    await db.tournament.update({ where: { id: member }, data: { eventId: ev.id } });
    const out = await db.$transaction((tx) => checkoutEventTx(tx, { eventId: ev.id, userId: session.user.id, device: "laptop" }));
    if (out.kind !== "checkedOut") throw new Error(JSON.stringify(out));
    const base = overTheWire((await buildEventPayload(ev.id, db))!) as EventSyncPayload;

    const victim = await seededSwiss();
    const legacySlug = newRowId();
    await db.tournament.update({ where: { id: victim }, data: { publicSlug: legacySlug } });

    for (const [newId, code] of [
      [hyphenlessSlug(4), "SYNC_ID_NOT_RECORD_ID"],
      [legacySlug, "SYNC_ID_COLLISION"],
    ] as const) {
      const fresh = rekey(template, { [(template.tournament as Rec).id as string]: newId });
      const payload: EventSyncPayload = { ...base, tournaments: [...base.tournaments, fresh] };
      const before = await counts();
      const res = await runEventPush(db as PrismaClient, {
        eventId: ev.id, payload, userId: session.user.id, pushId: `p-${newRowId()}`, baseRevision: out.syncRevision, client: version, release: false,
      });
      expect(res.kind, newId).toBe("refuse");
      if (res.kind === "refuse") expect(res.refusal.code).toBe(code);
      expect(await counts()).toEqual(before);
      expect(await db.tournament.count({ where: { eventId: ev.id } })).toBe(1);
    }

    // Control: a record id goes up with the event push.
    const fresh = rekey(template);
    const ok = await runEventPush(db as PrismaClient, {
      eventId: ev.id, payload: { ...base, tournaments: [...base.tournaments, fresh] }, userId: session.user.id, pushId: `p-${newRowId()}`, baseRevision: out.syncRevision, client: version, release: false,
    });
    expect(ok.kind, JSON.stringify(ok)).toBe("applied");
    createdTournaments.push((fresh.tournament as Rec).id as string);
  });
});
