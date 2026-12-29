/**
 * The binary's side of the offline sync end to end
 * (docs/plans/offline-single-binary.md, Phase 3b; quality gate rules 3–4) —
 * two real databases in one process:
 *
 * - the SERVER: PostgreSQL (`@/lib/db`, DATABASE_URL — a throwaway
 *   database), its REAL route handlers called in-process through a fetch
 *   adapter (helpers/in-process-api.ts `resolveRoute`), authenticated by a
 *   REAL personal API token (the proxy's method / path stamp emulated);
 * - the LAPTOP: PGlite in a temp directory with every migration applied,
 *   driven by the REAL binary code (`binary-sync.ts`, `binary-rating-lists.ts`)
 *   through the REAL `SyncClient`.
 *
 * Covered: connect (bad / good token), take offline → edit → push → check in
 * with collaborators, a claimed player and an online registration handed
 * down and approved offline; the re-take after a check-in (replaced, safety
 * snapshot); the crash points (after the server's checkout before the local
 * import; after the server's push commit before the local revision is
 * stored; mid rating-list import); started offline → upload (ids kept,
 * checked out); released online → local-only → upload as new; demo data
 * refused before any network call; a whole event with a player move made
 * online and a tournament created offline inside the event; the round trip
 * of all seven tournament types through the client; a rating list
 * downloaded, verified and swapped atomically.
 *
 * Laptop edits are direct writes on the PGlite client (the routes of this
 * process serve the server's database); edits through the offline app's
 * own routes and UI are the e2e `--driver sync` specs.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set.
 */
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  session: { user: { id: "", role: "ADMIN" } },
  headers: { current: new Headers() },
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (hoisted.session.user.id ? { user: hoisted.session.user, expires: "2099-01-01" } : null)),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn, updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.headers.current),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => key === "offline.syncEnabled"),
}));

import { PrismaPGlite } from "pglite-prisma-adapter";
import type { PGlite } from "@electric-sql/pglite";
import { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { buildBackupJson } from "@/lib/backup";
import { createApiTokenForUser } from "@/lib/api-token/manage";
import { wrapOfflineClient } from "../client";
import { buildEventPayload } from "../event-sync";
import { applyMigrations, readMigrationsDir } from "../migrate";
import { offlineMigrationsDir } from "../paths";
import { openPGlite, pgliteMigrationExecutor } from "../pglite";
import { SYNC_COLUMNS_OMIT } from "../sync-columns";
import { buildSyncPayload, type SyncPayload } from "../sync-payload";
import { importSyncPayload } from "../import-sync";
import { DEMO_DATA_SETTING_KEY, emptyRows } from "../demo-data/record";
import { deleteTournamentAsTheRouteDoes } from "../demo-data/remove";
import {
  BinarySyncError,
  connect,
  downloadAgain,
  forgetRemote,
  listLocalSync,
  localEventHash,
  localTournamentHash,
  pushEvent,
  pushTournament,
  refreshStatus,
  takeOffline,
  uploadTournament,
  type BinaryContext,
} from "../binary-sync";
import { importRemoteRatingList, readListRecords, RatingListImportError } from "../binary-rating-lists";
import { localSyncStatus, parseLocalState } from "../sync";
import { connectedClient } from "../binary-sync";
import { resolveRoute } from "./helpers/in-process-api";
import { inProcessDriver } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";
import { generateTeams } from "../../../../e2e/data/team-builder";
import type { PairingData, RoundData, TeamPairingData } from "../../../../e2e/drivers/tournament-driver";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-p3b-${Date.now()}`;
const driver = inProcessDriver();
const raw = (method: string, p: string, body?: unknown) => driver.rawRequest(method, p, body);
type Rec = Record<string, unknown>;

let pg: PGlite;
let laptop: PrismaClient;
let dataDir = "";
let serverUserId = "";
let token = "";
let ctx: BinaryContext;
const fetchLog: string[] = [];
/** Test seam of the fetch adapter: lose the answer of the next matching request after the server handled it. */
const dropAnswer: { match: RegExp | null } = { match: null };
const createdServer: string[] = [];

/** The server's route handlers as `fetch`, with the proxy's method / path stamp and token-only auth. */
async function serverFetch(input: URL | RequestInfo, init: RequestInit = {}): Promise<Response> {
  const u = new URL(String(input));
  const method = (init.method ?? "GET").toUpperCase();
  fetchLog.push(`${method} ${u.pathname}`);
  const { file, params } = resolveRoute(u.pathname);
  const mod = (await import(/* @vite-ignore */ file)) as Record<string, ((req: Request, c: unknown) => Promise<Response>) | undefined>;
  const handler = mod[method];
  if (!handler) return new Response(null, { status: 405 });
  const h = new Headers(init.headers as HeadersInit);
  h.set("x-openpairing-method", method);
  h.set("x-openpairing-path", u.pathname);
  const { NextRequest } = await import("next/server");
  const req = new NextRequest(u, { method, headers: h, body: init.body as BodyInit | undefined, duplex: "half" } as never);
  const sessionUser = hoisted.session.user.id;
  hoisted.session.user.id = ""; // the token is the only credential of the binary
  hoisted.headers.current = h;
  try {
    const res = await handler(req, { params: Promise.resolve(params) });
    if (dropAnswer.match?.test(`${method} ${u.pathname}`)) {
      dropAnswer.match = null;
      await res.arrayBuffer().catch(() => undefined);
      throw new TypeError("fetch failed (answer lost on the way back)");
    }
    return res;
  } finally {
    hoisted.headers.current = new Headers();
    hoisted.session.user.id = sessionUser;
  }
}

async function openLaptop(dir: string): Promise<{ pg: PGlite; client: PrismaClient }> {
  const p = await openPGlite(path.join(dir, "db"));
  await applyMigrations(pgliteMigrationExecutor(p), await readMigrationsDir(offlineMigrationsDir()));
  const client = wrapOfflineClient(
    new PrismaClient({
      adapter: { provider: "postgres", adapterName: "@electric-sql/pglite", connect: async () => new PrismaPGlite(p).connect() },
      omit: SYNC_COLUMNS_OMIT,
    } as never),
  ) as unknown as PrismaClient;
  return { pg: p, client };
}

/** The backup of a tournament with ids, without the volatile / per-side parts. */
async function snapshot(client: PrismaClient, tid: string, opts: { dropUserLinks?: boolean } = {}) {
  const json = (await buildBackupJson(tid, { syncIds: true, client })) as unknown as Rec | null;
  if (!json) throw new Error(`tournament ${tid} not found`);
  const { exportedAt: _e, ...rest } = json;
  void _e;
  if (opts.dropUserLinks) {
    for (const p of (rest.players as Rec[] | undefined) ?? []) {
      delete p.userId;
      delete p.claimCode;
    }
  }
  return rest;
}

function firstDifference(a: unknown, b: unknown, at = "$"): string {
  if (Object.is(a, b)) return "";
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return `${at}: ${JSON.stringify(a)?.slice(0, 120)} ≠ ${JSON.stringify(b)?.slice(0, 120)}`;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return `${at}.length: ${a.length} ≠ ${b.length}`;
  for (const k of [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])].sort()) {
    const d = firstDifference((a as Rec)[k], (b as Rec)[k], `${at}.${k}`);
    if (d) return d;
  }
  return "";
}

async function expectSame(tid: string, when: string, opts: { dropUserLinks?: boolean } = {}) {
  const [l, s] = await Promise.all([snapshot(laptop, tid, opts), snapshot(db, tid, opts)]);
  expect(firstDifference(l, s), `${when}: first difference (laptop ≠ server)`).toBe("");
}

async function generate(tid: string, query = ""): Promise<RoundData[]> {
  const res = await raw("POST", `/api/tournaments/${tid}/rounds${query}`);
  expect(res.status, `generate ${tid}: ${JSON.stringify(res.body)}`).toBe(201);
  return Array.isArray(res.body) ? (res.body as RoundData[]) : [res.body as RoundData];
}

/** Enter a result on every open game of round n (decisive for brackets: white wins / board 1 decides). */
async function play(tid: string, n: number, decisive = false): Promise<void> {
  const round = await driver.getRound(tid, n);
  if (round.teamPairings && round.teamPairings.length > 0) {
    const boards = (round.teamPairings as TeamPairingData[])
      .filter((tp) => tp.awayTeam)
      .flatMap((tp) =>
        tp.boardPairings
          .filter((bp) => bp.blackPlayerId !== null && (!bp.result || bp.result === "NOT_PLAYED"))
          .map((bp, i) => ({ boardPairingId: bp.id, result: i === 0 ? "WHITE_WIN" : decisive ? "DRAW" : i % 2 ? "BLACK_WIN" : "DRAW" })),
      );
    if (boards.length) await driver.submitBoardResults(tid, n, boards);
    return;
  }
  const results = ((round.pairings ?? []) as PairingData[])
    .filter((p) => p.blackPlayerId && (!p.result || p.result === "NOT_PLAYED"))
    .map((p, i) => ({ pairingId: p.id, result: decisive ? "WHITE_WIN" : ["WHITE_WIN", "DRAW", "BLACK_WIN"][i % 3] }));
  if (results.length) await driver.submitResults(tid, n, results);
}

async function setUpTeams(tid: string, teamCount: number, perTeam: number) {
  await driver.addPlayersBulk(tid, generatePlayers(teamCount * perTeam));
  const players = await driver.getPlayers(tid);
  for (const team of generateTeams(teamCount, perTeam, players)) {
    const t = await driver.createTeam(tid, { name: team.name, shortName: team.shortName });
    await driver.assignMembers(tid, t.id, team.memberAssignments);
  }
}

async function serverSwiss(name: string, players = 8, rounds = 2): Promise<string> {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(7).withName(`${RUN} ${name}`).build());
  createdServer.push(t.id);
  await driver.addPlayersBulk(t.id, generatePlayers(players, { withEmails: true }));
  for (let r = 1; r <= rounds; r++) {
    await generate(t.id);
    await play(t.id, r);
  }
  return t.id;
}

/** A local edit of a child row only (the Tournament row untouched): a result of the last round flipped. */
async function laptopFlipResult(tid: string): Promise<void> {
  const last = await laptop.round.findFirstOrThrow({ where: { tournamentId: tid }, orderBy: { roundNumber: "desc" } });
  const pairing = await laptop.pairing.findFirstOrThrow({ where: { roundId: last.id, blackPlayerId: { not: null } }, orderBy: { boardNumber: "asc" } });
  await laptop.pairing.update({ where: { id: pairing.id }, data: { result: pairing.result === "WHITE_WIN" ? "BLACK_WIN" : "WHITE_WIN" } });
}

async function localState(tid: string) {
  const row = await laptop.tournament.findUniqueOrThrow({ where: { id: tid }, select: { remoteId: true, remoteRevision: true, syncState: true } });
  const state = parseLocalState(row.syncState);
  return { row, state, status: localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state }, await localTournamentHash(laptop, tid)) };
}

async function serverCheckout(tid: string) {
  return db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { checkedOutAt: true, checkedOutDevice: true, syncRevision: true } });
}

describe.skipIf(!haveDb)("binary sync: PostgreSQL server ↔ PGlite laptop through the real client", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Server Arbiter", role: "ARBITER" } });
    serverUserId = user.id;
    hoisted.session.user = { id: user.id, role: "ARBITER" };
    const minted = await createApiTokenForUser({ id: user.id, email: user.email, name: user.name, role: user.role } as never, {
      name: "offline laptop",
      scope: "READ_WRITE",
      allowDestructive: false,
      expiresInDays: 30,
    } as never);
    if (!minted.ok) throw new Error("token not minted");
    token = minted.plaintext;

    dataDir = mkdtempSync(path.join(os.tmpdir(), "p3b-laptop-"));
    ({ pg, client: laptop } = await openLaptop(dataDir));
    const owner = await laptop.user.create({ data: { email: "owner@offline.local", name: "Local Owner", role: "ADMIN" } });
    ctx = {
      client: laptop,
      ownerId: owner.id,
      device: "p3b-test-laptop",
      info: { installationId: randomUUID(), appVersion: "p3b-test", os: "linux-x64" },
      key: randomBytes(32),
      safetyDir: path.join(dataDir, "sync-safety"),
      appDatabase: false,
      fetchImpl: serverFetch as typeof fetch,
      sleepImpl: async () => undefined,
    };
  }, 180_000);

  beforeEach(async (t) => {
    // Only this file's counters (`offline-sync:<user>:<tournament>`): push.integration.test.ts runs in parallel on the
    // same table, and a blanket delete between its read and its update failed its push with P2025 (Phase 5 gate).
    await db.rateLimitEntry.deleteMany({ where: { key: { startsWith: `offline-sync:${serverUserId}:` } } });
    // Every test but the connection's own runs connected (also under -t).
    if (!t.task.name.startsWith("connect:") && !(await laptop.appSetting.findUnique({ where: { key: "offline.connection" } }))) {
      await connect(ctx, { baseUrl: "http://localhost:3999", token });
    }
  });

  afterAll(async () => {
    if (!haveDb) return;
    const mine = await db.tournament.findMany({ where: { OR: [{ id: { in: createdServer } }, { createdById: serverUserId }] }, select: { id: true } });
    // As the tournament DELETE deletes (team pairings before teams, …).
    for (const t of mine) await deleteTournamentAsTheRouteDoes(t.id);
    await db.event.deleteMany({ where: { createdById: serverUserId } });
    await db.ratingList.deleteMany({ where: { validityPeriod: RUN } });
    await db.apiToken.deleteMany({ where: { userId: serverUserId } });
    await db.user.deleteMany({ where: { id: serverUserId } });
    await laptop?.$disconnect();
    await pg?.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  test("connect: a wrong token is refused and nothing is stored; the right one shows who it belongs to", async () => {
    await expect(connect(ctx, { baseUrl: "http://localhost:3999", token: `opk_${"0".repeat(64)}` })).rejects.toMatchObject({ kind: "http", status: 401 });
    expect(await laptop.appSetting.count({ where: { key: "offline.connection" } })).toBe(0);
    await expect(connect(ctx, { baseUrl: "http://192.168.0.10:3000", token })).rejects.toMatchObject({ kind: "insecure-url" });
    const r = await connect(ctx, { baseUrl: "http://localhost:3999", token });
    expect(r.connection.account.name).toBe("Server Arbiter");
    expect(r.compatible).toBe(true);
    const stored = await laptop.appSetting.findUniqueOrThrow({ where: { key: "offline.connection" } });
    expect(stored.value).not.toContain(token);
    // Every request carried the installation (Phase 3c reads it).
    expect(fetchLog.at(-1)).toBe("GET /api/offline/server");
  }, 60_000);

  test("take offline → online edit refused → edit a child row offline → push → registration handed down, approved offline → check in", async () => {
    const tid = await serverSwiss("story", 8, 2);
    // A collaborator, a claimed player: server-only links the laptop never holds.
    const collab = await db.user.create({ data: { email: `${RUN}-c@example.invalid`, name: "Collab", role: "ARBITER" } });
    await db.tournamentCollaborator.create({ data: { tournamentId: tid, userId: collab.id, permission: "FULL" } as never });
    const claimed = await db.player.findFirstOrThrow({ where: { tournamentId: tid }, orderBy: { startingRank: "asc" } });
    await db.player.update({ where: { id: claimed.id }, data: { userId: collab.id } });

    const taken = await takeOffline(ctx, "tournament", tid);
    expect(taken.replaced).toBe(false);
    expect((await serverCheckout(tid)).checkedOutDevice).toBe("p3b-test-laptop");
    await expectSame(tid, "after take offline", { dropUserLinks: true });
    const local = await laptop.tournament.findUniqueOrThrow({ where: { id: tid }, select: { createdById: true } });
    expect(local.createdById).toBe(ctx.ownerId);
    expect((await laptop.player.findUniqueOrThrow({ where: { id: claimed.id } })).userId).toBeNull();
    expect((await localState(tid)).status).toBe("checked-out-clean");

    // Online the tournament is locked.
    const refused = await raw("PUT", `/api/tournaments/${tid}`, { name: "renamed online" });
    expect(refused.status).toBe(409);

    // A child-row edit offline (no Tournament row change) reads as dirty.
    await laptopFlipResult(tid);
    expect((await localState(tid)).status).toBe("checked-out-dirty");

    // A registration made online meanwhile.
    const reg = await db.registration.create({ data: { email: `${RUN}-r@example.invalid`, tournamentId: tid, playerData: { name: "Online, Olga" } } });
    const pushed = await pushTournament(ctx, tid, { checkin: false });
    expect(pushed.registrationsAdded).toBe(1);
    expect(await laptop.registration.findUnique({ where: { id: reg.id } })).not.toBeNull();
    expect((await localState(tid)).status).toBe("checked-out-clean");
    await expectSame(tid, "after push", { dropUserLinks: true });
    // Server-only links survived the push.
    expect((await db.player.findUniqueOrThrow({ where: { id: claimed.id } })).userId).toBe(collab.id);
    expect(await db.tournamentCollaborator.count({ where: { tournamentId: tid } })).toBe(1);

    // A second push re-delivers nothing new.
    const again = await pushTournament(ctx, tid, { checkin: false });
    expect(again.registrationsAdded).toBe(0);

    // Approved offline into a player; check in.
    const player = await laptop.player.create({ data: { tournamentId: tid, name: "Online, Olga", startingRank: 99 } as never });
    await laptop.registration.update({ where: { id: reg.id }, data: { status: "APPROVED", playerId: player.id } });
    const checkedIn = await pushTournament(ctx, tid, { checkin: true });
    expect(checkedIn.checkedIn).toBe(true);
    expect((await serverCheckout(tid)).checkedOutAt).toBeNull();
    expect((await db.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("APPROVED");
    expect((await db.player.findUniqueOrThrow({ where: { id: player.id } })).name).toBe("Online, Olga");
    expect((await localState(tid)).status).toBe("checked-in");
    await expectSame(tid, "after check-in", { dropUserLinks: true });
    // Online editable again.
    const renamed = await raw("PUT", `/api/tournaments/${tid}`, { name: `${RUN} story renamed` });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);

    // Re-take after the check-in: replaced in place after a safety snapshot.
    const before = existsSync(ctx.safetyDir!) ? readdirSync(ctx.safetyDir!).length : 0;
    const retake = await takeOffline(ctx, "tournament", tid);
    expect(retake.replaced).toBe(true);
    expect(readdirSync(ctx.safetyDir!).length).toBe(before + 1);
    await expectSame(tid, "after re-take", { dropUserLinks: true });
    expect((await laptop.tournament.findUniqueOrThrow({ where: { id: tid }, select: { name: true } })).name).toBe(`${RUN} story renamed`);
    await pushTournament(ctx, tid, { checkin: true });
  }, 240_000);

  test("crash after the server's checkout, before the local import: download again", async () => {
    const tid = await serverSwiss("crash-checkout", 6, 1);
    // The checkout commits online; the laptop never imports (the answer is lost).
    dropAnswer.match = new RegExp(`^POST /api/tournaments/${tid}/offline/checkout$`);
    await expect(takeOffline(ctx, "tournament", tid)).rejects.toMatchObject({ kind: "network" });
    expect((await serverCheckout(tid)).checkedOutAt).not.toBeNull();
    expect(await laptop.tournament.findUnique({ where: { id: tid } })).toBeNull();
    // The server lists it as this device's checkout; "take offline" again recovers through the payload route.
    const sync = await connectedClient(ctx);
    expect((await sync.serverInfo()).checkouts.some((c) => c.id === tid)).toBe(true);
    const r = await takeOffline(ctx, "tournament", tid);
    expect(r.id).toBe(tid);
    await expectSame(tid, "after recovery", { dropUserLinks: true });
    // downloadAgain itself is idempotent (replaces in place).
    await downloadAgain(ctx, "tournament", tid);
    await expectSame(tid, "after a second download", { dropUserLinks: true });
    await pushTournament(ctx, tid, { checkin: true });
  }, 180_000);

  test("crash after the server's push commit, before the local revision is stored: the retry is replayed once", async () => {
    const tid = await serverSwiss("crash-push", 6, 1);
    await takeOffline(ctx, "tournament", tid);
    await laptopFlipResult(tid);
    const rev0 = (await serverCheckout(tid)).syncRevision;
    dropAnswer.match = new RegExp(`^POST /api/tournaments/${tid}/offline/push$`);
    // The client retries an idempotent push itself: the server replays the stored answer.
    const r = await pushTournament(ctx, tid, { checkin: false });
    expect(r.syncRevision).toBe(rev0 + 1);
    expect((await serverCheckout(tid)).syncRevision).toBe(rev0 + 1);
    expect((await localState(tid)).status).toBe("checked-out-clean");

    // Lost for good (process gone): the pending push stays and the next attempt reuses its id.
    await laptopFlipResult(tid);
    const fail = Array.from({ length: 4 }, () => new RegExp(`^POST /api/tournaments/${tid}/offline/push$`));
    const flaky: BinaryContext = {
      ...ctx,
      fetchImpl: (async (input: URL | RequestInfo, init?: RequestInit) => {
        const next = fail.shift();
        if (next) dropAnswer.match = next;
        return serverFetch(input, init);
      }) as typeof fetch,
    };
    await expect(pushTournament(flaky, tid, { checkin: false })).rejects.toMatchObject({ kind: "network" });
    const pending = (await localState(tid)).state.pendingPush;
    expect(pending).not.toBeNull();
    expect((await localState(tid)).status).toBe("pushing");
    expect((await serverCheckout(tid)).syncRevision).toBe(rev0 + 2);
    const retried = await pushTournament(ctx, tid, { checkin: false });
    expect(retried.syncRevision).toBe(rev0 + 2);
    expect((await localState(tid)).status).toBe("checked-out-clean");
    await expectSame(tid, "after the replay", { dropUserLinks: true });
    await pushTournament(ctx, tid, { checkin: true });
  }, 180_000);

  test("started offline → upload: ids kept, created checked out to this device", async () => {
    const tid = await serverSwiss("made-offline", 6, 1);
    const payload = (await buildSyncPayload(tid, db)) as SyncPayload;
    await db.tournament.delete({ where: { id: tid } });
    await importSyncPayload(laptop, payload, { createdById: ctx.ownerId, healStages: false });
    expect((await localState(tid)).status).toBe("local-only");
    const up = await uploadTournament(ctx, tid);
    expect(up).toMatchObject({ tournamentId: tid, idsKept: true });
    const online = await serverCheckout(tid);
    expect(online.checkedOutDevice).toBe("p3b-test-laptop");
    expect((await localState(tid)).status).toBe("checked-out-clean");
    await expectSame(tid, "after upload", { dropUserLinks: true });
    expect((await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { createdById: true } })).createdById).toBe(serverUserId);
    // A second upload is refused as a collision, the laptop adopts its own checkout.
    await laptop.tournament.update({ where: { id: tid }, data: { remoteId: null, remoteRevision: null, syncState: null } });
    const adopted = await uploadTournament(ctx, tid);
    expect(adopted.idsKept).toBe(true);
    await pushTournament(ctx, tid, { checkin: true });
  }, 180_000);

  test("released online → local-only → upload as a new tournament (the online one untouched)", async () => {
    const tid = await serverSwiss("released", 6, 1);
    await takeOffline(ctx, "tournament", tid);
    await laptopFlipResult(tid);
    const released = await raw("DELETE", `/api/tournaments/${tid}/offline/checkout`, { reason: "laptop lost" });
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    const serverBefore = await snapshot(db, tid);
    await expect(pushTournament(ctx, tid, { checkin: false })).rejects.toMatchObject({ code: "CHECKOUT_RELEASED" });
    expect((await localState(tid)).status).toBe("released-by-server");
    expect(firstDifference(await snapshot(db, tid), serverBefore)).toBe("");
    const up = await uploadTournament(ctx, tid);
    expect(up.idsKept).toBe(false);
    expect(up.tournamentId).not.toBe(tid);
    createdServer.push(up.tournamentId);
    expect(await laptop.tournament.findUnique({ where: { id: tid } })).toBeNull();
    expect((await localState(up.tournamentId)).status).toBe("checked-out-clean");
    await expectSame(up.tournamentId, "the new tournament", { dropUserLinks: true });
    // The flipped result went up with it.
    expect(firstDifference(await snapshot(db, tid), serverBefore)).toBe("");
    await pushTournament(ctx, up.tournamentId, { checkin: true });
    await forgetRemote(ctx, "tournament", up.tournamentId);
    expect((await localState(up.tournamentId)).status).toBe("local-only");
  }, 180_000);

  test("status after a break-glass release found through fetchStatus", async () => {
    const tid = await serverSwiss("status", 4, 1);
    await takeOffline(ctx, "tournament", tid);
    await raw("DELETE", `/api/tournaments/${tid}/offline/checkout`, { reason: "office" });
    const s = await refreshStatus(ctx, "tournament", tid);
    expect(s.checkedOut).toBe(false);
    expect((await localState(tid)).status).toBe("released-by-server");
  }, 120_000);

  test("demo data is refused before any network call", async () => {
    const tid = await serverSwiss("demo", 4, 1);
    const payload = (await buildSyncPayload(tid, db)) as SyncPayload;
    await db.tournament.delete({ where: { id: tid } });
    await importSyncPayload(laptop, payload, { createdById: ctx.ownerId, healStages: false });
    const rows = { ...emptyRows(), tournament: [tid] };
    await laptop.appSetting.create({ data: { key: DEMO_DATA_SETTING_KEY, value: JSON.stringify({ version: 1, state: "loaded", startedAt: new Date().toISOString(), rows }) } });
    const before = fetchLog.length;
    await expect(uploadTournament(ctx, tid)).rejects.toMatchObject({ code: "DEMO_DATA" });
    expect(fetchLog.length).toBe(before);
    const entries = await listLocalSync(ctx);
    expect(entries.find((e) => e.id === tid)).toMatchObject({ demo: true, actions: [] });
    await laptop.appSetting.deleteMany({ where: { key: DEMO_DATA_SETTING_KEY } });
  }, 120_000);

  test("a whole event: two tournaments with a player move made online, a tournament created offline inside it; push and check in as one unit", async () => {
    const ev = await raw("POST", "/api/events", { name: `${RUN} event`, dateFrom: "2026-12-20", dateTo: "2026-12-22" });
    expect(ev.status, JSON.stringify(ev.body)).toBeLessThan(300);
    const eventId = (ev.body as { id: string }).id;
    const a = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).withName(`${RUN} A`).build());
    const b = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).withName(`${RUN} B`).build());
    createdServer.push(a.id, b.id);
    await driver.addPlayersBulk(a.id, generatePlayers(8));
    await driver.addPlayersBulk(b.id, generatePlayers(6));
    for (const t of [a.id, b.id]) {
      const attached = await raw("PUT", `/api/tournaments/${t}/event`, { eventId });
      expect(attached.status, JSON.stringify(attached.body)).toBe(200);
    }
    // A move before the start (re-point) and one after (withdraw-and-copy, move link).
    const aPlayers = await driver.getPlayers(a.id);
    const moved = await raw("POST", `/api/tournaments/${a.id}/players/move`, { destinationTournamentId: b.id, playerIds: [aPlayers[0].id] });
    expect(moved.status, JSON.stringify(moved.body)).toBeLessThan(300);
    await generate(b.id, "?force=1");
    await play(b.id, 1);
    await generate(a.id);
    await play(a.id, 1);

    // A tournament of the event cannot be checked out alone.
    const sync = await connectedClient(ctx);
    const taken = await takeOffline(ctx, "event", eventId);
    expect(taken.tournamentIds.sort()).toEqual([a.id, b.id].sort());
    await expect(sync.checkout("tournament", a.id, "elsewhere", { backupVersion: "x", migrationHead: "y" })).rejects.toMatchObject({ kind: "http" });
    // Event-level writes online are refused while it is checked out.
    expect((await raw("PUT", `/api/events/${eventId}`, { name: "renamed" })).status).toBe(409);
    const c = await driver.createTournament(new TournamentBuilder().swiss().withName(`${RUN} C`).build());
    createdServer.push(c.id);
    expect((await raw("PUT", `/api/tournaments/${c.id}/event`, { eventId })).status).toBe(409);
    for (const t of [a.id, b.id]) await expectSame(t, `event tournament ${t} after take offline`, { dropUserLinks: true });

    // Offline: a result changed, and a new tournament created inside the event.
    await laptopFlipResult(a.id);
    const offlineMade = (await buildSyncPayload(c.id, db)) as SyncPayload;
    await db.tournament.delete({ where: { id: c.id } });
    await importSyncPayload(laptop, offlineMade, { createdById: ctx.ownerId, healStages: false, eventId });
    // Its own actions are the event's.
    expect((await listLocalSync(ctx)).find((e) => e.id === a.id)?.actions).toEqual([]);
    await expect(pushTournament(ctx, a.id, { checkin: false })).rejects.toMatchObject({ code: "VIA_EVENT" });

    const pushed = await pushEvent(ctx, eventId, { checkin: false });
    expect(pushed.skipped).toBe(false);
    for (const t of [a.id, b.id, c.id]) await expectSame(t, `event tournament ${t} after push`, { dropUserLinks: true });
    expect((await db.tournament.findUniqueOrThrow({ where: { id: c.id }, select: { eventId: true, checkedOutAt: true } })).eventId).toBe(eventId);

    const done = await pushEvent(ctx, eventId, { checkin: true });
    expect(done.checkedIn).toBe(true);
    for (const t of [a.id, b.id, c.id]) expect((await serverCheckout(t)).checkedOutAt).toBeNull();
    expect((await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { checkedOutAt: true } })).checkedOutAt).toBeNull();
    expect((await raw("PUT", `/api/events/${eventId}`, { name: `${RUN} event renamed` })).status).toBe(200);
  }, 300_000);

  // ── the seven types through the client ─────────────────────────────────

  const TYPES: { name: string; seed: () => Promise<string>; next: (tid: string) => Promise<void> }[] = [
    { name: "SWISS", seed: () => serverSwiss("t-swiss", 8, 2), next: async (tid) => void tid },
    {
      name: "ROUND_ROBIN",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().roundRobin().withName(`${RUN} rr`).build());
        createdServer.push(t.id);
        await driver.addPlayersBulk(t.id, generatePlayers(6));
        await generate(t.id);
        await play(t.id, 1);
        return t.id;
      },
      next: async () => undefined,
    },
    {
      name: "WAM",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().wam().withName(`${RUN} wam`).build());
        createdServer.push(t.id);
        await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }));
        await generate(t.id, "?force=1");
        await play(t.id, 1);
        return t.id;
      },
      next: async () => undefined,
    },
    {
      name: "KNOCKOUT",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().knockout().withName(`${RUN} ko`).build());
        createdServer.push(t.id);
        await driver.addPlayersBulk(t.id, generatePlayers(8));
        await generate(t.id);
        await play(t.id, 1, true);
        return t.id;
      },
      next: async () => undefined,
    },
    {
      name: "SWISS_TEAM",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(4).withName(`${RUN} st`).build());
        createdServer.push(t.id);
        await setUpTeams(t.id, 4, 2);
        await generate(t.id);
        await play(t.id, 1);
        return t.id;
      },
      next: async () => undefined,
    },
    {
      name: "RR_TEAM",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().rrTeam(2).withName(`${RUN} rt`).build());
        createdServer.push(t.id);
        await setUpTeams(t.id, 4, 2);
        await generate(t.id);
        await play(t.id, 1);
        return t.id;
      },
      next: async () => undefined,
    },
    {
      name: "KNOCKOUT_TEAM",
      seed: async () => {
        const t = await driver.createTournament(new TournamentBuilder().knockoutTeam(2).withName(`${RUN} kt`).build());
        createdServer.push(t.id);
        await setUpTeams(t.id, 4, 2);
        await generate(t.id);
        await play(t.id, 1, true);
        return t.id;
      },
      next: async () => undefined,
    },
  ];

  test.each(TYPES)("$name: take offline → child-row edit → push → check in; both sides equal", async ({ seed }) => {
    const tid = await seed();
    await takeOffline(ctx, "tournament", tid);
    await expectSame(tid, "after take offline", { dropUserLinks: true });
    const anyBoard = await laptop.boardPairing.findFirst({ where: { teamPairing: { round: { tournamentId: tid } }, blackPlayerId: { not: null } } });
    if (anyBoard) {
      await laptop.boardPairing.update({ where: { id: anyBoard.id }, data: { result: anyBoard.result === "DRAW" ? "WHITE_WIN" : "DRAW" } });
    } else {
      const p = await laptop.player.findFirstOrThrow({ where: { tournamentId: tid }, orderBy: { startingRank: "desc" } });
      await laptop.player.update({ where: { id: p.id }, data: { club: "Offline Club" } });
    }
    expect((await localState(tid)).status).toBe("checked-out-dirty");
    await pushTournament(ctx, tid, { checkin: false });
    await expectSame(tid, "after push", { dropUserLinks: true });
    await pushTournament(ctx, tid, { checkin: true });
    await expectSame(tid, "after check-in", { dropUserLinks: true });
  }, 240_000);

  // ── rating lists ───────────────────────────────────────────────────────

  test("a rating list downloaded, verified, swapped atomically; a failed import leaves the old copy", async () => {
    const N = 12_345;
    const list = await db.ratingList.create({ data: { type: "DWZ", validityPeriod: RUN, playerCount: N, contentHash: "h1" } });
    const rows = Array.from({ length: N }, (_, i) => ({
      ratingListId: list.id,
      name: `Spieler${i}, Max`,
      rating: 1000 + (i % 1500),
      nationalId: `C${String(i).padStart(5, "0")}-1`,
      club: i % 2 ? "SK Ä" : null,
    }));
    for (let i = 0; i < rows.length; i += 5000) await db.ratingListEntry.createMany({ data: rows.slice(i, i + 5000) as never });

    const sync = await connectedClient(ctx);
    const remote = (await sync.ratingLists()).lists.find((l) => l.id === list.id)!;
    expect(remote).toMatchObject({ type: "DWZ", entryCount: N });
    const insert = async (entries: Record<string, unknown>[]) => void (await laptop.ratingListEntry.createMany({ data: entries as never }));
    const progress: number[] = [];
    const t0 = Date.now();
    const localId = await importRemoteRatingList(
      { client: laptop, sync, insert: insert as never, freeBytes: async () => 10e9, onProgress: (p) => progress.push(p.received) },
      remote,
    );
    process.stderr.write(`[p3b] rating list ${N} rows downloaded + imported into PGlite in ${Date.now() - t0} ms\n`);
    expect(progress.at(-1)).toBe(N);
    expect(await laptop.ratingListEntry.count({ where: { ratingListId: localId } })).toBe(N);
    expect((await laptop.ratingList.findUniqueOrThrow({ where: { id: localId } })).playerCount).toBe(N);
    const sample = await laptop.ratingListEntry.findFirstOrThrow({ where: { ratingListId: localId, nationalId: "C00007-1" } });
    expect(sample).toMatchObject({ name: "Spieler7, Max", rating: 1007, club: "SK Ä" });

    // Disk check first.
    await expect(importRemoteRatingList({ client: laptop, sync, freeBytes: async () => 1000 }, remote)).rejects.toMatchObject({ code: "DISK_FULL" });

    // Mid-import failure: the staging list goes, the old copy stays searchable.
    let batches = 0;
    const failing = async (entries: Record<string, unknown>[]) => {
      if (++batches === 2) throw new Error("disk went away");
      await insert(entries);
    };
    await expect(importRemoteRatingList({ client: laptop, sync, insert: failing as never, freeBytes: async () => 10e9 }, remote)).rejects.toThrow("disk went away");
    expect(await laptop.ratingList.count({ where: { type: "DWZ" } })).toBe(1);
    expect((await readListRecords(laptop))[list.id]).toMatchObject({ localId, staging: null });

    // An update replaces the copy in one step.
    const updated = await importRemoteRatingList({ client: laptop, sync, insert: insert as never, freeBytes: async () => 10e9 }, remote);
    expect(updated).not.toBe(localId);
    expect(await laptop.ratingList.findMany({ where: { type: "DWZ" }, select: { id: true } })).toEqual([{ id: updated }]);
    expect(RatingListImportError).toBeDefined();
  }, 240_000);

  test("measurement: a 150-player Swiss with 5 rounds — payload size, take-offline and push times over the in-process client", async () => {
    const tid = await serverSwiss("measure", 150, 5);
    let t0 = Date.now();
    await takeOffline(ctx, "tournament", tid);
    const takeMs = Date.now() - t0;
    const payload = (await buildSyncPayload(tid, laptop)) as SyncPayload;
    const json = JSON.stringify(payload);
    await laptopFlipResult(tid);
    t0 = Date.now();
    await pushTournament(ctx, tid, { checkin: false });
    const pushMs = Date.now() - t0;
    t0 = Date.now();
    await pushTournament(ctx, tid, { checkin: true });
    const checkinMs = Date.now() - t0;
    process.stderr.write(
      `[p3b] 150 players / 5 rounds: payload ${json.length} B (gzip ${gzipSync(json).length} B); take offline ${takeMs} ms, push ${pushMs} ms, check-in ${checkinMs} ms\n`,
    );
    await expectSame(tid, "measured", { dropUserLinks: true });
  }, 300_000);

  test("measurement: an Altbach-size event (12 tournaments × 30 players × 3 rounds) — one transaction per exchange holds", async () => {
    const ev = await raw("POST", "/api/events", { name: `${RUN} big event`, dateFrom: "2026-12-20", dateTo: "2026-12-22" });
    const eventId = (ev.body as { id: string }).id;
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const tid = await serverSwiss(`big-${i}`, 30, 3);
      expect((await raw("PUT", `/api/tournaments/${tid}/event`, { eventId })).status).toBe(200);
      ids.push(tid);
    }
    let t0 = Date.now();
    await takeOffline(ctx, "event", eventId);
    const takeMs = Date.now() - t0;
    for (const tid of ids) await laptopFlipResult(tid);
    t0 = Date.now();
    const pushed = await pushEvent(ctx, eventId, { checkin: false });
    const pushMs = Date.now() - t0;
    t0 = Date.now();
    await pushEvent(ctx, eventId, { checkin: true });
    const checkinMs = Date.now() - t0;
    const bytes = JSON.stringify(await buildEventPayload(eventId, laptop)).length;
    process.stderr.write(
      `[p3b] event 12×30×3: payload ${bytes} B; take offline ${takeMs} ms, push ${pushMs} ms, check-in ${checkinMs} ms (TOURNAMENT_WRITE_TX timeout 120000 ms)\n`,
    );
    expect(pushed.syncRevision).toBeGreaterThan(0);
    for (const tid of ids) await expectSame(tid, "big event", { dropUserLinks: true });
  }, 600_000);

  test("dirty detection catches an edit of any one child row (one per model class), and a revert is clean again", async () => {
    const swiss = await serverSwiss("dirty", 6, 1);
    const team = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(4).withName(`${RUN} dirty team`).build());
    createdServer.push(team.id);
    await setUpTeams(team.id, 4, 2);
    await generate(team.id);
    await play(team.id, 1);
    await takeOffline(ctx, "tournament", swiss);
    await takeOffline(ctx, "tournament", team.id);
    const cases: { name: string; tid: string; edit: () => Promise<() => Promise<unknown>> }[] = [
      { name: "Tournament", tid: swiss, edit: async () => {
        const t = await laptop.tournament.findUniqueOrThrow({ where: { id: swiss } });
        await laptop.tournament.update({ where: { id: swiss }, data: { location: "Dirtyville" } });
        return () => laptop.tournament.update({ where: { id: swiss }, data: { location: t.location } });
      } },
      { name: "Player", tid: swiss, edit: async () => {
        const p = await laptop.player.findFirstOrThrow({ where: { tournamentId: swiss } });
        await laptop.player.update({ where: { id: p.id }, data: { ratingNational: p.ratingNational + 1 } });
        return () => laptop.player.update({ where: { id: p.id }, data: { ratingNational: p.ratingNational } });
      } },
      { name: "Round", tid: swiss, edit: async () => {
        const r = await laptop.round.findFirstOrThrow({ where: { tournamentId: swiss } });
        await laptop.round.update({ where: { id: r.id }, data: { chess960Sp: (r.chess960Sp ?? 0) + 7 } });
        return () => laptop.round.update({ where: { id: r.id }, data: { chess960Sp: r.chess960Sp } });
      } },
      { name: "Pairing", tid: swiss, edit: async () => {
        const g = await laptop.pairing.findFirstOrThrow({ where: { round: { tournamentId: swiss }, blackPlayerId: { not: null } } });
        await laptop.pairing.update({ where: { id: g.id }, data: { result: g.result === "DRAW" ? "WHITE_WIN" : "DRAW" } });
        return () => laptop.pairing.update({ where: { id: g.id }, data: { result: g.result } });
      } },
      { name: "Stage", tid: swiss, edit: async () => {
        const st = await laptop.stage.findFirstOrThrow({ where: { tournamentId: swiss } });
        await laptop.stage.update({ where: { id: st.id }, data: { name: "Dirty stage" } });
        return () => laptop.stage.update({ where: { id: st.id }, data: { name: st.name } });
      } },
      { name: "Team", tid: team.id, edit: async () => {
        const tm = await laptop.team.findFirstOrThrow({ where: { tournamentId: team.id } });
        await laptop.team.update({ where: { id: tm.id }, data: { name: `${tm.name} x` } });
        return () => laptop.team.update({ where: { id: tm.id }, data: { name: tm.name } });
      } },
      { name: "TeamMember", tid: team.id, edit: async () => {
        const m = await laptop.teamMember.findFirstOrThrow({ where: { team: { tournamentId: team.id } } });
        await laptop.teamMember.update({ where: { id: m.id }, data: { boardNumber: m.boardNumber + 100 } });
        return () => laptop.teamMember.update({ where: { id: m.id }, data: { boardNumber: m.boardNumber } });
      } },
      { name: "BoardPairing", tid: team.id, edit: async () => {
        const b = await laptop.boardPairing.findFirstOrThrow({ where: { teamPairing: { round: { tournamentId: team.id } }, blackPlayerId: { not: null } } });
        await laptop.boardPairing.update({ where: { id: b.id }, data: { result: b.result === "DRAW" ? "WHITE_WIN" : "DRAW" } });
        return () => laptop.boardPairing.update({ where: { id: b.id }, data: { result: b.result } });
      } },
    ];
    for (const c of cases) {
      const clean = await localTournamentHash(laptop, c.tid);
      const revert = await c.edit();
      expect(await localTournamentHash(laptop, c.tid), `${c.name}: an edit is seen`).not.toBe(clean);
      await revert();
      expect(await localTournamentHash(laptop, c.tid), `${c.name}: the revert is clean`).toBe(clean);
    }
    expect((await localState(swiss)).status).toBe("checked-out-clean");
  }, 300_000);

  test("an event is clean right after take offline: its hash is stable (no per-tournament exportedAt, no row order)", async () => {
    const ev = await raw("POST", "/api/events", { name: `${RUN} fresh event`, dateFrom: "2026-12-20", dateTo: "2026-12-22" });
    const eventId = (ev.body as { id: string }).id;
    for (const n of [1, 2]) {
      const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withName(`${RUN} fresh ${n}`).build());
      createdServer.push(t.id);
      await driver.addPlayersBulk(t.id, generatePlayers(6));
      expect((await raw("PUT", `/api/tournaments/${t.id}/event`, { eventId })).status).toBe(200);
    }
    await takeOffline(ctx, "event", eventId);
    const entries = await listLocalSync(ctx);
    const entry = entries.find((e) => e.kind === "event" && e.id === eventId);
    const a = await localEventHash(laptop, eventId);
    const b = await localEventHash(laptop, eventId);
    expect(a).toBe(b);
    expect(entry?.status).toBe("checked-out-clean");
  }, 120_000);

  test("BinarySyncError for a tournament not on this computer", async () => {
    await expect(pushTournament(ctx, "c".repeat(25), { checkin: false })).rejects.toBeInstanceOf(BinarySyncError);
  });
});
