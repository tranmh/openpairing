/**
 * The offline app's statistics on the server (docs/plans/offline-single-
 * binary.md, Phase 3c), over HTTP against the production build:
 *
 * - POST /api/offline/hello stores the installation once a day, answers the
 *   download manifest's release, refuses a bad body, and stores nothing
 *   while `offline.statsEnabled` is off (204);
 * - GET /download/file/<name> counts a started download and redirects to
 *   /downloads/<name> (no-store); a name not in the manifest is a 404;
 * - a sync call with the installation headers counts the operation;
 * - the CSV of the admin card (SUPER_ADMIN);
 * - in the offline profile all of it is 404;
 * - the per-account activity log (docs/plans/offline-arbiter-activity.md):
 *   an arbiter's checkout → push → check-in are three ok rows with the
 *   tournament and the installation; a second arbiter's checkout of the same
 *   tournament a refused row with ALREADY_CHECKED_OUT; status polls raise the
 *   account's day counter and write no row; a PLAYER gets 403
 *   ARBITER_ACCOUNT_REQUIRED on both rating-list routes (recorded); with the
 *   statistics off nothing is stored; deleting the account removes its rows;
 *   the CSV of the log (GET /api/offline/stats/activity.csv) is SUPER_ADMIN
 *   only (ADMIN / ARBITER 403, anonymous 401) and bounded to 366 days.
 *
 * Local only: the server under test is this run's own.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../../drivers/api-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import {
  createUserDirectly,
  deleteUserCascade,
  getAppSettingDirect,
  getOfflineInstallationDirect,
  getUserIdByEmail,
  offlineActivityRowsDirect,
  offlineStatCountDirect,
  offlineUserStatCountDirect,
} from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { lockOfflineSettings } from "../../../helpers/offline-settings-lock";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const OFFLINE_PROFILE = process.env.E2E_PROFILE === "offline";
const DOWNLOADS_DIR = process.env.OFFLINE_DOWNLOADS_DIR;
/** A version unique to this run (the daily rows are summed per version). */
const VERSION = `0.${Date.now() % 100000}.0-e2e${uniqueId().slice(-4)}`.replace(/[^0-9A-Za-z.+-]/g, "");
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

const hello = (ctx: APIRequestContext, body: unknown) => ctx.post(`${BASE_URL}/api/offline/hello`, { data: body, headers: { "content-type": "application/json" } });

async function superAdmin(playwright: { request: { newContext(o: object): Promise<APIRequestContext> } }) {
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
  const email = `stats-super-${uniqueId()}@test.local`;
  await createUserDirectly({ email, name: "Stats Super", password: "Test123!", role: "SUPER_ADMIN" });
  const driver = new ApiDriver(ctx, BASE_URL);
  await driver.login(email, "Test123!");
  return { ctx, driver };
}

async function setSetting(admin: ApiDriver, key: string, value: boolean | null) {
  const res = await admin.rawRequest("PUT", "/api/admin/settings", { key, value });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

test.describe("offline statistics — offline profile", () => {
  test.skip(!OFFLINE_PROFILE, "the offline profile's 404s");
  test("hello, download counter and CSV are 404", async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: BASE_URL });
    expect((await hello(ctx, { installationId: randomUUID(), appVersion: "0.1.0", os: "linux-x64", locale: "de" })).status()).toBe(404);
    expect((await ctx.get("/download/file/x.exe", { maxRedirects: 0 })).status()).toBe(404);
    expect((await ctx.get("/api/offline/stats/daily.csv")).status()).toBe(404);
    await ctx.dispose();
  });

  test("the activity log's CSV and pages are 404, also for a SUPER_ADMIN", async ({ playwright }) => {
    const su = await superAdmin(playwright);
    try {
      expect((await su.ctx.get("/api/offline/stats/activity.csv")).status()).toBe(404);
      for (const path of ["/admin/offline/arbiters", "/admin/offline/arbiters/someone"]) {
        expect((await su.ctx.get(path, { maxRedirects: 0, headers: { accept: "text/html" } })).status(), path).toBe(404);
      }
    } finally {
      await su.ctx.dispose();
    }
  });
});

test.describe("offline statistics — hosted", () => {
  test.skip(OFFLINE_PROFILE, "hosted only");
  test.describe.configure({ mode: "serial" });
  let admin: { ctx: APIRequestContext; driver: ApiDriver };
  const snapshots: Record<string, string | null> = {};
  let release: (() => void) | undefined;

  // Both settings are global: held under the cross-worker lock from the
  // snapshot to its restore (helpers/offline-settings-lock.ts).
  test.beforeAll(async ({ playwright }) => {
    release = await lockOfflineSettings();
    for (const key of ["offline.statsEnabled", "offline.syncEnabled"]) snapshots[key] = await getAppSettingDirect(key);
    admin = await superAdmin(playwright);
  });
  test.afterAll(async () => {
    try {
      if (admin) for (const [key, v] of Object.entries(snapshots)) await setSetting(admin.driver, key, v === null ? null : v === "true");
      if (DOWNLOADS_DIR) rmSync(path.join(DOWNLOADS_DIR, "manifest.json"), { force: true });
      await admin?.ctx.dispose();
    } finally {
      release?.();
    }
  });

  test("hello: stored once a day, the same answer again, bad bodies refused, nothing stored while off", async ({ playwright }) => {
    await setSetting(admin.driver, "offline.statsEnabled", true);
    const ctx = await playwright.request.newContext({ baseURL: BASE_URL });
    const id = randomUUID();
    const body = { installationId: id, appVersion: VERSION, os: "win-x64", locale: "fr" };
    const first = await hello(ctx, body);
    expect(first.status()).toBe(200);
    expect(first.headers()["cache-control"]).toBe("no-store");
    const answer = await first.json();
    expect(Object.keys(answer).sort()).toEqual(["downloadUrl", "latestVersion"]);
    const second = await hello(ctx, body);
    expect(await second.json()).toEqual(answer);
    expect(await getOfflineInstallationDirect(id)).toMatchObject({ helloCount: 1, syncCount: 0, appVersion: VERSION, os: "win-x64", locale: "fr" });
    expect(await offlineStatCountDirect("hello", VERSION)).toBe(1);

    expect((await hello(ctx, { ...body, extra: 1 })).status()).toBe(400);
    expect((await hello(ctx, { ...body, os: "mac" })).status()).toBe(400);
    expect((await hello(ctx, { ...body, pad: "x".repeat(2000) })).status()).toBe(413);

    await setSetting(admin.driver, "offline.statsEnabled", false);
    const other = randomUUID();
    const off = await hello(ctx, { ...body, installationId: other });
    expect(off.status()).toBe(204);
    expect(await getOfflineInstallationDirect(other)).toBeNull();
    await setSetting(admin.driver, "offline.statsEnabled", true);
    await ctx.dispose();
  });

  test("download counter: counted redirect for a manifest file; anything else 404", async ({ playwright }) => {
    test.skip(!DOWNLOADS_DIR, "the server needs OFFLINE_DOWNLOADS_DIR (e2e/run.sh sets one)");
    mkdirSync(DOWNLOADS_DIR!, { recursive: true });
    const name = `OpenPairing-${VERSION}-win-x64.exe`;
    writeFileSync(
      path.join(DOWNLOADS_DIR!, "manifest.json"),
      JSON.stringify({
        schema: 1,
        version: VERSION,
        commit: "abc1234",
        builtAt: "2026-12-17T10:00:00.000Z",
        files: [{ target: "win-x64", name, size: 1000, sha256: "a".repeat(64), signed: false }],
        checksums: `SHA256SUMS-${VERSION}.txt`,
      }),
    );
    const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { "user-agent": BROWSER } });
    // The manifest read is cached up to 30 s per server: wait until this run's manifest is the one served.
    await expect
      .poll(async () => (await ctx.get(`/download/file/${name}`, { maxRedirects: 0 })).status(), { timeout: 40_000, intervals: [1_000] })
      .toBe(302);
    const before = await offlineStatCountDirect("download", VERSION, "win-x64");
    const res = await ctx.get(`/download/file/${name}`, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers()["location"]).toMatch(new RegExp(`/downloads/${name.replace(/[.+]/g, "\\$&")}$`));
    expect(res.headers()["cache-control"]).toBe("no-store");
    expect(await offlineStatCountDirect("download", VERSION, "win-x64")).toBe(before + 1);

    // A resume and a robot: redirected, not counted.
    expect((await ctx.get(`/download/file/${name}`, { maxRedirects: 0, headers: { range: "bytes=5000-" } })).status()).toBe(302);
    expect((await ctx.get(`/download/file/${name}`, { maxRedirects: 0, headers: { "user-agent": "curl/8.5.0" } })).status()).toBe(302);
    expect(await offlineStatCountDirect("download", VERSION, "win-x64")).toBe(before + 1);

    for (const bad of ["manifest.json", "..%2Fmanifest.json", "OpenPairing-0.0.1-old-win-x64.exe", "%2F%2Fevil.example%2Fx"]) {
      const r = await ctx.get(`/download/file/${bad}`, { maxRedirects: 0 });
      expect(r.status(), bad).toBe(404);
      expect(r.headers()["location"]).toBeUndefined();
    }
    // The page's button points at the counted path.
    const page = await ctx.get("/download", { headers: { accept: "text/html" } });
    expect(await page.text()).toContain(`/download/file/${name}`);
    await ctx.dispose();
  });

  test("a sync call with the installation headers counts the operation; without them nothing", async ({ driver }) => {
    await setSetting(admin.driver, "offline.syncEnabled", true);
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    const id = randomUUID();
    const headers = { "x-openpairing-installation": id, "x-openpairing-app-version": VERSION, "x-openpairing-os": "linux-x64" };
    const before = await offlineStatCountDirect("status", VERSION, "linux-x64");
    const res = await admin.driver.rawRequest("GET", `/api/tournaments/${t.id}/offline/status`, undefined, headers);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await getOfflineInstallationDirect(id)).toMatchObject({ syncCount: 1, helloCount: 0, appVersion: VERSION, os: "linux-x64" });
    expect(await offlineStatCountDirect("status", VERSION, "linux-x64")).toBe(before + 1);
    expect((await admin.driver.rawRequest("GET", `/api/tournaments/${t.id}/offline/status`)).status).toBe(200);
    expect(await getOfflineInstallationDirect(id)).toMatchObject({ syncCount: 1 });
  });

  test("the CSV of the admin card: SUPER_ADMIN only", async ({ driver }) => {
    const res = await admin.driver.rawRequest("GET", "/api/offline/stats/daily.csv");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect([401, 403]).toContain((await driver.rawRequest("GET", "/api/offline/stats/daily.csv")).status);
  });
});

type Account = { ctx: APIRequestContext; driver: ApiDriver; email: string; id: string };

async function account(playwright: { request: { newContext(o: object): Promise<APIRequestContext> } }, role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN"): Promise<Account> {
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
  const email = `activity-${role.toLowerCase()}-${uniqueId()}@test.local`;
  await createUserDirectly({ email, name: `Activity ${role}`, password: "Test123!", role });
  const driver = new ApiDriver(ctx, BASE_URL);
  await driver.login(email, "Test123!");
  return { ctx, driver, email, id: (await getUserIdByEmail(email))! };
}

// Same file as the statistics above, run after it in the same worker; like
// it, the describe holds the offline settings lock from its snapshot to the
// restore, so no other spec changes the two settings in between.
test.describe("offline activity log — hosted (docs/plans/offline-arbiter-activity.md)", () => {
  test.skip(OFFLINE_PROFILE, "hosted only (the offline profile records nothing: its sync routes are 404)");
  test.describe.configure({ mode: "serial" });
  const snapshots: Record<string, string | null> = {};
  let admin: Account;
  let arbiter: Account;
  let second: Account;
  let player: Account;
  const installation = randomUUID();
  const app = { "x-openpairing-installation": installation, "x-openpairing-app-version": "0.9.0-e2eact", "x-openpairing-os": "linux-x64" };
  let release: (() => void) | undefined;

  test.beforeAll(async ({ playwright }) => {
    release = await lockOfflineSettings();
    for (const key of ["offline.statsEnabled", "offline.syncEnabled"]) snapshots[key] = await getAppSettingDirect(key);
    admin = await account(playwright, "SUPER_ADMIN");
    await setSetting(admin.driver, "offline.statsEnabled", true);
    await setSetting(admin.driver, "offline.syncEnabled", true);
    arbiter = await account(playwright, "ARBITER");
    second = await account(playwright, "ARBITER");
    player = await account(playwright, "PLAYER");
  });
  test.afterAll(async () => {
    try {
      if (admin) for (const [key, v] of Object.entries(snapshots)) await setSetting(admin.driver, key, v === null ? null : v === "true");
      for (const a of [arbiter, second, player]) if (a) await deleteUserCascade(a.email).catch(() => undefined);
      for (const a of [admin, arbiter, second, player]) await a?.ctx.dispose();
    } finally {
      release?.();
    }
  });

  test("checkout → refused second checkout → push → check-in; status polls are a counter", async () => {
    const t = await arbiter.driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await arbiter.driver.addPlayersBulk(t.id, generatePlayers(4));
    const collab = await arbiter.driver.rawRequest("POST", `/api/tournaments/${t.id}/collaborators`, { userId: second.id, permission: "FULL" });
    expect(collab.status, JSON.stringify(collab.body)).toBeLessThan(300);
    const sync = (who: Account, method: string, sub: string, body?: unknown) =>
      who.driver.rawRequest(method, `/api/tournaments/${t.id}/offline/${sub}`, body, app);

    const out = await sync(arbiter, "POST", "checkout", { device: "Venue laptop" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const { payload, serverVersion } = out.body as { payload: unknown; serverVersion: unknown };

    const taken = await sync(second, "POST", "checkout", { device: "Other laptop" });
    expect(taken.status).toBe(409);
    expect((taken.body as { code: string }).code).toBe("ALREADY_CHECKED_OUT");

    const push = await sync(arbiter, "POST", "push", { payload, baseRevision: 1, pushId: `e2e-act-${uniqueId()}`, client: serverVersion });
    expect(push.status, JSON.stringify(push.body)).toBe(200);
    const checkin = await sync(arbiter, "POST", "checkin", { baseRevision: 2, pushId: `e2e-act-in-${uniqueId()}`, client: serverVersion });
    expect(checkin.status, JSON.stringify(checkin.body)).toBe(200);

    const target = { targetType: "tournament", targetId: t.id, installationId: installation, source: "app" };
    expect(await offlineActivityRowsDirect(arbiter.id)).toEqual([
      expect.objectContaining({ kind: "checkout", outcome: "ok", status: 200, device: "Venue laptop", ...target }),
      expect.objectContaining({ kind: "push", outcome: "ok", status: 200, ...target }),
      expect.objectContaining({ kind: "checkin", outcome: "ok", status: 200, ...target }),
    ]);
    expect(await offlineActivityRowsDirect(second.id)).toEqual([
      expect.objectContaining({ kind: "checkout", outcome: "refused", status: 409, code: "ALREADY_CHECKED_OUT", device: "Other laptop", ...target }),
    ]);

    const polls = await offlineUserStatCountDirect(arbiter.id, "status");
    for (let i = 0; i < 3; i++) expect((await sync(arbiter, "GET", "status")).status).toBe(200);
    // The dashboard banner (no app headers) is not an offline interaction.
    expect((await arbiter.driver.rawRequest("GET", `/api/tournaments/${t.id}/offline/status`)).status).toBe(200);
    expect(await offlineUserStatCountDirect(arbiter.id, "status")).toBe(polls + 3);
    expect(await offlineActivityRowsDirect(arbiter.id)).toHaveLength(3);
  });

  test("rating lists need an arbiter account: a PLAYER gets 403 on both routes, recorded", async () => {
    const get = (who: Account, path: string) => who.driver.rawRequest("GET", path, undefined, app);
    const list = await get(player, "/api/offline/rating-lists");
    expect(list.status).toBe(403);
    expect((list.body as { code: string }).code).toBe("ARBITER_ACCOUNT_REQUIRED");
    const download = await get(player, "/api/offline/rating-lists/anyid/download");
    expect(download.status).toBe(403);
    expect((download.body as { code: string }).code).toBe("ARBITER_ACCOUNT_REQUIRED");
    expect(await offlineActivityRowsDirect(player.id)).toEqual([
      expect.objectContaining({ kind: "ratingListList", outcome: "refused", status: 403, code: "ARBITER_ACCOUNT_REQUIRED" }),
      expect.objectContaining({ kind: "ratingListDownload", outcome: "refused", status: 403, code: "ARBITER_ACCOUNT_REQUIRED", targetType: "ratingList", targetId: "anyid" }),
    ]);

    const before = (await offlineActivityRowsDirect(arbiter.id)).length;
    expect((await get(arbiter, "/api/offline/rating-lists")).status).toBe(200);
    // Asked again within the hour (the binary's card polls during a download): still one row.
    expect((await get(arbiter, "/api/offline/rating-lists")).status).toBe(200);
    const after = await offlineActivityRowsDirect(arbiter.id);
    expect(after.slice(before)).toEqual([expect.objectContaining({ kind: "ratingListList", outcome: "ok" })]);
  });

  test("activity.csv: SUPER_ADMIN gets the arbiter's rows; ADMIN and ARBITER 403; anonymous 401", async ({ playwright }) => {
    const res = await admin.ctx.get(`/api/offline/stats/activity.csv?userId=${encodeURIComponent(arbiter.id)}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["cache-control"]).toBe("no-store");
    const lines = (await res.text()).replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines[0]).toBe("at,userId,userEmail,kind,outcome,status,code,source,installationId,appVersion,os,device,targetType,targetId,targetName");
    const rows = lines.slice(1);
    expect(rows.length).toBe((await offlineActivityRowsDirect(arbiter.id)).length);
    expect(rows.every((r) => r.includes(`,${arbiter.id},${arbiter.email},`))).toBe(true);
    expect(rows.some((r) => r.includes(",checkout,ok,200,") && r.includes(`,${installation},`) && r.includes("Venue laptop"))).toBe(true);
    // The second arbiter's refusal is in the all-accounts file.
    const all = await (await admin.ctx.get("/api/offline/stats/activity.csv")).text();
    expect(all).toContain(`,${second.id},${second.email},checkout,refused,409,ALREADY_CHECKED_OUT,`);
    expect((await admin.ctx.get("/api/offline/stats/activity.csv?from=2025-01-01&to=2026-12-31")).status()).toBe(400);

    const plainAdmin = await account(playwright, "ADMIN");
    try {
      expect((await plainAdmin.ctx.get("/api/offline/stats/activity.csv")).status()).toBe(403);
    } finally {
      await deleteUserCascade(plainAdmin.email).catch(() => undefined);
      await plainAdmin.ctx.dispose();
    }
    expect((await arbiter.ctx.get("/api/offline/stats/activity.csv")).status()).toBe(403);
    const anonymous = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
    expect((await anonymous.get("/api/offline/stats/activity.csv")).status()).toBe(401);
    await anonymous.dispose();
  });

  test("statistics off: nothing is stored", async () => {
    await setSetting(admin.driver, "offline.statsEnabled", false);
    try {
      const rows = (await offlineActivityRowsDirect(player.id)).length;
      const polls = await offlineUserStatCountDirect(arbiter.id, "status");
      expect((await player.driver.rawRequest("GET", "/api/offline/rating-lists", undefined, app)).status).toBe(403);
      const t = await arbiter.driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
      expect((await arbiter.driver.rawRequest("GET", `/api/tournaments/${t.id}/offline/status`, undefined, app)).status).toBe(200);
      expect(await offlineActivityRowsDirect(player.id)).toHaveLength(rows);
      expect(await offlineUserStatCountDirect(arbiter.id, "status")).toBe(polls);
    } finally {
      await setSetting(admin.driver, "offline.statsEnabled", true);
    }
  });

  test("deleting the account removes its rows and counters", async () => {
    expect((await offlineActivityRowsDirect(arbiter.id)).length).toBeGreaterThan(0);
    expect(await offlineUserStatCountDirect(arbiter.id, "status")).toBeGreaterThan(0);
    await deleteUserCascade(arbiter.email);
    await deleteUserCascade(player.email);
    expect(await offlineActivityRowsDirect(arbiter.id)).toEqual([]);
    expect(await offlineUserStatCountDirect(arbiter.id, "status")).toBe(0);
    expect(await offlineActivityRowsDirect(player.id)).toEqual([]);
  });
});
