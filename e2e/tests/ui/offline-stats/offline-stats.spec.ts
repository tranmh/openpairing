/**
 * Phase 3c (docs/plans/offline-single-binary.md), the screens:
 *
 * - hosted: Admin → System, card "Offline version" (SUPER_ADMIN): the
 *   statistics switch, the tables (or the empty state), the CSV link; axe,
 *   375 / 768 / 1280, en / de / ar (RTL); the local hello routes are 404;
 * - offline profile: the hello switch on Offline & Sync (off survives a
 *   reload, back on), the first-start notice beside the demo data ("Got it"
 *   closes it for good); axe, the three widths. The hello itself is off in
 *   every test run (OPENPAIRING_HELLO=off): the switch is shown as "off for
 *   this run" — what the page says and stores is the subject here; the
 *   hello's network behaviour is the unit tests' and the binary driver's.
 *
 * Run: `./e2e/run.sh --driver ui -- tests/ui/offline-stats/` and with `--profile offline`.
 * Screenshots under test-results/qa-offline-stats/.
 */
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";
import { getAppSettingDirect, restoreAppSettingDirect } from "../../../helpers/db-admin";
import { lockOfflineSettings } from "../../../helpers/offline-settings-lock";

const OFFLINE = process.env[OFFLINE_PROFILE_VAR] === "offline";
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = "test-results/qa-offline-stats";
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

async function gotoSettled(page: Page, path: string) {
  const res = await page.goto(path);
  await page.waitForEvent("framenavigated", { timeout: 5000 }).catch(() => null);
  await page.waitForLoadState("load");
  return res;
}

async function signInPage(page: Page, who: RoleIdentity, locale: string) {
  const { cookies } = await who.context.storageState();
  await page.context().addCookies(cookies);
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
}

async function expectNoAxe(page: Page, selector: string) {
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

/** No horizontal page overflow at the three widths; with `axeSelector`, axe at each width too (a table scrolls only when narrow). */
async function noOverflow(page: Page, name: string, axeSelector?: string) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    // The chart measures its box (ResizeObserver) and redraws a frame after the resize: poll.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
        message: `${name} ${vp.width}px: no horizontal overflow`,
        timeout: 5_000,
      })
      .toBeLessThanOrEqual(0);
    if (axeSelector) await expectNoAxe(page, axeSelector);
    await page.screenshot({ path: `${SHOTS}/${name}-${vp.width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("hosted: Admin → System, the card 'Offline version' — en / de / ar, three widths, axe, the switch", async ({ page, roleFactory }) => {
  test.skip(OFFLINE, "the hosted card");
  // `offline.statsEnabled` is global: held under the cross-worker lock from
  // the snapshot to its restore (helpers/offline-settings-lock.ts).
  const release = await lockOfflineSettings();
  let snapshot: string | null | undefined;
  let su: RoleIdentity | undefined;
  try {
    snapshot = await getAppSettingDirect("offline.statsEnabled");
    su = await roleFactory("SUPER_ADMIN");
    expect((await su.driver.rawRequest("GET", "/api/offline/local/hello")).status).toBe(404);
    // One contact of a test installation, so the card shows its tables (not
    // the empty state): the daily table scrolls at 375 px and must be a
    // focusable region there (axe scrollable-region-focusable).
    expect((await su.driver.rawRequest("PUT", "/api/admin/settings", { key: "offline.statsEnabled", value: true })).status).toBe(200);
    const contact = await page.request.post("/api/offline/hello", {
      data: { installationId: randomUUID(), appVersion: `0.${Date.now() % 100000}.0-e2eui`, os: "linux-x64", locale: "de" },
      headers: { "content-type": "application/json" },
    });
    expect(contact.status()).toBe(200);
    for (const locale of ["en", "de", "ar"]) {
      await signInPage(page, su, locale);
      expect((await gotoSettled(page, "/admin/system"))?.status()).toBe(200);
      const card = page.getByTestId("offline-stats-card");
      await expect(card).toBeVisible({ timeout: 60_000 });
      await expect(card.getByTestId("offline-stats-toggle")).toBeVisible();
      await expect(card.getByTestId("offline-stats-totals")).toBeVisible();
      await expect(card.getByTestId("offline-stats-daily")).toBeVisible();
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await noOverflow(page, `admin-card-${locale}`, '[data-testid="offline-stats-card"]');
    }

    // The switch: off, stored, shown after a reload; then back on.
    await signInPage(page, su, "en");
    await gotoSettled(page, "/admin/system");
    const toggle = page.getByTestId("offline-stats-toggle");
    const wasOn = /off/i.test((await toggle.textContent()) ?? "");
    await toggle.click();
    await expect.poll(() => getAppSettingDirect("offline.statsEnabled")).toBe(wasOn ? "false" : "true");
    await page.reload();
    await expect(page.getByTestId("offline-stats-toggle")).toHaveText(wasOn ? /on/i : /off/i, { timeout: 60_000 });
  } finally {
    try {
      if (snapshot !== undefined) await restoreAppSettingDirect("offline.statsEnabled", snapshot);
      if (su) await deleteUserCascade(su.email);
    } finally {
      release();
    }
  }
});

test("offline: the hello switch on Offline & Sync and the first-start notice — three widths, axe", async ({ page, roleFactory }) => {
  test.skip(!OFFLINE, "offline profile only (--profile offline)");
  const admin = await roleFactory("ADMIN");
  try {
    await signInPage(page, admin, "en");
    // The first-start notice beside the demo data, until "Got it".
    await gotoSettled(page, "/tournaments");
    const notice = page.getByTestId("hello-notice");
    await expect(notice).toBeVisible({ timeout: 60_000 });
    await expectNoAxe(page, '[data-testid="hello-notice"]');
    await noOverflow(page, "notice");

    await gotoSettled(page, "/sync");
    const card = page.getByTestId("sync-hello");
    await expect(card).toBeVisible({ timeout: 60_000 });
    // Off for this run by the environment (no request ever leaves a test run).
    await expect(card.getByTestId("sync-hello-state")).toHaveAttribute("data-on", "false");
    await expectNoAxe(page, '[data-testid="sync-hello"]');
    await noOverflow(page, "sync-hello");

    // The stored switch: off survives a reload, then on again.
    const toggle = card.getByTestId("sync-hello-toggle");
    await expect(toggle).toHaveText(/Switch off/);
    await toggle.click();
    await expect(page.getByTestId("sync-hello-toggle")).toHaveText(/Switch on/);
    await page.reload();
    await expect(page.getByTestId("sync-hello-toggle")).toHaveText(/Switch on/, { timeout: 60_000 });
    await page.getByTestId("sync-hello-toggle").click();
    await expect(page.getByTestId("sync-hello-toggle")).toHaveText(/Switch off/);

    // "Got it" closes the notice for good.
    await page.getByTestId("hello-notice-ok").first().click();
    await expect(page.getByTestId("hello-notice")).toHaveCount(0);
    await gotoSettled(page, "/tournaments");
    await expect(page.getByTestId("demo-data-offer").or(page.getByTestId("demo-data-loaded"))).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("hello-notice")).toHaveCount(0);
  } finally {
    await deleteUserCascade(admin.email);
  }
});
