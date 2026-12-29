/**
 * The server half of the offline sync on real PostgreSQL
 * (docs/plans/offline-single-binary.md, Phase 3a; quality gate rules 3–4):
 *
 * - the routes end to end, in-process (setting off → 404; checkout, the
 *   lock, push, replay, stale revision, check-in, break-glass);
 * - the push writer: side rows kept, online registrations kept and handed
 *   down once, foreign ids refused, a failure in the middle leaves nothing,
 *   a retried push after a commit, an erasure executed meanwhile re-applied,
 *   a finish offline stamps the completion clock;
 * - concurrency: two pushes on one revision, a push vs a registration, a
 *   push vs a break-glass release;
 * - the 500-player / 11-round push timing.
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
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => (key === "offline.syncEnabled" ? syncSetting.on : false)),
}));

const syncSetting = { on: true };

import { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { buildBackupJson } from "@/lib/backup";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { newRowId } from "@/lib/row-id";
import { checkoutTx, releaseCheckoutTx } from "../checkout";
import { runPush, type PushArgs } from "../push-apply";
import { SYNC_SAFETY_BACKUPS_KEPT } from "../push-plan";
import { buildSyncPayload, overTheWire, readSyncVersion, type SyncPayload, type SyncVersion } from "../sync-payload";
import { callRoute, inProcessDriver } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";
import type { PairingData } from "../../../../e2e/drivers/tournament-driver";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-sync-push-${Date.now()}`;
const driver = inProcessDriver();
const created: string[] = [];
let version: SyncVersion;
let otherUserId = "";

type Rec = Record<string, unknown>;

async function json(res: Response): Promise<Rec> {
  const text = await res.text();
  return text ? (JSON.parse(text) as Rec) : {};
}

/** A Swiss of `n` players with `rounds` rounds played, through the real routes. */
async function swiss(n = 8, rounds = 2): Promise<string> {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(7).build());
  created.push(t.id);
  await driver.addPlayersBulk(t.id, generatePlayers(n, { withEmails: true }));
  for (let r = 1; r <= rounds; r++) {
    const res = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const round = await driver.getRound(t.id, r);
    await driver.submitResults(
      t.id,
      r,
      (round.pairings as PairingData[]).filter((p) => p.blackPlayerId).map((p, i) => ({ pairingId: p.id, result: i % 2 ? "DRAW" : "WHITE_WIN" })),
    );
  }
  return t.id;
}

async function checkout(tid: string, userId = session.user.id) {
  const out = await db.$transaction((tx) => checkoutTx(tx, { tournamentId: tid, userId, device: "test laptop" }));
  if (out.kind !== "checkedOut") throw new Error(JSON.stringify(out));
  return out;
}

const push = (tid: string, payload: SyncPayload | null, base: number, patch: Partial<PushArgs> = {}) =>
  runPush(db as PrismaClient, {
    tournamentId: tid,
    payload,
    userId: session.user.id,
    pushId: `p-${newRowId()}`,
    baseRevision: base,
    client: version,
    release: false,
    ...patch,
  });

async function state(tid: string) {
  const backup = await buildBackupJson(tid, { syncIds: true });
  const { exportedAt: _e, ...rest } = backup as unknown as Rec;
  void _e;
  const t = await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { checkedOutAt: true, syncRevision: true } });
  return { backup: rest, syncRevision: t.syncRevision, checkedOutAt: t.checkedOutAt };
}

const route = (method: string, tid: string, sub: string, body?: unknown) =>
  callRoute(method, `http://localhost/api/tournaments/${tid}/offline/${sub}`, body);

describe.skipIf(!haveDb)("offline sync — server half (real PostgreSQL)", () => {
  beforeAll(async () => {
    session.user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Owner Olga", role: "ADMIN" } })).id;
    otherUserId = (await db.user.create({ data: { email: `${RUN}-2@example.invalid`, name: "Other", role: "ARBITER" } })).id;
    version = await readSyncVersion(db);
  });

  afterAll(async () => {
    const { deleteTournamentChildren } = await import("@/lib/backup-restore");
    for (const id of created) {
      await db
        .$transaction(async (tx) => {
          await deleteTournamentChildren(tx, id);
          await tx.tournamentBackup.deleteMany({ where: { tournamentId: id } });
          await tx.tournamentAuditEvent.deleteMany({ where: { tournamentId: id } });
          await tx.tournament.delete({ where: { id } });
        })
        .catch(() => {});
    }
    await db.pushSubscription.deleteMany({ where: { endpoint: { startsWith: `https://push.example.invalid/${RUN}` } } });
    await db.playerProfile.deleteMany({ where: { profileKey: { startsWith: `fide-${RUN.slice(-6)}` } } }).catch(() => {});
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });

  test("routes: 404 while the setting is off; checkout, the lock, push, replay, stale revision, check-in", async () => {
    const tid = await swiss();
    syncSetting.on = false;
    for (const [m, sub] of [["POST", "checkout"], ["DELETE", "checkout"], ["POST", "push"], ["POST", "checkin"], ["GET", "status"]] as const) {
      expect((await route(m, tid, sub, {})).status, `${m} ${sub}`).toBe(404);
    }
    syncSetting.on = true;

    const out = await route("POST", tid, "checkout", { device: "Venue laptop", client: version });
    expect(out.status).toBe(200);
    const body = await json(out);
    expect(body.serverVersion).toEqual(version);
    expect(body.syncRevision).toBe(1);
    const payload = body.payload as SyncPayload;
    expect((payload.tournament as Rec).id).toBe(tid);

    // Again: explained refusal naming who / device / since.
    const again = await json(await route("POST", tid, "checkout", { device: "Other laptop" }));
    expect(again.code).toBe("ALREADY_CHECKED_OUT");

    // Every online edit waits, the holder's own included.
    const players = await driver.getPlayers(tid);
    const edit = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${players[0].id}`, { active: false });
    expect(edit.status).toBe(409);
    expect((edit.body as Rec).code).toBe("TOURNAMENT_CHECKED_OUT");
    // …even with an acknowledgement.
    const forced = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds?force=1&ack=TOURNAMENT_CHECKED_OUT`);
    expect(forced.status).toBe(409);
    expect((forced.body as Rec).code).toBe("TOURNAMENT_CHECKED_OUT");

    const status = await json(await route("GET", tid, "status"));
    expect(status).toMatchObject({ checkedOut: true, device: "Venue laptop", syncRevision: 1, holder: { id: session.user.id, name: "Owner Olga" } });

    // A push and its retry: one revision bump, the same answer.
    const pushBody = { payload, baseRevision: 1, pushId: "push-route-0001", client: version };
    const first = await route("POST", tid, "push", pushBody);
    expect(first.status).toBe(200);
    const firstAnswer = await json(first);
    expect(firstAnswer.syncRevision).toBe(2);
    expect(await json(await route("POST", tid, "push", pushBody))).toEqual(firstAnswer);
    expect((await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncRevision: true } })).syncRevision).toBe(2);

    // Stale revision: the server's revision in the answer.
    const stale = await route("POST", tid, "push", { ...pushBody, pushId: "push-route-0002" });
    expect(stale.status).toBe(409);
    expect(await json(stale)).toMatchObject({ code: "SYNC_REVISION_MISMATCH", syncRevision: 2 });

    // A binary newer than the server.
    const newer = await json(await route("POST", tid, "push", { ...pushBody, baseRevision: 2, pushId: "push-route-0003", client: { ...version, migrationHead: "99999999999999_future" } }));
    expect(newer.code).toBe("SERVER_OUTDATED");

    // Malformed payload: 400, nothing written.
    const bad = await route("POST", tid, "push", { ...pushBody, baseRevision: 2, pushId: "push-route-0004", payload: { players: [] } });
    expect(bad.status).toBe(400);

    // The safety backups stay bounded: the first of the checkout and the latest N.
    for (let i = 0; i < SYNC_SAFETY_BACKUPS_KEPT + 2; i++) {
      const rev = (await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncRevision: true } })).syncRevision;
      const res = await route("POST", tid, "push", { payload, baseRevision: rev, pushId: `push-route-b${i}xx`, client: version });
      expect(res.status).toBe(200);
    }
    const backups = await db.tournamentBackup.findMany({ where: { tournamentId: tid, trigger: "BEFORE_SYNC_PUSH" }, orderBy: { createdAt: "asc" } });
    expect(backups).toHaveLength(SYNC_SAFETY_BACKUPS_KEPT + 1);

    // Check in without changes; editing works again.
    const rev = (await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncRevision: true } })).syncRevision;
    const checkin = await route("POST", tid, "checkin", { baseRevision: rev, pushId: "checkin-route-1", client: version });
    expect(checkin.status).toBe(200);
    expect((await json(checkin)).checkedIn).toBe(true);
    const after = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${players[0].id}`, { active: false });
    expect(after.status).toBe(200);
    // The safety backups of that checkout: the first still kept after the check-in.
    expect(await db.tournamentBackup.count({ where: { id: backups[0].id } })).toBe(1);
  }, 120_000);

  test("break-glass: owner releases with a reason; the old laptop's push is refused CHECKOUT_RELEASED", async () => {
    const tid = await swiss();
    const out = await checkout(tid);
    const release = await route("DELETE", tid, "checkout", { reason: "laptop stolen" });
    expect(release.status).toBe(200);
    const audit = await db.tournamentAuditEvent.findFirst({ where: { tournamentId: tid }, orderBy: { createdAt: "desc" } });
    expect(audit?.payload).toMatchObject({ meta: { offlineSync: "release", reason: "laptop stolen" } });
    const refused = await route("POST", tid, "push", { payload: out.payload, baseRevision: out.syncRevision, pushId: "old-laptop-01", client: version });
    expect(refused.status).toBe(409);
    expect(await json(refused)).toMatchObject({ code: "CHECKOUT_RELEASED", reason: "laptop stolen" });
  }, 60_000);

  test("only the holder pushes; another user's push is refused (403)", async () => {
    const tid = await swiss();
    const out = await checkout(tid, otherUserId);
    const res = await push(tid, out.payload, out.syncRevision);
    expect(res).toMatchObject({ kind: "refuse", refusal: { code: "CHECKOUT_HELD_BY_OTHER", status: 403 } });
  }, 60_000);

  test("kept side rows survive with their ids; online registrations kept and handed down once; an approval offline is not duplicated", async () => {
    const tid = await swiss();
    const [p1, p2] = await db.player.findMany({ where: { tournamentId: tid }, orderBy: { startingRank: "asc" } });
    const pairing = await db.pairing.findFirstOrThrow({ where: { round: { tournamentId: tid }, blackPlayerId: { not: null } } });
    const sub = await db.pushSubscription.create({ data: { endpoint: `https://push.example.invalid/${RUN}/${tid}`, p256dh: "k", auth: "a" } });
    const follow = await db.pushFollow.create({ data: { subscriptionId: sub.id, tournamentId: tid, playerId: p1.id } });
    const token = await db.magicLinkToken.create({ data: { tokenHash: `${RUN}-${tid}`, tournamentId: tid, playerId: p2.id, expiresAt: new Date(Date.now() + 3600_000) } });
    const highlight = await db.highlight.create({ data: { type: "STREAK_3", payload: { n: 3 }, playerId: p1.id } });
    const submission = await db.resultSubmission.create({ data: { claimedResult: "DRAW", submittedByEmail: "x@example.invalid", submittedForPlayerId: pairing.whitePlayerId, pairingId: pairing.id } });
    const sentReg = await db.registration.create({ data: { email: "sent@example.invalid", tournamentId: tid, playerData: { name: "Sent, Sam" } } });

    const out = await checkout(tid);
    const onlineReg = await db.registration.create({ data: { email: "online@example.invalid", tournamentId: tid, playerData: { name: "Online, Olli" } } });

    // Offline: the sent registration approved into a new player.
    const payload = overTheWire(out.payload) as unknown as Rec;
    const newPlayerId = newRowId();
    const players = payload.players as Rec[];
    players.push({ ...players[players.length - 1], id: newPlayerId, name: "Sent, Sam", startingRank: players.length + 1, email: "sent@example.invalid" });
    const regs = payload.registrations as Rec[];
    const sentRow = regs.find((r) => r.id === sentReg.id)!;
    Object.assign(sentRow, { status: "APPROVED", playerRank: players.length });

    const first = await push(tid, payload as unknown as SyncPayload, out.syncRevision);
    if (first.kind !== "applied") throw new Error(JSON.stringify(first));
    expect(first.answer.registrations.map((r) => r.id)).toEqual([onlineReg.id]);

    expect(await db.pushFollow.findUnique({ where: { id: follow.id } })).not.toBeNull();
    expect(await db.magicLinkToken.findUnique({ where: { id: token.id } })).not.toBeNull();
    expect(await db.highlight.findUnique({ where: { id: highlight.id } })).not.toBeNull();
    expect(await db.resultSubmission.findUnique({ where: { id: submission.id } })).not.toBeNull();
    const approved = await db.registration.findUniqueOrThrow({ where: { id: sentReg.id } });
    expect(approved).toMatchObject({ status: "APPROVED", playerId: newPlayerId });
    expect(await db.registration.count({ where: { tournamentId: tid } })).toBe(2);

    // The laptop took the online registration in (3b) and pushes again: kept, not handed down again.
    const second = overTheWire(payload) as Rec;
    (second.registrations as Rec[]).push(first.answer.registrations[0]);
    const again = await push(tid, second as unknown as SyncPayload, first.answer.syncRevision);
    if (again.kind !== "applied") throw new Error(JSON.stringify(again));
    expect(again.answer.registrations).toEqual([]);
    expect(await db.registration.count({ where: { tournamentId: tid } })).toBe(2);
  }, 60_000);

  test("an id of another tournament's row refuses the push; nothing moves", async () => {
    const victim = await swiss(4, 1);
    const tid = await swiss(4, 1);
    const out = await checkout(tid);
    const foreign = await db.player.findFirstOrThrow({ where: { tournamentId: victim } });
    const payload = overTheWire(out.payload) as unknown as Rec;
    (payload.players as Rec[])[0].id = foreign.id;
    const before = await state(victim);
    const mine = await state(tid);
    const res = await push(tid, payload as unknown as SyncPayload, out.syncRevision);
    expect(res).toMatchObject({ kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", params: { model: "player" } } });
    expect(await state(victim)).toEqual(before);
    expect(await state(tid)).toEqual(mine);
  }, 60_000);

  test("payload of another tournament, test-copy flag changed, FIDE revocation undone: refused", async () => {
    const a = await swiss(4, 1);
    const b = await swiss(4, 1);
    const outA = await checkout(a);
    const outB = await checkout(b);
    expect(await push(a, outB.payload, outA.syncRevision)).toMatchObject({ refusal: { code: "SYNC_PAYLOAD_OTHER_TOURNAMENT" } });
    const copy = overTheWire(outA.payload) as unknown as Rec;
    (copy.tournament as Rec).isTestCopy = true;
    expect(await push(a, copy as unknown as SyncPayload, outA.syncRevision)).toMatchObject({ refusal: { code: "SYNC_TEST_COPY_MISMATCH" } });
    await db.tournament.update({ where: { id: a }, data: { fideMode: "REVOKED" } });
    const fide = overTheWire(outA.payload) as unknown as Rec;
    (fide.sync as { tournament: Rec }).tournament.fideMode = "ACTIVE";
    expect(await push(a, fide as unknown as SyncPayload, outA.syncRevision)).toMatchObject({ refusal: { code: "SYNC_FIDE_MODE" } });
  }, 60_000);

  test("failure in the middle: a push whose transaction dies after the delete leaves the tournament exactly as before", async () => {
    const tid = await swiss();
    const out = await checkout(tid);
    const sub = await db.pushSubscription.create({ data: { endpoint: `https://push.example.invalid/${RUN}/mid-${tid}`, p256dh: "k", auth: "a" } });
    const p = await db.player.findFirstOrThrow({ where: { tournamentId: tid } });
    await db.pushFollow.create({ data: { subscriptionId: sub.id, tournamentId: tid, playerId: p.id } });
    const before = await state(tid);
    const follows = await db.pushFollow.count({ where: { tournamentId: tid } });
    await expect(
      runPush(
        db as PrismaClient,
        { tournamentId: tid, payload: out.payload, userId: session.user.id, pushId: "mid-0001", baseRevision: out.syncRevision, client: version, release: false },
        { afterDelete: async () => { throw new Error("killed mid-push"); } },
      ),
    ).rejects.toThrow("killed mid-push");
    expect(await state(tid)).toEqual(before);
    expect(await db.pushFollow.count({ where: { tournamentId: tid } })).toBe(follows);

    // The retry succeeds; a retry of the committed push answers the stored result (one bump).
    const ok = await push(tid, out.payload, out.syncRevision, { pushId: "mid-0002" });
    expect(ok.kind).toBe("applied");
    const replay = await push(tid, out.payload, out.syncRevision, { pushId: "mid-0002" });
    expect(replay).toEqual({ kind: "replay", answer: (ok as { answer: unknown }).answer });
    expect((await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncRevision: true } })).syncRevision).toBe(out.syncRevision + 1);
  }, 60_000);

  test("concurrency: two pushes on one revision — exactly one wins", async () => {
    const tid = await swiss();
    const out = await checkout(tid);
    const results = await Promise.all([push(tid, out.payload, out.syncRevision), push(tid, out.payload, out.syncRevision)]);
    const kinds = results.map((r) => (r.kind === "refuse" ? r.refusal.code : r.kind)).sort();
    expect(kinds).toEqual(["SYNC_REVISION_MISMATCH", "applied"]);
    expect((await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { syncRevision: true } })).syncRevision).toBe(out.syncRevision + 1);
  }, 60_000);

  test("concurrency: a registration made while the push runs survives and is handed down by the next push", async () => {
    const tid = await swiss();
    const out = await checkout(tid);
    let regId = "";
    const res = await runPush(
      db as PrismaClient,
      { tournamentId: tid, payload: out.payload, userId: session.user.id, pushId: "race-reg-01", baseRevision: out.syncRevision, client: version, release: false },
      {
        // Another connection registers while the push holds its locks (the
        // public registration takes no tournament lock).
        afterDelete: async () => {
          regId = (await db.registration.create({ data: { email: "race@example.invalid", tournamentId: tid, playerData: { name: "Race, Rita" } } })).id;
        },
      },
    );
    expect(res.kind).toBe("applied");
    expect(await db.registration.findUnique({ where: { id: regId } })).not.toBeNull();
    const next = await push(tid, out.payload, out.syncRevision + 1);
    if (next.kind !== "applied") throw new Error(JSON.stringify(next));
    expect(next.answer.registrations.map((r) => r.id)).toEqual([regId]);
  }, 60_000);

  test("concurrency: a break-glass release during a push waits for it, then the old laptop is refused", async () => {
    const tid = await swiss();
    const out = await checkout(tid);
    let release: Promise<unknown> = Promise.resolve();
    const res = await runPush(
      db as PrismaClient,
      { tournamentId: tid, payload: out.payload, userId: session.user.id, pushId: "race-rel-01", baseRevision: out.syncRevision, client: version, release: false },
      {
        afterDelete: async () => {
          release = db.$transaction((tx) => releaseCheckoutTx(tx, { tournamentId: tid, byId: session.user.id, reason: "race" }));
          await new Promise((r) => setTimeout(r, 300));
        },
      },
    );
    expect(res.kind).toBe("applied");
    expect(await release).toMatchObject({ kind: "released", syncRevision: out.syncRevision + 2 });
    const t = await db.tournament.findUniqueOrThrow({ where: { id: tid }, select: { checkedOutAt: true } });
    expect(t.checkedOutAt).toBeNull();
    expect(await push(tid, out.payload, out.syncRevision + 1)).toMatchObject({ refusal: { code: "CHECKOUT_RELEASED" } });
  }, 60_000);

  test("an erasure executed online during the checkout is applied again to the pushed rows", async () => {
    const tid = await swiss(4, 1);
    const p = await db.player.findFirstOrThrow({ where: { tournamentId: tid }, orderBy: { startingRank: "asc" } });
    const fideId = `${RUN.slice(-6)}1`;
    await db.player.update({ where: { id: p.id }, data: { fideId, profileConsent: "OPT_IN" } });
    const out = await checkout(tid);
    const profile = await db.playerProfile.create({ data: { profileKey: `fide-${fideId}` } });
    await db.profileErasureRequest.create({
      data: { profileId: profile.id, signature: `${RUN}-sig`, executeAt: new Date(), executedAt: new Date(Date.now() + 1000) },
    });
    const res = await push(tid, out.payload, out.syncRevision);
    expect(res.kind).toBe("applied");
    const after = await db.player.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.name).toMatch(/^Anonym-/);
    expect(after.fideId).toBeNull();
    await db.profileErasureRequest.deleteMany({ where: { profileId: profile.id } });
  }, 60_000);

  test("a tournament finished offline: the completion clock is stamped and the completion hook fires", async () => {
    const tid = await swiss(4, 1);
    const out = await checkout(tid);
    const payload = overTheWire(out.payload) as unknown as Rec;
    (payload.tournament as Rec).status = "COMPLETED";
    const res = await push(tid, payload as unknown as SyncPayload, out.syncRevision);
    expect(res).toMatchObject({ kind: "applied", becameCompleted: true });
    const t = await db.tournament.findUniqueOrThrow({ where: { id: tid } });
    expect(t.status).toBe("COMPLETED");
    expect(t.completedAt).not.toBeNull();
    // Through the route the hook fires after the commit.
    vi.mocked(fireTournamentCompleted).mockClear();
    const tid2 = await swiss(4, 1);
    const out2 = await checkout(tid2);
    const p2 = overTheWire(out2.payload) as unknown as Rec;
    (p2.tournament as Rec).status = "COMPLETED";
    const r2 = await route("POST", tid2, "push", { payload: p2, baseRevision: out2.syncRevision, pushId: "finish-0001", client: version });
    expect(r2.status).toBe(200);
    expect(fireTournamentCompleted).toHaveBeenCalledWith(tid2);
  }, 60_000);

  test("the sync payload is the default backup plus each row's id: stripped of the ids it is the default output byte for byte", async () => {
    const tid = await swiss(6, 2);
    await db.registration.create({ data: { email: "b@example.invalid", tournamentId: tid, playerData: { name: "B" } } });
    const plain = (await buildBackupJson(tid)) as unknown as Rec;
    const withIds = (await buildBackupJson(tid, { syncIds: true })) as unknown as Rec;
    const strip = (v: unknown, top = false): unknown => {
      if (Array.isArray(v)) return v.map((x) => strip(x));
      if (v === null || typeof v !== "object") return v;
      return Object.fromEntries(
        Object.entries(v as Rec)
          .filter(([k]) => k !== "id" || top)
          .map(([k, x]) => [k, strip(x, k === "tournament")]),
      );
    };
    delete plain.exportedAt;
    delete withIds.exportedAt;
    expect(JSON.stringify(strip(withIds, false))).toBe(JSON.stringify(strip(plain, false)));
    // …and the default output names no row id but the tournament's.
    const players = plain.players as Rec[];
    expect(players.every((p) => !("id" in p))).toBe(true);
    expect((withIds.players as Rec[]).every((p) => typeof p.id === "string")).toBe(true);
  }, 60_000);

  test("timing: a 500-player Swiss with 11 rounds pushes within the TOURNAMENT_WRITE_TX budget", async () => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(11).build());
    created.push(t.id);
    await driver.addPlayersBulk(t.id, generatePlayers(500, { withEmails: true, ratingSpread: 2 }));
    const players = await db.player.findMany({ where: { tournamentId: t.id }, orderBy: { startingRank: "asc" }, select: { id: true } });
    for (let r = 1; r <= 11; r++) {
      const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: r, status: "COMPLETED" } });
      const shift = r;
      const order = players.map((_, i) => players[(i * 7 + shift) % players.length]);
      await db.pairing.createMany({
        data: Array.from({ length: 250 }, (_, b) => ({
          roundId: round.id,
          boardNumber: b + 1,
          whitePlayerId: order[2 * b].id,
          blackPlayerId: order[2 * b + 1].id,
          result: (["WHITE_WIN", "DRAW", "BLACK_WIN"] as const)[(b + r) % 3],
        })),
      });
    }
    await db.tournament.update({ where: { id: t.id }, data: { status: "IN_PROGRESS", completedAt: null } });
    const t0 = Date.now();
    const out = await checkout(t.id);
    const checkoutMs = Date.now() - t0;
    const payload = overTheWire(await buildSyncPayload(t.id)) as SyncPayload;
    const bytes = JSON.stringify(payload).length;
    const t1 = Date.now();
    const res = await push(t.id, payload, out.syncRevision);
    const pushMs = Date.now() - t1;
    expect(res.kind).toBe("applied");
    console.log(`[sync-timing] 500 players × 11 rounds: payload ${(bytes / 1024 / 1024).toFixed(2)} MB, checkout ${checkoutMs} ms, push ${pushMs} ms`);
    expect(pushMs).toBeLessThan(120_000);
  }, 300_000);
});
