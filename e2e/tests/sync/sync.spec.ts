/**
 * The offline sync between two servers on this PC (docs/plans/offline-single-binary.md,
 * Phase 3b, E). Run only by `./e2e/run.sh --driver sync` (e2e/sync/run-sync.sh):
 * one production build serves both — the HOSTED server ($E2E_SYNC_HOSTED_URL, a
 * throwaway PostgreSQL, OFFLINE_SYNC_ENABLED=true) and the OFFLINE server
 * ($E2E_SYNC_OFFLINE_URL, PGlite on a fresh data directory). The offline side is
 * driven through its UI (the "Offline & Sync" page, the chip); tournament play
 * (rounds, results) through the API, as everywhere in e2e.
 *
 * 1. The arbiter's story: token online → connect offline → take offline →
 *    online edit refused (409 + banner) → rounds offline → upload mid-event →
 *    the public page online shows them → a registration made online arrives
 *    offline → approved → check in → editable online, standings equal.
 * 2. A tournament created offline → uploaded → online, checked out.
 * 3. Released online (break-glass) → "released" offline → upload as new.
 * 4. An event as one unit: take offline, play, upload, check in; a tournament
 *    made inside it offline goes up with it; attach / detach refused (finding 74).
 * 4b. Another origin on this machine cannot drive the local routes; a foreign
 *    Host is refused (finding 71).
 * 5. A rating list downloaded from the hosted server → offline player search.
 * 5b. A league division taken offline: its own pages, JSON, league tabs and the
 *    kiosk match day answer on the laptop (team leagues, Phase 6 review m1).
 * Plus axe (WCAG 2 A/AA) of the page and no horizontal overflow at 375 / 768 / 1280.
 */
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { request as playwrightRequest, test, expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { createUserDirectly, getUserIdByEmail, offlineActivityRowsDirect, offlineUserStatCountDirect } from "../../helpers/db-admin";
import { mintApiToken } from "../../helpers/api-token";
import { attachToEvent, createEvent } from "../../helpers/events";
import { insertRatingList } from "../../helpers/rating-list-fixture";
import { uniqueEmail, uniqueId } from "../../helpers/unique-id";
import { waitForAnimationsToSettle } from "../../helpers/settle-animations";

test.skip(process.env.E2E_DRIVER !== "sync", "only through ./e2e/run.sh --driver sync");
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

const HOSTED = process.env.E2E_SYNC_HOSTED_URL ?? "http://localhost:3610";
const OFFLINE = process.env.E2E_SYNC_OFFLINE_URL ?? "http://127.0.0.1:3611";
const SHOTS = `${process.env.E2E_SYNC_OUT ?? "test-results"}/qa-offline-sync-binary`;
const RUN = uniqueId();
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

let hostedCtx: APIRequestContext;
let hosted: ApiDriver;
let offlineCtx: APIRequestContext;
let offline: ApiDriver;
let browserCtx: BrowserContext;
let page: Page;
let token: string;
/** The hosted account the offline app is connected with (its per-account activity log, docs/plans/offline-arbiter-activity.md). */
let arbiterId = "";
const arbiterName = `Sync Arbiter ${RUN}`;

/** The offline server's one-time sign-in link (printed at its start). */
function offlineSignInLink(): string {
  const log = readFileSync(String(process.env.E2E_SYNC_OFFLINE_LOG), "utf8");
  const m = /(http:\/\/127\.0\.0\.1:\d+\/api\/auth\/email-link\/verify\?token=\S+)/.exec(log);
  if (!m) throw new Error("no sign-in link in the offline server's log");
  const u = new URL(m[1]);
  return `${OFFLINE}${u.pathname}${u.search}`;
}

async function openSyncPage() {
  await page.goto(`${OFFLINE}/sync`);
  await expect(page.getByTestId("sync-connection-card")).toBeVisible({ timeout: 60_000 });
}

function localRow(id: string) {
  return page.locator(`[data-testid="sync-local-row"][data-id="${id}"]`);
}

async function rowAction(id: string, action: string, confirm = false) {
  await openSyncPage();
  const row = localRow(id);
  await row.locator(`[data-action="${action}"]`).click();
  if (confirm) await page.getByRole("alertdialog").getByRole("button").last().click();
}

async function expectStatus(id: string, status: string) {
  await expect
    .poll(
      async () => {
        await openSyncPage();
        return localRow(id).getAttribute("data-status");
      },
      { timeout: 60_000, intervals: [1000, 2000, 3000] },
    )
    .toBe(status);
}

async function playRound(driver: ApiDriver, tid: string): Promise<number> {
  const round = await driver.generateRound(tid);
  await driver.submitResults(tid, round.roundNumber, alternatingResults(round.pairings ?? []));
  return round.roundNumber;
}

async function expectNoAxe(selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

type ActivityRow = Awaited<ReturnType<typeof offlineActivityRowsDirect>>[number] & { appVersion: string | null };

/** The connected arbiter's activity rows on the hosted server (the helper's columns plus the app version). */
async function activity(): Promise<ActivityRow[]> {
  const rows = await offlineActivityRowsDirect(arbiterId);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const versions = (await db.query<{ appVersion: string | null }>(`SELECT "appVersion" FROM "OfflineActivity" WHERE "userId" = $1 ORDER BY at, id`, [arbiterId])).rows;
    return rows.map((r, i) => ({ ...r, appVersion: versions[i]?.appVersion ?? null }));
  } finally {
    await db.end();
  }
}

/** The rows of one kind (and target), for the record on failure. */
async function activityOf(kind: string, targetId?: string): Promise<ActivityRow[]> {
  return (await activity()).filter((r) => r.kind === kind && (targetId === undefined || r.targetId === targetId));
}

/** The installation every app row of this run carries (set by the first connect). */
let installationId = "";

/** Every row the real client caused: source app, this run's one installation, an app version. */
function expectFromApp(row: ActivityRow) {
  expect(row.source, JSON.stringify(row)).toBe("app");
  expect(row.installationId, JSON.stringify(row)).toBe(installationId);
  expect(row.appVersion, JSON.stringify(row)).toBeTruthy();
}

/** A successful tournament / event operation of the real client, with its target. */
async function expectTargetRow(kind: string, targetType: "tournament" | "event", targetId: string, opts: { name?: string | RegExp; device?: boolean } = {}) {
  await expect.poll(async () => (await activityOf(kind, targetId)).filter((r) => r.outcome === "ok").length, { timeout: 30_000 }).toBeGreaterThan(0);
  const rows = (await activityOf(kind, targetId)).filter((r) => r.outcome === "ok");
  for (const row of rows) {
    expectFromApp(row);
    expect(row).toMatchObject({ code: null, targetType, targetId });
    expect(row.status).toBeLessThan(300);
    expect(row.targetName ?? "", JSON.stringify(row)).not.toBe("");
    if (opts.name) expect(row.targetName ?? "").toMatch(opts.name);
    if (opts.device) expect(row.device ?? "", JSON.stringify(row)).not.toBe("");
  }
}

const standingsKey = (rows: { name?: string; playerName?: string; points?: number; score?: number }[]) =>
  rows.map((r) => `${r.name ?? r.playerName}:${r.points ?? r.score}`).join("|");

test.beforeAll(async ({ browser }) => {
  // Hosted: an arbiter with a READ_WRITE token.
  const email = uniqueEmail("sync-arbiter");
  await createUserDirectly({ email, name: arbiterName, password: "Sync-e2e-1234", role: "ARBITER" });
  hostedCtx = await playwrightRequest.newContext({ baseURL: HOSTED, extraHTTPHeaders: { Accept: "application/json" } });
  hosted = new ApiDriver(hostedCtx, HOSTED);
  await hosted.login(email, "Sync-e2e-1234");
  arbiterId = (await getUserIdByEmail(email)) ?? "";
  expect(arbiterId).not.toBe("");
  token = (await mintApiToken(hosted, { name: "venue laptop", scope: "READ_WRITE" })).token;

  // Offline: the local owner, through the one-time link — opened in the browser.
  browserCtx = await browser.newContext();
  await browserCtx.addCookies([{ name: "NEXT_LOCALE", value: "en", url: OFFLINE }, { name: "NEXT_LOCALE", value: "en", url: HOSTED }]);
  const signIn = await browserCtx.newPage();
  await signIn.goto(offlineSignInLink());
  await expect.poll(async () => (await browserCtx.cookies(OFFLINE)).some((c) => /session-token/.test(c.name)), { timeout: 60_000 }).toBe(true);
  await signIn.close();
  offlineCtx = await playwrightRequest.newContext({ baseURL: OFFLINE, extraHTTPHeaders: { Accept: "application/json" } });
  offline = new ApiDriver(offlineCtx, OFFLINE);
  offline.adoptCookies((await browserCtx.cookies(OFFLINE)).map((c) => `${c.name}=${c.value}`).join("\n"));
  page = await browserCtx.newPage();
});

test.afterAll(async () => {
  await browserCtx?.close();
  await hostedCtx?.dispose();
  await offlineCtx?.dispose();
});

let uploadedId = "";
/** Spec 1's tournament (checked in at its end) and spec 4's event (checked in at its end). */
let storyId = "";
let eventIdChecked = "";

test("1. connect, take offline, play, upload mid-event, registration handed down, check in", async () => {
  const slug = `sync-${RUN}`.toLowerCase();
  const name = `Sync Open ${RUN}`;
  const t = await hosted.createTournament(
    new TournamentBuilder().swiss().withName(name).withRounds(5).withPublicSlug(slug).withRegistration(true).build(),
  );
  await hosted.addPlayersBulk(t.id, generatePlayers(8));
  storyId = t.id;

  // Connect.
  await openSyncPage();
  await page.locator("#sync-server-url").fill(HOSTED);
  await page.locator("#sync-token").fill(token);
  await page.getByTestId("sync-connect-form").getByRole("button").click();
  await expect(page.getByTestId("sync-connected-as")).toContainText(arbiterName, { timeout: 30_000 });
  await expectNoAxe("main");
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/offline-page-connected-${vp.width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  // The hosted server logged the connect under this account: from the app (its x-openpairing-* headers), with its installation.
  const connects = await activityOf("connect");
  expect(connects.length, JSON.stringify(connects)).toBeGreaterThan(0);
  expect(connects[0]).toMatchObject({ outcome: "ok", status: 200, source: "app" });
  installationId = connects[0].installationId ?? "";
  expect(installationId).not.toBe("");
  for (const row of connects) expectFromApp(row);

  // Take offline.
  const remote = page.getByTestId("sync-take-offline");
  await remote.getByRole("searchbox").or(remote.locator("input")).first().fill(name);
  await remote.locator("form[role=search]").getByRole("button").click();
  const row = remote.getByTestId("sync-remote-row").filter({ hasText: name });
  await row.getByRole("button").click();
  await expect(row).toHaveAttribute("data-state", "held-here", { timeout: 30_000 });
  await expectStatus(t.id, "checked-out-clean");
  await expectTargetRow("checkout", "tournament", t.id, { name, device: true });

  // Online: refused, with the banner.
  const refused = await hosted.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
  expect(refused.status).toBe(409);
  expect((refused.body as { code?: string }).code).toBe("TOURNAMENT_CHECKED_OUT");

  // Two rounds offline, then "Upload now".
  await playRound(offline, t.id);
  await playRound(offline, t.id);
  await page.goto(`${OFFLINE}/tournaments/${t.id}`);
  await expect(page.getByTestId("local-sync-chip")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: `${SHOTS}/chip-en.png` });
  const t0 = Date.now();
  await openSyncPage();
  const status = await localRow(t.id).getAttribute("data-status");
  if (status === "checked-out-dirty") await rowAction(t.id, "push");
  await expectStatus(t.id, "checked-out-clean");
  test.info().annotations.push({ type: "push-ms", description: String(Date.now() - t0) });
  await expectTargetRow("push", "tournament", t.id, { name });

  // The public page online shows both rounds.
  const pub = await hostedCtx.get(`${HOSTED}/api/public/tournaments/${slug}/pairings.json?round=2`);
  expect(pub.status()).toBe(200);
  expect(JSON.stringify(await pub.json())).toMatch(/WHITE_WIN|BLACK_WIN|DRAW|1-0|0-1/);

  // A registration made online meanwhile (written as the public route does: a PENDING row).
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const regId = `creg${RUN}`.toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(25, "0"); // a cuid-shaped id, as the public route writes
  await db.query(
    `INSERT INTO "Registration" (id, email, status, "playerData", "tournamentId", "updatedAt") VALUES ($1, $2, 'PENDING', $3, $4, NOW())`,
    [regId, uniqueEmail("sync-reg"), JSON.stringify({ name: "Online, Olga", rating: 1500 }), t.id],
  );
  await db.end();

  // Round three, uploaded: the registration comes down.
  await playRound(offline, t.id);
  await expect
    .poll(
      async () => {
        await openSyncPage();
        if ((await localRow(t.id).getAttribute("data-status")) === "checked-out-dirty") await rowAction(t.id, "push");
        return (await offline.getRegistrations(t.id)).length;
      },
      { timeout: 60_000, intervals: [2000] },
    )
    .toBe(1);
  await offline.approveRegistration(t.id, regId);

  // Check in (confirmed), then online editable again with equal standings.
  const offlineStandings = standingsKey(await offline.getStandings(t.id));
  await rowAction(t.id, "checkin", true);
  await expectStatus(t.id, "checked-in");
  expect(standingsKey(await hosted.getStandings(t.id))).toBe(offlineStandings);
  expect((await hosted.getPlayers(t.id)).some((p) => p.name === "Online, Olga")).toBe(true);
  expect((await hosted.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(201);
  await expectTargetRow("checkin", "tournament", t.id, { name });
  // Every row so far is the app's (the status polls are a daily count, not rows), and a successful connect is stored at most once an hour.
  const all = await activity();
  for (const row of all) expectFromApp(row);
  expect(all.filter((r) => r.kind === "connect" && r.outcome === "ok")).toHaveLength(1);
  test.info().annotations.push({ type: "activity", description: `${all.length} rows; status polls ${await offlineUserStatCountDirect(arbiterId, "status")}` });
});

test("2. a tournament created offline is uploaded and stays checked out to this computer", async () => {
  const t = await offline.createTournament(new TournamentBuilder().swiss().withName(`Offline Cup ${RUN}`).withRounds(3).build());
  uploadedId = t.id;
  await offline.addPlayersBulk(t.id, generatePlayers(6));
  await playRound(offline, t.id);
  await expectStatus(t.id, "local-only");
  await rowAction(t.id, "upload");
  await expectStatus(t.id, "checked-out-clean");
  await expectTargetRow("upload", "tournament", t.id, { name: `Offline Cup ${RUN}`, device: true });
  const online = await hosted.rawRequest("GET", `/api/tournaments/${t.id}`);
  expect(online.status).toBe(200); // the same id online
  expect((await hosted.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(409);
});

test("3. released online → released here → uploaded as a new tournament", async () => {
  const release = await hosted.rawRequest("DELETE", `/api/tournaments/${uploadedId}/offline/checkout`, { reason: "laptop lost" });
  expect(release.status, JSON.stringify(release.body)).toBe(200);
  // The round's completion pushes in the background and learns of the release
  // itself; "Check status" (offered while it has not) asks the server.
  await playRound(offline, uploadedId);
  await openSyncPage();
  const check = localRow(uploadedId).locator('[data-action="fetchStatus"]');
  const askedServer = (await check.count()) > 0;
  if (askedServer) await check.click();
  await expectStatus(uploadedId, "released-by-server");
  await expect(localRow(uploadedId)).toContainText(/released/i);
  await page.screenshot({ path: `${SHOTS}/released-en.png`, fullPage: true });
  await expectNoAxe('[data-testid="sync-local-list"]');
  await rowAction(uploadedId, "uploadAsNew", true);
  // The local copy becomes the new online tournament (new id): the old row is gone.
  await expect
    .poll(async () => {
      await openSyncPage();
      return localRow(uploadedId).count();
    }, { timeout: 60_000 })
    .toBe(0);
  const online = (await hosted.rawRequest("GET", `/api/tournaments/${uploadedId}`)).body as { rounds?: unknown[] };
  expect(online).toBeTruthy(); // the original stays as it was online
  // The release was the arbiter's own, in the browser: a web row, no installation.
  const releases = await activityOf("release", uploadedId);
  expect(releases, JSON.stringify(releases)).toHaveLength(1);
  expect(releases[0]).toMatchObject({ outcome: "ok", source: "web", installationId: null, targetType: "tournament" });
  // The background push that learned of the release: the real client's refusal, logged with its code
  // (always when the app learned it by that push; "Check status" learns it through a status poll, a daily count, not a row).
  const refusals = (await activityOf("push", uploadedId)).filter((r) => r.outcome !== "ok");
  if (!askedServer) expect(refusals.length, JSON.stringify(refusals)).toBeGreaterThan(0);
  for (const row of refusals) {
    expectFromApp(row);
    expect(row).toMatchObject({ outcome: "refused", status: 409, code: "CHECKOUT_RELEASED", targetType: "tournament" });
  }
  // "Upload as new": one more upload, of a new tournament (a new id), from the same installation.
  const uploads = (await activityOf("upload")).filter((r) => r.outcome === "ok");
  expect(uploads.map((r) => r.targetId).filter((id) => id !== uploadedId).length, JSON.stringify(uploads)).toBe(1);
  for (const row of uploads) {
    expectFromApp(row);
    expect(row.device ?? "").not.toBe("");
    expect(row.targetName ?? "").toMatch(`Offline Cup ${RUN}`);
  }
});

test("4. an event as one unit: take offline, play, upload, check in", async () => {
  const event = await createEvent(hosted, { name: `Sync Event ${RUN}` });
  const ids: string[] = [];
  for (const n of [1, 2]) {
    const t = await hosted.createTournament(new TournamentBuilder().swiss().withName(`Sync Event T${n} ${RUN}`).withRounds(3).build());
    await hosted.addPlayersBulk(t.id, generatePlayers(6));
    await attachToEvent(hosted, t.id, event.id);
    ids.push(t.id);
  }
  await openSyncPage();
  const remote = page.getByTestId("sync-take-offline");
  await remote.getByRole("tab", { name: "Events" }).click();
  const row = remote.getByTestId("sync-remote-row").filter({ hasText: event.name });
  await row.getByRole("button").click();
  await expect(row).toHaveAttribute("data-state", "held-here", { timeout: 30_000 });
  await expectStatus(event.id, "checked-out-clean");
  // Online: the event's tournaments and the event itself are locked.
  expect((await hosted.rawRequest("POST", `/api/tournaments/${ids[0]}/rounds`)).status).toBe(409);
  await playRound(offline, ids[0]);
  await playRound(offline, ids[1]);
  // Finding 74: a tournament of the linked event cannot leave it here (the event link is the server's) …
  const detach = await offline.rawRequest("PUT", `/api/tournaments/${ids[0]}/event`, { eventId: null });
  expect(detach.status).toBe(409);
  expect((detach.body as { code?: string; block?: { code?: string } }).code).toBe("EVENT_LINKED");
  expect((detach.body as { block?: { code?: string } }).block?.code).toBe("OFFLINE_EVENT_LINKED");
  // … but a NEW tournament made here inside the event goes up with the event push (created online with its ids).
  const made = await offline.createTournament({
    ...new TournamentBuilder().swiss().withName(`Sync Event T3 ${RUN}`).withRounds(3).build(),
    eventId: event.id,
  } as never);
  await offline.addPlayersBulk(made.id, generatePlayers(4));
  await rowAction(event.id, "push");
  await expectStatus(event.id, "checked-out-clean");
  const online3 = await hosted.rawRequest("GET", `/api/tournaments/${made.id}`);
  expect(online3.status).toBe(200);
  expect((online3.body as { eventId?: string }).eventId).toBe(event.id);
  expect((await hosted.getPlayers(made.id)).length).toBe(4);
  ids.push(made.id);
  await rowAction(event.id, "checkin", true);
  await expectStatus(event.id, "checked-in");
  for (const id of ids) {
    expect(standingsKey(await hosted.getStandings(id))).toBe(standingsKey(await offline.getStandings(id)));
  }
  expect((await hosted.rawRequest("POST", `/api/tournaments/${ids[0]}/rounds`)).status).toBe(201);
  await expectTargetRow("checkout", "event", event.id, { name: event.name, device: true });
  await expectTargetRow("push", "event", event.id, { name: event.name });
  await expectTargetRow("checkin", "event", event.id, { name: event.name });
  eventIdChecked = event.id;
  // Finding 74: a tournament openpairing.org knows (spec 1's, checked in) keeps the server's event link: attaching it here is refused.
  const attach = await offline.rawRequest("PUT", `/api/tournaments/${storyId}/event`, { eventId: event.id });
  expect(attach.status, JSON.stringify(attach.body)).toBe(409);
  expect((attach.body as { code?: string }).code).toBe("ATTACH_LINKED");
  expect((attach.body as { block?: { workarounds?: { id: string; href?: string }[] } }).block?.workarounds?.[0]).toMatchObject({ id: "openSync", href: `/tournaments/${storyId}` });
});

test("4b. finding 71: a request from another origin on this machine cannot drive the local routes; a foreign Host is refused", async () => {
  // A page of ANOTHER program on this machine: a bare http server on another port of 127.0.0.1 — the
  // same SITE as the offline app, so the browser sends its SameSite=Lax session cookie along; only the
  // origin check stops it. (Not page.route: an intercepted page's cross-origin requests fail in Chromium.)
  const { createServer } = await import("node:http");
  const otherServer = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>other program</title>");
  });
  await new Promise<void>((resolve) => otherServer.listen(0, "127.0.0.1", resolve));
  const otherPort = (otherServer.address() as { port: number }).port;
  const other = await browserCtx.newPage();
  await other.goto(`http://127.0.0.1:${otherPort}/`);
  const body = JSON.stringify({ action: "forget", kind: "event", id: eventIdChecked });
  const answered = other.waitForResponse((r) => r.url() === `${OFFLINE}/api/offline/local/sync`);
  await other.evaluate(
    async ({ url, body }) => {
      await fetch(url, { method: "POST", body, credentials: "include", mode: "no-cors", headers: { "content-type": "text/plain" } }).catch(() => null);
    },
    { url: `${OFFLINE}/api/offline/local/sync`, body },
  );
  const res = await answered;
  // The session cookie is SameSite=Lax, so Chromium sends it on this same-site request (verified once with a bare
  // server: Playwright's request headers do not show the cookie of a no-cors request, the server receives it).
  expect((await browserCtx.cookies(OFFLINE)).find((c) => /session-token/.test(c.name))?.sameSite).toBe("Lax");
  expect(res.status()).toBe(403);
  // (The body of an opaque answer is not readable; the code CROSS_ORIGIN_REQUEST is pinned by request-guard.test.ts.)
  await other.close();
  otherServer.close();
  // Nothing happened: the event is still linked as checked in (not unlinked).
  await expectStatus(eventIdChecked, "checked-in");
  // The same request from the app's own origin works (the cookie and the action were fine: the origin was the refusal).
  await openSyncPage();
  const same = await page.evaluate(
    async ({ url, body }) => (await fetch(url, { method: "POST", body, credentials: "include", headers: { "content-type": "application/json" } })).status,
    { url: "/api/offline/local/sync", body },
  );
  expect(same).toBe(200);
  // Unlinked: the sync list no longer carries the event as checked in (an unlinked event is not listed).
  const list = (await offline.rawRequest("GET", "/api/offline/local/sync")).body as { entries?: { id: string; status: string }[] };
  expect(list.entries?.find((e) => e.id === eventIdChecked)?.status ?? "not listed").not.toBe("checked-in");

  // DNS rebinding: a request that names another host on the offline server's port is refused before any route.
  const { request: httpRequest } = await import("node:http");
  const status = await new Promise<number>((resolve, reject) => {
    const u = new URL(`${OFFLINE}/api/health`);
    const req = httpRequest({ host: u.hostname, port: u.port, path: u.pathname, headers: { host: `rebind.example:${u.port}` } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
  expect(status).toBe(403);
});

test("5. a rating list from the hosted server: download, then the offline player search finds it", async () => {
  const surname = `Zyncwald${RUN}`.replace(/[^A-Za-z]/g, "");
  const listId = await insertRatingList({
    type: "DWZ",
    entries: Array.from({ length: 50 }, (_, i) => ({ name: `${surname}, Player${i}`, rating: 1200 + i, pkz: `P${RUN}${i}`, club: "SC Sync" })),
  });
  await openSyncPage();
  const card = page.getByTestId("sync-rating-lists");
  const remoteList = card.getByTestId("sync-rating-remote");
  await expect(remoteList).toBeVisible({ timeout: 30_000 });
  const started = page.waitForResponse((r) => r.url().endsWith("/api/offline/local/rating-lists") && r.request().method() === "POST");
  await remoteList.locator("li").filter({ hasText: /50/ }).getByRole("button").first().click();
  const startRes = await started;
  expect(startRes.status(), await startRes.text()).toBeLessThan(300);
  await expect(card.getByTestId("sync-rating-local")).toBeVisible({ timeout: 120_000 });
  await expectNoAxe('[data-testid="sync-rating-lists"]');
  const search = await offline.rawRequest("GET", `/api/rating-lists/search?q=${surname}`);
  expect(search.status).toBe(200);
  expect(JSON.stringify(search.body)).toContain(surname);
  // One download row per list downloaded (the client's resumed / polled requests are not more rows) …
  const downloads = await activityOf("ratingListDownload", listId);
  expect(downloads, JSON.stringify(downloads)).toHaveLength(1);
  expectFromApp(downloads[0]);
  expect(downloads[0]).toMatchObject({ outcome: "ok", targetType: "ratingList", targetId: listId });
  expect(downloads[0].targetName).toMatch(/DWZ/);
  // … and the list card's loads and 1.5 s polls: at most one successful row an hour.
  const lists = (await activityOf("ratingListList")).filter((r) => r.outcome === "ok");
  expect(lists.length, JSON.stringify(lists)).toBe(1);
  expectFromApp(lists[0]);
  for (const row of await activity()) if (row.source === "app") expect(row.installationId).toBe(installationId);
});

test("5b. a league division taken offline: its own pages, JSON, tabs and the kiosk match day (team leagues, review m1)", async () => {
  // Hosted: a season with one published four-team division, its schedule, round 1 played.
  const season = await createEvent(hosted, { name: `Sync Season ${RUN}`, fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
  const name = `Sync Liga ${RUN}`;
  const t = await hosted.createTournament({
    ...new TournamentBuilder().rrTeam(1).withRounds(3).published().withName(name).build(),
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    eventId: season.id,
  } as never);
  await hosted.addPlayersBulk(t.id, generatePlayers(4));
  const players = await hosted.getPlayers(t.id);
  const teams: string[] = [];
  for (const [i, p] of players.entries()) {
    const team = await hosted.createTeam(t.id, { name: `${name} Team ${i + 1}` });
    await hosted.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    teams.push(team.id);
  }
  await hosted.generateRound(t.id);
  const r1 = await hosted.getRound(t.id, 1);
  await hosted.submitBoardResults(
    t.id,
    1,
    (r1.teamPairings ?? []).flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: "DRAW" }))),
  );
  const matchId = String(r1.teamPairings?.[0]?.id);
  // Online the division's pages answer (the control).
  expect((await hostedCtx.get(`${HOSTED}/api/public/tournaments/${t.id}/division.json`)).status()).toBe(200);

  // Take the division offline (a single tournament: the laptop holds no season).
  await openSyncPage();
  const remote = page.getByTestId("sync-take-offline");
  await remote.getByRole("searchbox").or(remote.locator("input")).first().fill(name);
  await remote.locator("form[role=search]").getByRole("button").click();
  const row = remote.getByTestId("sync-remote-row").filter({ hasText: name });
  await row.getByRole("button").click();
  await expect(row).toHaveAttribute("data-state", "held-here", { timeout: 30_000 });
  await expectStatus(t.id, "checked-out-clean");

  // Offline: the division's own JSON …
  const division = await offlineCtx.get(`${OFFLINE}/api/public/tournaments/${t.id}/division.json`);
  expect(division.status(), await division.text()).toBe(200);
  const body = (await division.json()) as { table: { rows: unknown[]; roundsCounted: number } | null; matchDays: unknown[] };
  expect(body.table?.rows).toHaveLength(4);
  expect(body.table?.roundsCounted).toBe(1);
  expect(body.matchDays.length).toBe(3);
  for (const path of ["statistics.json", `teams/${teams[0]}`, `matches/${matchId}`, "snapshot/matchday"]) {
    const res = await offlineCtx.get(`${OFFLINE}/api/public/tournaments/${t.id}/${path}`);
    expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
  }
  const matchday = (await (await offlineCtx.get(`${OFFLINE}/api/public/tournaments/${t.id}/snapshot/matchday`)).json()) as { variant: string; round?: number };
  expect(matchday.variant).toBe("matchday");
  expect(matchday.round).toBe(2);
  // … its pages with the league tabs …
  for (const path of ["division", "statistics", `teams/${teams[0]}`, `matches/${matchId}`]) {
    const res = await page.goto(`${OFFLINE}/public/tournaments/${t.id}/${path}`);
    expect(res?.status(), path).toBe(200);
  }
  await page.goto(`${OFFLINE}/public/tournaments/${t.id}/division`);
  await expect(page.getByTestId("division-table")).toBeVisible();
  await expect(page.getByTestId("public-nav").locator(`a[href$="/division"]`)).toHaveCount(1);
  // … and the kiosk match day, its header naming the match-day round (review m2).
  await page.goto(`${OFFLINE}/public/kiosk/${t.id}?views=matchday&rotate=0`);
  await expect(page.getByTestId("kiosk-match-card").first()).toBeVisible({ timeout: 30_000 });
  // The whole schedule is PAIRED: the highest paired round would be 3.
  await expect(page.locator("header.bg-kiosk-head .ksub")).toContainText(/Round 2\b/);
  // The season's own pages stay online only.
  await rowAction(t.id, "checkin", true);
  await expectStatus(t.id, "checked-in");
});

test("6. measurement: a 200 000-row FIDE list through the real importer; the app answers meanwhile", async () => {
  test.setTimeout(900_000);
  const N = Number(process.env.E2E_SYNC_BIG_LIST ?? 200_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const listId = `rl_big_${RUN}`;
  await db.query(`INSERT INTO "RatingList" (id, type, "validityPeriod", "playerCount") VALUES ($1, 'FIDE_RAPID', $2, $3)`, [listId, `big-${RUN}`, N]);
  await db.query(
    `INSERT INTO "RatingListEntry" (id, name, rating, "fideId", federation, "ratingListId")
     SELECT 'e' || $2 || '-' || g, 'Bigplayer' || g || ', Test', 1000 + g % 1800, (90000000 + g)::text, 'GER', $1 FROM generate_series(1, $3) g`,
    [listId, RUN, N],
  );
  await db.end();
  await openSyncPage();
  const card = page.getByTestId("sync-rating-lists");
  await card.getByTestId("sync-rating-remote").locator("li").filter({ hasText: `big-${RUN}` }).getByRole("button").first().click();
  const t0 = Date.now();
  const latencies: number[] = [];
  let done = false;
  while (!done && Date.now() - t0 < 800_000) {
    const s = Date.now();
    const res = await offline.rawRequest("GET", "/api/tournaments");
    latencies.push(Date.now() - s);
    expect(res.status).toBe(200);
    const lists = (await offline.rawRequest("GET", "/api/offline/local/rating-lists")).body as { local?: { remoteId: string; entryCount: number }[] };
    done = (lists.local ?? []).some((l) => l.remoteId === listId && l.entryCount === N);
    if (!done) await page.waitForTimeout(1000);
  }
  expect(done).toBe(true);
  const totalMs = Date.now() - t0;
  latencies.sort((a, b) => a - b);
  const line = `[p3b] ${N} rows: download + import ${totalMs} ms; GET /api/tournaments meanwhile p50 ${latencies[Math.floor(latencies.length / 2)]} ms, max ${latencies.at(-1)} ms (${latencies.length} samples)`;
  console.log(line);
  test.info().annotations.push({ type: "measurement", description: line });
  const search = await offline.rawRequest("GET", `/api/rating-lists/search?q=Bigplayer12345`);
  expect(JSON.stringify(search.body)).toContain("Bigplayer12345");
  // A big list streams in parts the client may resume: still one download row.
  const downloads = await activityOf("ratingListDownload", listId);
  expect(downloads, JSON.stringify(downloads)).toHaveLength(1);
  expectFromApp(downloads[0]);
  expect(downloads[0]).toMatchObject({ outcome: "ok", targetType: "ratingList" });
});
