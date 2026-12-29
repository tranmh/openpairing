/**
 * Offline sync of a single tournament — the server half
 * (docs/plans/offline-single-binary.md, Phase 3a), over HTTP against the dev
 * server:
 *
 * - the routes exist only while the runtime setting `offline.syncEnabled` is
 *   on (a SUPER_ADMIN switches it; restored afterwards), and never in the
 *   offline profile;
 * - checkout → every arbiter family refused with the explained 409
 *   TOURNAMENT_CHECKED_OUT (settings, player add, round generation, result
 *   entry, pairing edit, round delete, conversion, restore, delete, move) →
 *   a public registration still works → a portal result submission is
 *   refused "run on site" → push (a round made on the laptop) → the public
 *   page shows it → check-in → editing works again;
 * - a stale revision; break-glass, then the old laptop's push refused;
 *   a read-only arbiter cannot check out.
 *
 * The laptop is simulated: its payload is the checkout's payload with a
 * round added, as the binary would push it.
 */
import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../../drivers/api-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createUserDirectly, getAppSettingDirect } from "../../../helpers/db-admin";
import { uniqueEmail, uniqueId } from "../../../helpers/unique-id";
import { lockOfflineSettings } from "../../../helpers/offline-settings-lock";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { createEvent, attachToEvent } from "../../../helpers/events";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const OFFLINE_PROFILE = process.env.E2E_PROFILE === "offline";
const KEY = "offline.syncEnabled";

type Rec = Record<string, unknown>;

/** A row id as the database makes them (the sync payload's id rule). */
function rowId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "c";
  for (let i = 0; i < 24; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

async function superAdmin(playwright: { request: { newContext(o: object): Promise<APIRequestContext> } }) {
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
  const email = `sync-super-${uniqueId()}@test.local`;
  await createUserDirectly({ email, name: "Sync Super", password: "Test123!", role: "SUPER_ADMIN" });
  const driver = new ApiDriver(ctx, BASE_URL);
  await driver.login(email, "Test123!");
  return { ctx, driver };
}

async function setSync(admin: ApiDriver, value: boolean | null) {
  const res = await admin.rawRequest("PUT", "/api/admin/settings", { key: KEY, value });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** The nine sync columns of Tournament / Event (src/lib/offline/sync-columns.ts, SYNC_COLUMN_NAMES). */
const SYNC_COLUMNS = [
  "checkedOutAt", "checkedOutById", "checkedOutDevice", "syncRevision", "lastPushAt", "syncState",
  "remoteId", "remoteBaseUrl", "remoteRevision",
];

/** Every key anywhere in a JSON answer that is a sync column (finding 51: must be none). */
function syncKeysIn(body: unknown, path = "$"): string[] {
  if (Array.isArray(body)) return body.flatMap((v, i) => syncKeysIn(v, `${path}[${i}]`));
  if (body && typeof body === "object") {
    return Object.entries(body as Rec).flatMap(([k, v]) => [
      ...(SYNC_COLUMNS.includes(k) ? [`${path}.${k}`] : []),
      ...syncKeysIn(v, `${path}.${k}`),
    ]);
  }
  return [];
}

const offline = (driver: TournamentDriver, method: string, tid: string, sub: string, body?: unknown) =>
  driver.rawRequest(method, `/api/tournaments/${tid}/offline/${sub}`, body);

/** A published Swiss of six players with round 1 played and registration open. */
async function playedSwiss(driver: TournamentDriver) {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).withPublicSlug().withRegistration(true).build());
  await driver.addPlayersBulk(t.id, generatePlayers(6, { withEmails: true }));
  const r1 = await driver.generateRound(t.id);
  await driver.submitResults(
    t.id,
    1,
    (r1.pairings ?? []).filter((p) => p.blackPlayerId).map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
  );
  await driver.updateTournament(t.id, { visibility: "PUBLISHED" });
  return { tid: t.id, slug: (t.publicSlug as string) || t.id };
}

/** The laptop's work: round 2 paired by hand into the payload. */
function withRoundTwo(payload: Rec): { payload: Rec; pairingIds: string[] } {
  const next = structuredClone(payload);
  const rounds = next.rounds as Rec[];
  const r1 = rounds[0];
  const players = (next.players as Rec[]).map((p) => p.startingRank as number).sort((a, b) => a - b);
  const pairingIds: string[] = [];
  const pairings = [] as Rec[];
  for (let i = 0; i + 1 < players.length; i += 2) {
    const id = rowId();
    pairingIds.push(id);
    pairings.push({ ...((r1.pairings as Rec[])[0]), id, boardNumber: i / 2 + 1, whitePlayerRank: players[i + 1], blackPlayerRank: players[i], result: "NOT_PLAYED", onlineGame: undefined });
  }
  rounds.push({ ...r1, id: rowId(), roundNumber: 2, status: "PAIRED", pairings, teamPairings: [], excludedRounds: [] });
  return { payload: next, pairingIds };
}

test.describe("offline sync — server routes", () => {
  test.describe.configure({ mode: "serial" });
  let admin: { ctx: APIRequestContext; driver: ApiDriver };
  let snapshot: string | null = null;
  let release: (() => void) | undefined;

  // `offline.syncEnabled` is global: held under the cross-worker lock from
  // the snapshot to its restore (helpers/offline-settings-lock.ts), so the
  // statistics specs never see it off, nor this one on, meanwhile.
  test.beforeAll(async ({ playwright }) => {
    release = await lockOfflineSettings();
    snapshot = await getAppSettingDirect(KEY);
    admin = await superAdmin(playwright);
  });
  test.afterAll(async () => {
    try {
      // Back to what was stored (no row = the environment decides).
      if (admin) await setSync(admin.driver, snapshot === null ? null : snapshot === "true");
      await admin?.ctx.dispose();
    } finally {
      release?.();
    }
  });

  test("setting off → every sync route is 404; in the offline profile they are 404 even when on", async ({ driver }) => {
    const { tid } = await playedSwiss(driver);
    await setSync(admin.driver, false);
    for (const [m, sub] of [["POST", "checkout"], ["DELETE", "checkout"], ["POST", "push"], ["POST", "checkin"], ["GET", "status"]] as const) {
      expect((await offline(driver, m, tid, sub, {})).status, `${m} ${sub}`).toBe(404);
    }
    if (OFFLINE_PROFILE) {
      await setSync(admin.driver, true);
      expect((await offline(driver, "POST", tid, "checkout", { device: "x" })).status).toBe(404);
    }
  });

  test("no answer of the platform carries a sync column — setting off, and while checked out (finding 51)", async ({ driver }) => {
    const { tid, slug } = await playedSwiss(driver);
    const event = await createEvent(driver);
    expect(syncKeysIn(event), "POST /api/events").toEqual([]);
    await attachToEvent(driver, tid, event.id);

    const answers = async (label: string) => {
      const reads: [string, string, unknown?][] = [
        ["GET", `/api/tournaments/${tid}`],
        ["GET", `/api/events/${event.id}`],
        ["PUT", `/api/events/${event.id}`, { name: `${event.name} renamed`, publicSlug: event.publicSlug }],
        ["GET", `/api/public/tournaments/${slug}/tournament.json`],
        ["GET", `/api/public/tournaments/${slug}/info.json`],
        ["GET", `/api/public/events/${event.publicSlug}`],
        ["GET", `/api/tournaments`],
      ];
      for (const [method, path, body] of reads) {
        const res = await driver.rawRequest(method, path, body);
        expect(res.status, `${label}: ${method} ${path} ${JSON.stringify(res.body)}`).toBeLessThan(300);
        expect(syncKeysIn(res.body), `${label}: ${method} ${path}`).toEqual([]);
      }
    };

    await setSync(admin.driver, false);
    const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { name: "No sync keys" });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(syncKeysIn(put.body), "PUT /api/tournaments/[id]").toEqual([]);
    const created = await driver.rawRequest("POST", "/api/tournaments", new TournamentBuilder().swiss().withRounds(3).build());
    expect(syncKeysIn(created.body), "POST /api/tournaments").toEqual([]);
    await answers("setting off");

    if (OFFLINE_PROFILE) return; // a binary is never a sync server: no checkout to read through
    await setSync(admin.driver, true);
    const out = await offline(driver, "POST", tid, "checkout", { device: "Leak check" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    await answers("checked out");
    // Reads through the mutation guard (its owner check) still answer while checked out.
    for (const sub of ["registrations", "backups", "audit", "export/backup", "check-ins", "collaborators"]) {
      const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/${sub}`);
      expect(res.status, `GET ${sub}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(200);
      // The sync's own audit entries (`meta.offlineSync`: checkout, push, release) name
      // their revision on purpose; no ordinary entry may carry a sync column.
      const body = sub === "audit"
        ? { items: ((res.body as { items: { payload?: { meta?: Rec } }[] }).items ?? []).filter((i) => !i.payload?.meta?.offlineSync) }
        : res.body;
      expect(syncKeysIn(body), `GET ${sub}`).toEqual([]);
    }
    const release = await offline(driver, "DELETE", tid, "checkout", { reason: "leak check done" });
    expect(release.status).toBe(200);
  });

  test("checkout → online edits refused → registration works → portal result refused → push → public round → check-in", async ({
    driver,
    portalDriver,
  }) => {
    test.skip(OFFLINE_PROFILE, "a binary is never a sync server");
    await setSync(admin.driver, true);
    const { tid, slug } = await playedSwiss(driver);
    const other = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(other.id, generatePlayers(2));

    const out = await offline(driver, "POST", tid, "checkout", { device: "Venue laptop" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const { payload, syncRevision, serverVersion } = out.body as { payload: Rec; syncRevision: number; serverVersion: Rec };
    expect(syncRevision).toBe(1);

    // Every family of arbiter writes: the explained, not acknowledgeable block.
    const players = await driver.getPlayers(tid);
    const r1 = await driver.getRound(tid, 1);
    const pairing = (r1.pairings ?? []).find((p) => p.blackPlayerId)!;
    const attempts: [string, string, unknown?][] = [
      ["PUT", `/api/tournaments/${tid}`, { name: "Renamed online" }],
      ["POST", `/api/tournaments/${tid}/players`, { name: "Online, Otto", ratingNational: 1500 }],
      ["POST", `/api/tournaments/${tid}/rounds?force=1`],
      ["PATCH", `/api/tournaments/${tid}/rounds/1`, { results: [{ pairingId: pairing.id, result: "DRAW" }] }],
      ["PATCH", `/api/tournaments/${tid}/rounds/1/pairings`, { deletions: [pairing.id] }],
      ["DELETE", `/api/tournaments/${tid}/rounds/1`],
      ["PUT", `/api/tournaments/${tid}`, { action: "convertType", targetType: "KNOCKOUT", cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] }],
      ["POST", `/api/tournaments/${tid}/restore`, payload],
      ["DELETE", `/api/tournaments/${tid}?confirmSlug=${slug}`],
      ["POST", `/api/tournaments/${other.id}/players/move`, { destinationTournamentId: tid, playerIds: [(await driver.getPlayers(other.id))[0].id] }],
      ["PATCH", `/api/tournaments/${tid}/players/${players[0].id}`, { active: false }],
    ];
    for (const [method, path, body] of attempts) {
      const res = await driver.rawRequest(method, path, body);
      expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBe(409);
      const b = res.body as { code?: string; block?: { overridable?: boolean; reason?: string } };
      expect(b.code, `${method} ${path}`).toBe("TOURNAMENT_CHECKED_OUT");
      expect(b.block?.overridable).toBe(false);
      expect(b.block?.reason).toContain("Venue laptop");
    }

    // A public registration still works.
    const email = uniqueEmail("sync-reg");
    await portalDriver.authenticateAsPlayer(slug, email, tid);
    const reg = await portalDriver.submitRegistration(slug, { name: "Online, Olga", ratingNational: 1600 });
    expect(reg.status).toBe("PENDING");

    // A portal result submission: refused with the explanation.
    await portalDriver.authenticateAsPlayer(slug, players[0].email as string, tid);
    const submit = await portalDriver.rawRequest("POST", `/api/public/tournaments/${slug}/results`, {
      pairingId: pairing.id,
      playerId: pairing.whitePlayerId,
      claimedResult: "WHITE_WIN",
    });
    expect(submit.status).toBe(409);
    expect((submit.body as Rec).code).toBe("TOURNAMENT_CHECKED_OUT");

    // Status for the banner and the binary.
    const status = await offline(driver, "GET", tid, "status");
    expect(status.body).toMatchObject({ checkedOut: true, device: "Venue laptop", syncRevision: 1 });

    // Push the laptop's round 2; the online registration comes back once.
    const { payload: pushed, pairingIds } = withRoundTwo(payload);
    const push = await offline(driver, "POST", tid, "push", { payload: pushed, baseRevision: 1, pushId: `e2e-${uniqueId()}`, client: serverVersion });
    expect(push.status, JSON.stringify(push.body)).toBe(200);
    const answer = push.body as { syncRevision: number; registrations: Rec[] };
    expect(answer.syncRevision).toBe(2);
    expect(answer.registrations.map((r) => r.id)).toEqual([reg.id]);

    // Stale revision.
    const stale = await offline(driver, "POST", tid, "push", { payload: pushed, baseRevision: 1, pushId: `e2e-${uniqueId()}`, client: serverVersion });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "SYNC_REVISION_MISMATCH", syncRevision: 2 });

    // The public page shows the pushed round with the laptop's ids.
    const pub = await driver.rawRequest("GET", `/api/public/tournaments/${slug}/pairings.json`);
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).toContain(pairingIds[0]);

    // Check in without changes; editing works again.
    const checkin = await offline(driver, "POST", tid, "checkin", { baseRevision: 2, pushId: `e2e-in-${uniqueId()}`, client: serverVersion });
    expect(checkin.status, JSON.stringify(checkin.body)).toBe(200);
    const edit = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${players[0].id}`, { active: false });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
  });

  test("break-glass by the owner, then the old laptop's push is refused CHECKOUT_RELEASED", async ({ driver }) => {
    test.skip(OFFLINE_PROFILE, "a binary is never a sync server");
    await setSync(admin.driver, true);
    const { tid } = await playedSwiss(driver);
    const out = await offline(driver, "POST", tid, "checkout", { device: "Lost laptop" });
    expect(out.status).toBe(200);
    const { payload, serverVersion } = out.body as { payload: Rec; serverVersion: Rec };
    const release = await offline(driver, "DELETE", tid, "checkout", { reason: "laptop lost on the train" });
    expect(release.status, JSON.stringify(release.body)).toBe(200);
    const push = await offline(driver, "POST", tid, "push", { payload, baseRevision: 1, pushId: `e2e-${uniqueId()}`, client: serverVersion });
    expect(push.status).toBe(409);
    expect(push.body).toMatchObject({ code: "CHECKOUT_RELEASED", reason: "laptop lost on the train" });
    // Editing works again.
    const players = await driver.getPlayers(tid);
    expect((await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${players[1].id}`, { active: false })).status).toBe(200);
  });

  test("a read-only (foreign) arbiter cannot check out", async ({ driver, arbiterFactory }) => {
    test.skip(OFFLINE_PROFILE, "a binary is never a sync server");
    await setSync(admin.driver, true);
    const { tid } = await playedSwiss(driver);
    const foreign = await arbiterFactory();
    const res = await offline(foreign.driver, "POST", tid, "checkout", { device: "Foreign laptop" });
    expect(res.status).toBe(403);
    // The status is readable for every arbiter (read access).
    expect((await offline(foreign.driver, "GET", tid, "status")).body).toMatchObject({ checkedOut: false });
  });
});
