/**
 * The checkout of a tournament to the offline app, in the browser
 * (docs/plans/offline-single-binary.md, Phase 3a, finding 54). Default
 * (hosted) profile; the runtime setting `offline.syncEnabled` is switched on
 * by the spec through the admin settings route and restored afterwards.
 *
 * 1. The banner on the dashboard pages of a checked-out tournament
 *    (overview, players, pairings, standings, settings — the layout renders
 *    it once): holder, device, since, last push; axe WCAG 2 A/AA; no
 *    horizontal page overflow at 375 / 768 / 1280 px; de / en / ar.
 * 2. A blocked action ("Next Round") shows the explained block in
 *    BlockedActionDialog with the workaround and NO acknowledge button.
 * 3. A READ_ONLY (foreign) arbiter sees the banner, no Release.
 * 4. The public pages: registration works; the portal's result buttons
 *    answer the "run on site" explanation.
 * 5. "Release" as the owner: the dialog explains the consequence, requires
 *    the reason, releases; the banner is gone; editing works again.
 * 6. Admin → System: the switch, and the list of open checkouts with
 *    Release; switched off, a tournament without a checkout has no sync
 *    route (404), one checked out keeps its routes (finding 56 (4)).
 *
 * Screenshots under test-results/qa-offline-sync/.
 * Run: ./e2e/run.sh --driver ui --start-dev -- tests/ui/offline-sync/
 */
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createUserDirectly, getAppSettingDirect } from "../../../helpers/db-admin";
import { uniqueEmail, uniqueId } from "../../../helpers/unique-id";
import { lockOfflineSettings } from "../../../helpers/offline-settings-lock";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { FIRST_LOAD_TIMEOUT, completeRound, openPage } from "../refactor-parity/parity-helpers";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const KEY = "offline.syncEnabled";
const SHOTS = "test-results/qa-offline-sync";
const DEVICE = "Venue laptop 2";
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const PAGES = ["", "/players", "/pairings", "/standings", "/edit"] as const; // /edit = the settings

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.skip(process.env.E2E_PROFILE === "offline", "the server half of the sync: hosted profile only");
test.describe.configure({ mode: "serial" });

let admin: { ctx: APIRequestContext; driver: ApiDriver; email: string };
let snapshot: string | null = null;
let release: (() => void) | undefined;

async function setSync(value: boolean | null) {
  const res = await admin.driver.rawRequest("PUT", "/api/admin/settings", { key: KEY, value });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function setLocale(page: Page, locale: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
}

async function expectNoAxeViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A published Swiss of six players (emails), round 1 played if `played`, else open. */
async function tournament(driver: TournamentDriver, { played }: { played: boolean }) {
  const slug = `sync-ui-${uniqueId()}`.toLowerCase();
  const t = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(5).withPublicSlug(slug).withRegistration(true).withResultEntryMode("DIRECT_SUBMIT").build(),
  );
  await driver.addPlayersBulk(t.id, generatePlayers(6, { withEmails: true }));
  await driver.publishTournament(t.id, true);
  await driver.generateRound(t.id);
  if (played) await completeRound(driver, t.id, 1);
  return { id: t.id, slug };
}

async function checkout(driver: TournamentDriver, tid: string) {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/offline/checkout`, { device: DEVICE });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { payload: Record<string, unknown>; syncRevision: number; serverVersion: unknown };
}

async function loginInNewContext(browser: Browser, email: string, locale = "en"): Promise<Page> {
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  await ctx.addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
  const page = await ctx.newPage();
  await page.goto("/login", { timeout: FIRST_LOAD_TIMEOUT });
  await page.getByRole("tab", { name: /^(Passwort|Password)$/ }).click();
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("Test123!");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

// `offline.syncEnabled` is global: held under the cross-worker lock from the
// snapshot to its restore (helpers/offline-settings-lock.ts).
test.beforeAll(async ({ playwright }) => {
  release = await lockOfflineSettings();
  snapshot = await getAppSettingDirect(KEY);
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
  const email = `sync-ui-super-${uniqueId()}@test.local`;
  await createUserDirectly({ email, name: "Sync Super", password: "Test123!", role: "SUPER_ADMIN" });
  const driver = new ApiDriver(ctx, BASE_URL);
  await driver.login(email, "Test123!");
  admin = { ctx, driver, email };
  await setSync(true);
});

test.afterAll(async () => {
  try {
    if (!admin) return;
    await setSync(snapshot === null ? null : snapshot === "true");
    await admin.ctx.dispose();
  } finally {
    release?.();
  }
});

test("the banner on every dashboard page; axe, viewports, de / en / ar; a blocked action; read-only arbiter; public pages; Release", async ({
  driver,
  arbiter,
  page,
  browser,
  portalDriver,
}) => {
  test.setTimeout(900_000);
  const t = await tournament(driver, { played: true });
  await checkout(driver, t.id);

  // ── 1. the banner on every dashboard page, once ──
  await setLocale(page, "en");
  for (const sub of PAGES) {
    await openPage(page, `/tournaments/${t.id}${sub}`, () => page.getByTestId("checkout-banner"));
    const banner = page.getByTestId("checkout-banner");
    await expect(banner).toHaveCount(1);
    await expect(banner).toContainText(arbiter.name);
    await expect(banner).toContainText(DEVICE);
    await expect(banner).toContainText(/No upload yet|not uploaded|no push/i);
    await expect(page.getByTestId("checkout-release")).toBeVisible();
  }
  await expectNoAxeViolations(page, '[data-testid="checkout-banner"]');

  // The last push shows once the laptop uploaded.
  const status = await driver.rawRequest("GET", `/api/tournaments/${t.id}/offline/status`);
  expect(status.status).toBe(200);

  for (const locale of ["de", "en", "ar"] as const) {
    await setLocale(page, locale);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await openPage(page, `/tournaments/${t.id}`, () => page.getByTestId("checkout-banner"));
      await expect(page.getByTestId("checkout-banner")).toContainText(DEVICE);
      expect(await pageOverflow(page), `${locale} ${vp.width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/banner-${locale}-${vp.width}.png` });
    }
    await expectNoAxeViolations(page, '[data-testid="checkout-banner"]');
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await setLocale(page, "en");

  // ── 2. a blocked action: explained, a workaround, no acknowledge ──
  const refused = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
  expect(refused.status).toBe(409);
  const block = (refused.body as { block: { code: string; reason: string } }).block;
  expect(block.code).toBe("TOURNAMENT_CHECKED_OUT");
  await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /Next Round$/ }));
  await page.getByRole("button", { name: /Next Round$/ }).click();
  const dialog = page.getByTestId("blocked-action-dialog");
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("blocked-action-reason")).toHaveText(block.reason);
  await expect(page.getByTestId("blocked-action-accept")).toHaveCount(0);
  await expect(page.getByTestId("blocked-workaround-openCheckout")).toBeVisible();
  await expectNoAxeViolations(page, '[data-testid="blocked-action-dialog"]');
  await page.screenshot({ path: `${SHOTS}/blocked-dialog-en.png` });
  await page.getByTestId("blocked-action-cancel").click();
  expect((await driver.getTournament(t.id)).rounds).toBeGreaterThanOrEqual(1);
  const r2 = await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`);
  expect(r2.status).toBe(404);

  // ── 3. a foreign (READ_ONLY) arbiter: banner, no Release ──
  const foreignEmail = uniqueEmail("sync-ui-foreign");
  await createUserDirectly({ email: foreignEmail, name: "Foreign Fiona", password: "Test123!", role: "ARBITER" });
  const foreign = await loginInNewContext(browser, foreignEmail);
  await openPage(foreign, `/tournaments/${t.id}`, () => foreign.getByTestId("checkout-banner"));
  await expect(foreign.getByTestId("checkout-banner")).toContainText(DEVICE);
  await expect(foreign.getByTestId("checkout-release")).toHaveCount(0);
  await expectNoAxeViolations(foreign, '[data-testid="checkout-banner"]');
  await foreign.context().close();

  // ── 4. public pages: registration works; the portal's result answers "run on site" ──
  const open = await tournament(driver, { played: false });
  const players = await driver.getPlayers(open.id);
  const round = await driver.getRound(open.id, 1);
  const game = (round.pairings ?? []).find((p) => p.blackPlayerId)!;
  const me = players.find((p) => p.id === game.whitePlayerId)!;
  await checkout(driver, open.id);

  const visitor = await browser.newContext({ baseURL: BASE_URL });
  await visitor.addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE_URL }]);
  const pub = await visitor.newPage();
  await pub.goto(`/public/tournaments/${open.slug}`, { timeout: FIRST_LOAD_TIMEOUT });
  await expect(pub.getByTestId("checkout-banner")).toHaveCount(0);
  await visitor.close();
  // Registration (a portal sign-in first, as every registrant).
  await portalDriver.authenticateAsPlayer(open.slug, uniqueEmail("sync-ui-reg"), open.id);
  await page.goto(`/public/tournaments/${open.slug}/register`, { timeout: FIRST_LOAD_TIMEOUT });
  await expect(page.locator("#name")).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  await page.locator("#name").fill("Late, Lena");
  await page.getByLabel("Accept privacy notice").check();
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText("Registration submitted! The arbiter will review it.")).toBeVisible({ timeout: 30_000 });
  expect((await driver.getRegistrations(open.id)).length).toBe(1);

  // The portal: the white player of board 1 claims a win.
  await portalDriver.authenticateAsPlayer(open.slug, String((me as { email?: string }).email), open.id);
  // The portal's first-visit tour (portal-onboarding.tsx) is a modal: mark it seen.
  await page.context().addInitScript((tid) => window.localStorage.setItem(`portal_seen_${tid}`, "1"), open.id);
  await page.goto(`/public/tournaments/${open.slug}/portal`, { timeout: FIRST_LOAD_TIMEOUT });
  const won = page.getByRole("button", { name: /I won/i }).first();
  await expect(won).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  await won.click();
  await expect(page.getByText(/run on site right now with the offline app/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/portal-run-on-site-en.png` });
  await driver.rawRequest("DELETE", `/api/tournaments/${open.id}/offline/checkout`, { reason: "spec cleanup" });

  // ── 5. Release as the owner ──
  await openPage(page, `/tournaments/${t.id}`, () => page.getByTestId("checkout-release"));
  await page.getByTestId("checkout-release").click();
  const confirm = page.getByTestId("checkout-release-confirm");
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("alertdialog")).toContainText(/upload|laptop/i);
  await expect(confirm).toBeDisabled();
  await expectNoAxeViolations(page, '[role="alertdialog"]');
  await page.getByTestId("checkout-release-reason").fill("The laptop broke");
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: `${SHOTS}/release-dialog-en.png` });
  await confirm.click();
  await expect(page.getByTestId("checkout-banner")).toHaveCount(0, { timeout: 30_000 });
  // Editing works again.
  const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
  expect(generated.status, JSON.stringify(generated.body)).toBe(201);
});

test("Admin → System: the switch and the open checkouts (finding 56 (4) / (5))", async ({ driver, browser }) => {
  test.setTimeout(300_000);
  const kept = await tournament(driver, { played: true });
  const none = await tournament(driver, { played: true });
  await checkout(driver, kept.id);

  const sys = await loginInNewContext(browser, admin.email);
  await openPage(sys, "/admin/system", () => sys.getByTestId("offline-sync-toggle"));
  const list = sys.getByTestId("open-checkouts");
  await expect(list).toBeVisible();
  const row = list.getByTestId("open-checkout-row").filter({ hasText: DEVICE }).filter({ has: sys.locator(`a[href="/tournaments/${kept.id}"]`) });
  await expect(row).toHaveCount(1);
  await expectNoAxeViolations(sys, '[data-testid="open-checkouts"]');

  // Off: no new checkout, no route of a tournament without a checkout; the open one keeps working.
  await expect(sys.getByTestId("offline-sync-toggle")).toHaveText(/Turn off|Ausschalten/);
  await sys.getByTestId("offline-sync-toggle").click();
  await expect(sys.getByTestId("offline-sync-toggle")).toHaveText(/Turn on|Einschalten/, { timeout: 30_000 });
  expect(await getAppSettingDirect(KEY)).toBe("false");
  // A setting is cached up to 30 s per process (src/lib/app-settings.ts): poll.
  await expect
    .poll(async () => (await driver.rawRequest("GET", `/api/tournaments/${none.id}/offline/status`)).status, { timeout: 45_000 })
    .toBe(404);
  expect((await driver.rawRequest("POST", `/api/tournaments/${none.id}/offline/checkout`, { device: "x" })).status).toBe(404);
  expect((await driver.rawRequest("GET", `/api/tournaments/${none.id}/offline/status`)).status).toBe(404);
  expect((await driver.rawRequest("GET", `/api/tournaments/${kept.id}/offline/status`)).status).toBe(200);
  await sys.reload();
  await expect(sys.getByTestId("open-checkouts")).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  // After a reload the switch shows what is stored (read fresh, not from a cache).
  await expect(sys.getByTestId("offline-sync-toggle")).toHaveText(/Turn on|Einschalten/);
  await sys.screenshot({ path: `${SHOTS}/admin-system-off-en.png`, fullPage: true });

  // Release from the list (lost laptop).
  const keptRow = sys.getByTestId("open-checkout-row").filter({ has: sys.locator(`a[href="/tournaments/${kept.id}"]`) });
  await keptRow.getByTestId("checkout-release").click();
  await sys.getByTestId("checkout-release-reason").fill("Lost laptop");
  await sys.getByTestId("checkout-release-confirm").click();
  await expect(keptRow).toHaveCount(0, { timeout: 30_000 });
  expect((await driver.rawRequest("GET", `/api/tournaments/${kept.id}/offline/status`)).status).toBe(404);

  // On again.
  await sys.getByTestId("offline-sync-toggle").click();
  await expect(sys.getByTestId("offline-sync-toggle")).toHaveText(/Turn off|Ausschalten/, { timeout: 30_000 });
  expect(await getAppSettingDirect(KEY)).toBe("true");
  // A setting is cached up to 30 s per process (src/lib/app-settings.ts): poll.
  await expect
    .poll(async () => (await driver.rawRequest("GET", `/api/tournaments/${none.id}/offline/status`)).status, { timeout: 45_000 })
    .toBe(200);
  await sys.context().close();
});
