/**
 * The checkout lock beyond the tournament's own routes, on real PostgreSQL
 * (docs/plans/offline-single-binary.md, findings 53 and 56):
 *
 * (a) tournament DELETE and event DELETE while checked out → refused, nothing
 *     written;
 * (b) the holder's account deleted while the checkout is open → the lock
 *     stays (no foreign key), guard / status / banner read an unknown holder,
 *     nobody can push, the owner releases;
 * (c) a collaborator holding the checkout downgraded or removed → the next
 *     push is refused SYNC_NOT_ALLOWED (403, explained), the owner releases;
 * (d) the public slug cannot be changed online during a checkout (admin
 *     included), and a push never changes it (server-kept); a claim made
 *     online during the checkout (Player.userId) survives the push;
 * (e) a copy / test copy of a checked-out tournament: made, not checked out,
 *     the original stays locked;
 * (f) images: rows uploaded online during the checkout survive the push
 *     (server-only); the arbiter's image routes wait;
 * (g) a player move with only one side checked out: refused, both directions;
 * finding 56 (4): the setting switched off with a checkout open — no new
 *     checkout, but push / check-in / release / status of the open one work;
 * finding 56 (5): the open checkouts list.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set to a
 * throwaway database with the migrations applied.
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
const syncSetting = { on: true };
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => (key === "offline.syncEnabled" ? syncSetting.on : false)),
}));

import { db } from "@/lib/db";
import { newRowId } from "@/lib/row-id";
import { listOpenCheckouts } from "../checkout";
import { readSyncVersion, type SyncVersion } from "../sync-payload";
import { callRoute, inProcessDriver, resolveRoute } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-sync-cover-${Date.now()}`;
const driver = inProcessDriver();
const created: string[] = [];
const events: string[] = [];
let ownerId = "";
let version: SyncVersion;

type Rec = Record<string, unknown>;

async function json(res: Response): Promise<Rec> {
  const text = await res.text();
  return text ? (JSON.parse(text) as Rec) : {};
}

async function as<T>(userId: string, role: string, fn: () => Promise<T>): Promise<T> {
  const before = { ...session.user };
  session.user.id = userId;
  session.user.role = role;
  try {
    return await fn();
  } finally {
    session.user.id = before.id;
    session.user.role = before.role;
  }
}

const offline = (method: string, tid: string, sub: string, body?: unknown) =>
  callRoute(method, `http://localhost/api/tournaments/${tid}/offline/${sub}`, body);

async function user(suffix: string, role: string, name: string) {
  return (await db.user.create({ data: { email: `${RUN}-${suffix}@example.invalid`, name, role: role as never } })).id;
}

/** A published Swiss of six players with round 1 paired, owned by the session user. */
async function swiss(): Promise<{ tid: string; slug: string }> {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
  created.push(t.id);
  await driver.addPlayersBulk(t.id, generatePlayers(6, { withEmails: true }));
  expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(201);
  const row = await db.tournament.update({ where: { id: t.id }, data: { visibility: "PUBLISHED" }, select: { publicSlug: true } });
  return { tid: t.id, slug: row.publicSlug };
}

async function checkout(tid: string, device = "Venue laptop"): Promise<{ payload: Rec; syncRevision: number }> {
  const res = await offline("POST", tid, "checkout", { device, client: version });
  const body = await json(res);
  expect(res.status, JSON.stringify(body)).toBe(200);
  return body as { payload: Rec; syncRevision: number };
}

const lockOf = (tid: string) =>
  db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { checkedOutAt: true, checkedOutById: true, syncRevision: true } });

describe.skipIf(!haveDb)("the checkout lock beyond the tournament routes (real PostgreSQL)", () => {
  // Finding 77: the cold start (the pool's first connection, the transform and
  // import of every route module the tests call) happens here under its own
  // generous hook timeout, so a test's own timeout measures the test.
  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;
    const warm = [
      "/api/tournaments", "/api/tournaments/x", "/api/tournaments/x/players/bulk", "/api/tournaments/x/rounds",
      "/api/tournaments/x/offline/checkout", "/api/tournaments/x/offline/status", "/api/tournaments/x/offline/checkin",
      "/api/tournaments/x/offline/push", "/api/tournaments/x/players/move", "/api/tournaments/x/copy",
      "/api/tournaments/x/images/y", "/api/events/x", "/api/admin/users/x",
    ];
    await Promise.all(warm.map((p) => import(/* @vite-ignore */ resolveRoute(p).file)));
    await import("@/lib/backup-restore");
    ownerId = await user("owner", "ARBITER", "Owner Otto");
    session.user.id = ownerId;
    session.user.role = "ARBITER";
    version = await readSyncVersion(db);
  }, 240_000);

  afterAll(async () => {
    const { deleteTournamentChildren } = await import("@/lib/backup-restore");
    const copies = await db.tournament.findMany({ where: { testCopyOfId: { in: created } }, select: { id: true } });
    const named = await db.tournament.findMany({ where: { name: { startsWith: RUN } }, select: { id: true } });
    for (const id of [...copies.map((c) => c.id), ...named.map((c) => c.id), ...created]) {
      await db
        .$transaction(async (tx) => {
          await deleteTournamentChildren(tx, id);
          await tx.tournamentBackup.deleteMany({ where: { tournamentId: id } });
          await tx.tournamentAuditEvent.deleteMany({ where: { tournamentId: id } });
          await tx.tournamentCollaborator.deleteMany({ where: { tournamentId: id } });
          await tx.tournament.delete({ where: { id } });
        })
        .catch(() => {});
    }
    await db.event.deleteMany({ where: { id: { in: events } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });

  test("(a) tournament DELETE and event DELETE are refused while checked out; nothing is written", async () => {
    const { tid, slug } = await swiss();
    const event = await db.event.create({ data: { name: `${RUN} event`, publicSlug: `${RUN}-ev`, createdById: ownerId } });
    events.push(event.id);
    await db.tournament.update({ where: { id: tid }, data: { eventId: event.id } });
    await checkout(tid);

    const del = await callRoute("DELETE", `http://localhost/api/tournaments/${tid}?confirmSlug=${slug}`);
    const delBody = await json(del);
    expect(del.status, JSON.stringify(delBody)).toBe(409);
    expect(delBody.code).toBe("TOURNAMENT_CHECKED_OUT");

    const evDel = await callRoute("DELETE", `http://localhost/api/events/${event.id}`);
    const evBody = await json(evDel);
    expect(evDel.status, JSON.stringify(evBody)).toBe(409);
    expect(evBody.code).toBe("TOURNAMENT_CHECKED_OUT");
    expect((evBody.block as Rec).overridable).toBe(false);

    // Nothing written: the tournament, its event link and the event exist.
    expect(await db.tournament.findUnique({ where: { id: tid }, select: { eventId: true } })).toEqual({ eventId: event.id });
    expect(await db.event.findUnique({ where: { id: event.id }, select: { id: true } })).toEqual({ id: event.id });

    // After the release both work again (the event delete detaches, the tournament stays).
    expect((await offline("DELETE", tid, "checkout", { reason: "done" })).status).toBe(200);
    expect((await callRoute("DELETE", `http://localhost/api/events/${event.id}`)).status).toBe(200);
    expect(await db.tournament.findUnique({ where: { id: tid }, select: { eventId: true } })).toEqual({ eventId: null });
  });

  test("(b) the holder's account deleted: the lock stays, the holder reads unknown, nobody pushes, the owner releases", async () => {
    const { tid } = await swiss();
    const holder = await user("holder-b", "ARBITER", "Holder Hanna");
    await db.tournamentCollaborator.create({ data: { tournamentId: tid, userId: holder, permission: "FULL" } });
    const out = await as(holder, "ARBITER", () => checkout(tid, "Hanna's laptop"));

    // An admin deletes the holder's account (allowed: not an owner of tournaments).
    const admin = await user("admin-b", "ADMIN", "Admin Anna");
    const res = await as(admin, "ADMIN", () => callRoute("DELETE", `http://localhost/api/admin/users/${holder}`));
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);

    // The lock stays with the dangling id; status and the guard name nobody.
    expect(await lockOf(tid)).toMatchObject({ checkedOutById: holder });
    const status = await json(await offline("GET", tid, "status"));
    expect(status).toMatchObject({ checkedOut: true, holder: { id: holder, name: null }, device: "Hanna's laptop" });
    const edit = await json(await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { name: "x" }).then((r) => new Response(JSON.stringify(r.body))));
    expect(edit.code).toBe("TOURNAMENT_CHECKED_OUT");
    expect(((edit.checkedOut as Rec) ?? {}).holder).toBe("?");
    const [row] = (await listOpenCheckouts(db)).filter((r) => r.tournamentId === tid);
    expect(row.holder).toEqual({ id: holder, name: null });

    // A push in the deleted account's name cannot authenticate any more.
    const push = await as(holder, "ARBITER", () =>
      offline("POST", tid, "push", { payload: out.payload, baseRevision: out.syncRevision, pushId: `b-${newRowId()}`, client: version }),
    );
    expect([401, 403]).toContain(push.status);

    // The owner releases.
    const release = await offline("DELETE", tid, "checkout", { reason: "holder left the club" });
    expect(release.status).toBe(200);
    expect((await lockOf(tid)).checkedOutAt).toBeNull();
  });

  test("(c) a collaborator holding the checkout downgraded, then removed: push refused SYNC_NOT_ALLOWED; the owner releases", async () => {
    const { tid } = await swiss();
    const holder = await user("holder-c", "ARBITER", "Holder Carl");
    const collab = await db.tournamentCollaborator.create({ data: { tournamentId: tid, userId: holder, permission: "FULL" } });
    const out = await as(holder, "ARBITER", () => checkout(tid, "Carl's laptop"));
    const pushBody = () => ({ payload: out.payload, baseRevision: out.syncRevision, pushId: `c-${newRowId()}`, client: version });

    await db.tournamentCollaborator.update({ where: { id: collab.id }, data: { permission: "OPERATIONS" } });
    const downgraded = await as(holder, "ARBITER", () => offline("POST", tid, "push", pushBody()));
    const dBody = await json(downgraded);
    expect(downgraded.status, JSON.stringify(dBody)).toBe(403);
    expect(dBody.code).toBe("SYNC_NOT_ALLOWED");
    expect(String(dBody.error)).toMatch(/SYNC_NOT_ALLOWED/); // the explained text (offlineSync.errors.SYNC_NOT_ALLOWED: "… the owner or an administrator can release the checkout")

    await db.tournamentCollaborator.delete({ where: { id: collab.id } });
    const removed = await as(holder, "ARBITER", () => offline("POST", tid, "checkin", pushBody()));
    expect(removed.status).toBe(403);
    expect((await json(removed)).code).toBe("SYNC_NOT_ALLOWED");
    expect((await lockOf(tid)).syncRevision).toBe(out.syncRevision);

    expect((await offline("DELETE", tid, "checkout", { reason: "collaborator removed" })).status).toBe(200);
  });

  test("(d) the public slug: no online route changes it during a checkout, a push never does; a claim made online survives the push", async () => {
    const { tid, slug } = await swiss();
    const out = await checkout(tid);
    const admin = await user("admin-d", "SUPER_ADMIN", "Admin Dora");
    const put = await as(admin, "SUPER_ADMIN", () =>
      callRoute("PUT", `http://localhost/api/tournaments/${tid}`, { publicSlug: `${RUN}-renamed` }),
    );
    expect(put.status).toBe(409);

    // A player claims their profile online meanwhile (server-kept column).
    const claimer = await user("claimer-d", "PLAYER", "Player Paul");
    const [p] = await driver.getPlayers(tid);
    await db.player.update({ where: { id: p.id }, data: { userId: claimer } });

    // The laptop's payload carries another slug and no claim.
    const payload = structuredClone(out.payload) as Rec;
    (payload.tournament as Rec).publicSlug = `${RUN}-laptop-slug`;
    const res = await offline("POST", tid, "push", { payload, baseRevision: out.syncRevision, pushId: `d-${newRowId()}`, client: version });
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    expect(await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { publicSlug: true } })).toEqual({ publicSlug: slug });
    expect(await db.player.findUniqueOrThrow({ where: { id: p.id }, select: { userId: true } })).toEqual({ userId: claimer });
    expect((await offline("DELETE", tid, "checkout", { reason: "done" })).status).toBe(200);
  });

  test("(e) a test copy of a checked-out tournament is made, is not checked out; the original stays locked", async () => {
    const { tid } = await swiss();
    await checkout(tid);
    const before = await lockOf(tid);
    const res = await callRoute("POST", `http://localhost/api/tournaments/${tid}/copy`, { test: true, withRounds: true });
    const body = await json(res);
    expect(res.status, JSON.stringify(body)).toBeLessThan(300);
    const copyId = String(body.id ?? (body.tournament as Rec | undefined)?.id);
    created.push(copyId);
    expect((await lockOf(copyId)).checkedOutAt).toBeNull();
    expect((await lockOf(copyId)).syncRevision).toBe(0);
    expect(await lockOf(tid)).toEqual(before);
    // The copy's own edits work; the original's do not.
    expect((await driver.rawRequest("PUT", `/api/tournaments/${copyId}`, { name: `${RUN} copy renamed` })).status).toBe(200);
    expect((await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { name: `${RUN} x` })).status).toBe(409);
    expect((await offline("DELETE", tid, "checkout", { reason: "done" })).status).toBe(200);
  });

  test("(f) images: a portal photo uploaded online during the checkout survives the push with its player link (server-only rows, files on the server)", async () => {
    const { tid } = await swiss();
    const out = await checkout(tid);
    const [p] = await driver.getPlayers(tid);
    const img = await db.tournamentImage.create({
      data: { tournamentId: tid, storageKey: `${RUN}/a.webp`, thumbKey: `${RUN}/a-t.webp`, sizeBytes: 1, width: 1, height: 1, uploadedByPlayerId: p.id, status: "PENDING" },
    });
    const res = await offline("POST", tid, "push", { payload: out.payload, baseRevision: out.syncRevision, pushId: `f-${newRowId()}`, client: version });
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    expect(await db.tournamentImage.findUnique({ where: { id: img.id }, select: { uploadedByPlayerId: true, status: true } })).toEqual({
      uploadedByPlayerId: p.id,
      status: "PENDING",
    });
    // The arbiter's image routes wait (blocked like every arbiter write).
    expect((await callRoute("DELETE", `http://localhost/api/tournaments/${tid}/images/${img.id}`)).status).toBe(409);
    await db.tournamentImage.delete({ where: { id: img.id } });
    expect((await offline("DELETE", tid, "checkout", { reason: "done" })).status).toBe(200);
  });

  test("(g) a player move where only one side is checked out is refused on the server, both directions; nothing moves", async () => {
    const checkedOut = await swiss();
    const free = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    created.push(free.id);
    await driver.addPlayersBulk(free.id, generatePlayers(2));
    const event = await db.event.create({ data: { name: `${RUN} move`, publicSlug: `${RUN}-mv`, createdById: ownerId } });
    events.push(event.id);
    await db.tournament.updateMany({ where: { id: { in: [checkedOut.tid, free.id] } }, data: { eventId: event.id } });
    await checkout(checkedOut.tid);
    const [out] = await driver.getPlayers(checkedOut.tid);
    const [into] = await driver.getPlayers(free.id);
    const outOf = await callRoute("POST", `http://localhost/api/tournaments/${checkedOut.tid}/players/move`, { playerIds: [out.id], destinationTournamentId: free.id });
    expect(outOf.status).toBe(409);
    expect((await json(outOf)).code).toBe("TOURNAMENT_CHECKED_OUT");
    const intoIt = await callRoute("POST", `http://localhost/api/tournaments/${free.id}/players/move`, { playerIds: [into.id], destinationTournamentId: checkedOut.tid });
    expect(intoIt.status).toBe(409);
    expect((await json(intoIt)).code).toBe("TOURNAMENT_CHECKED_OUT");
    expect(await db.player.findUniqueOrThrow({ where: { id: out.id }, select: { tournamentId: true, active: true } })).toEqual({ tournamentId: checkedOut.tid, active: true });
    expect(await db.player.findUniqueOrThrow({ where: { id: into.id }, select: { tournamentId: true, active: true } })).toEqual({ tournamentId: free.id, active: true });
    expect((await offline("DELETE", checkedOut.tid, "checkout", { reason: "done" })).status).toBe(200);
  });

  test("finding 56 (4): setting off with a checkout open — no new checkout; push, status, check-in and release of the open one work", async () => {
    const a = await swiss();
    const b = await swiss();
    const out = await checkout(a.tid);
    syncSetting.on = false;
    try {
      // Nothing new, and no route of a tournament without a checkout.
      expect((await offline("POST", b.tid, "checkout", { device: "x" })).status).toBe(404);
      expect((await offline("GET", b.tid, "status")).status).toBe(404);
      expect((await offline("POST", b.tid, "push", {})).status).toBe(404);
      // The open checkout keeps working.
      expect((await json(await offline("GET", a.tid, "status"))).checkedOut).toBe(true);
      const push = await offline("POST", a.tid, "push", { payload: out.payload, baseRevision: out.syncRevision, pushId: `s-${newRowId()}`, client: version });
      expect(push.status, JSON.stringify(await json(push.clone()))).toBe(200);
      const checkin = await offline("POST", a.tid, "checkin", { baseRevision: out.syncRevision + 1, pushId: `s-${newRowId()}`, client: version });
      expect(checkin.status, JSON.stringify(await json(checkin.clone()))).toBe(200);
      // Checked in: the routes are gone again.
      expect((await offline("GET", a.tid, "status")).status).toBe(404);
      // A second checkout made while on, released while off.
      syncSetting.on = true;
      await checkout(b.tid);
      syncSetting.on = false;
      expect((await offline("DELETE", b.tid, "checkout", { reason: "setting off" })).status).toBe(200);
    } finally {
      syncSetting.on = true;
    }
  });

  test("finding 56 (5): the open checkouts list names tournament, holder, device, since and the last upload", async () => {
    const { tid } = await swiss();
    const out = await checkout(tid, "List laptop");
    let row = (await listOpenCheckouts(db)).find((r) => r.tournamentId === tid);
    expect(row).toMatchObject({ holder: { id: ownerId, name: "Owner Otto" }, device: "List laptop", lastPushAt: null });
    expect(row?.since).toBeInstanceOf(Date);
    await offline("POST", tid, "push", { payload: out.payload, baseRevision: out.syncRevision, pushId: `l-${newRowId()}`, client: version });
    row = (await listOpenCheckouts(db)).find((r) => r.tournamentId === tid);
    expect(row?.lastPushAt).toBeInstanceOf(Date);
    await offline("DELETE", tid, "checkout", { reason: "done" });
    expect((await listOpenCheckouts(db)).find((r) => r.tournamentId === tid)).toBeUndefined();
  });
});
