/**
 * The binary's "Offline & Sync" page (docs/plans/offline-single-binary.md,
 * Phase 3b, B) without a server to sync with: what the page shows before a
 * connection, the nav entry, axe, the three widths and three locales. The
 * flows against a real hosted server are `./e2e/run.sh --driver sync`
 * (e2e/tests/sync/). Runs in both profiles:
 *
 * - `./e2e/run.sh --driver ui --profile offline -- tests/ui/offline-sync/sync-page.spec.ts`
 * - hosted (default profile): `/sync` and `/api/offline/local/*` do not exist; no nav entry.
 *
 * Screenshots under test-results/qa-offline-sync-page/.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";

const OFFLINE = process.env[OFFLINE_PROFILE_VAR] === "offline";
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = "test-results/qa-offline-sync-page";
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

/**
 * `next dev` reloads a page once right after its HMR socket connects (seen on every page of the offline
 * dev server, `/tournaments` too, also with the request guard switched off — not the page's doing). An
 * axe run or an evaluate in between loses its context: wait for that reload, if it comes.
 */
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

test("hosted: no /sync page, no local sync routes, no nav entry", async ({ page, roleFactory }) => {
  test.skip(OFFLINE, "the hosted contract");
  const admin = await roleFactory("ADMIN");
  try {
    for (const path of ["connection", "remote", "sync", "rating-lists"]) {
      expect((await admin.driver.rawRequest("GET", `/api/offline/local/${path}`)).status, path).toBe(404);
    }
    await signInPage(page, admin, "en");
    // Finding 72: a real 404, decided in the proxy before the dashboard
    // layout streams (src/lib/offline/request-guard.ts, OFFLINE_ONLY_PAGES).
    for (const path of ["/sync", "/sync/anything"]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }
    expect((await admin.driver.rawRequest("GET", "/sync")).status).toBe(404);
    await expect(page.getByTestId("sync-connection-card")).toHaveCount(0);
    await page.goto("/tournaments");
    await expect(page.locator('a[href="/sync"]')).toHaveCount(0);
  } finally {
    await deleteUserCascade(admin.email);
  }
});

test("offline: the page before a connection — en / de / ar, 375 / 768 / 1280, axe", async ({ page, roleFactory }) => {
  test.skip(!OFFLINE, "offline profile only (--profile offline)");
  const admin = await roleFactory("ADMIN");
  try {
    for (const locale of ["en", "de", "ar"]) {
      await signInPage(page, admin, locale);
      // Finding 72: the page exists in this profile (status, not only content).
      expect((await gotoSettled(page, "/sync"))?.status()).toBe(200);
      await expect(page.getByTestId("sync-connection-card")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("sync-connect-form")).toBeVisible();
      await expect(page.locator("#sync-server-url")).toHaveValue("https://openpairing.org");
      await expect(page.getByTestId("sync-local-list")).toBeVisible();
      await expect(page.getByTestId("sync-rating-lists")).toBeVisible();
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expectNoAxe(page, "main");
      for (const vp of VIEWPORTS) {
        await page.setViewportSize(vp);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${locale} ${vp.width}px: no horizontal overflow`).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `${SHOTS}/sync-page-${locale}-${vp.width}.png`, fullPage: true });
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    // A wrong token is refused with an explanation, nothing stored.
    await signInPage(page, admin, "en");
    await page.goto("/sync");
    await page.locator("#sync-server-url").fill("http://127.0.0.1:9");
    await page.locator("#sync-token").fill("not-a-token");
    await page.getByTestId("sync-connect-form").getByRole("button").click();
    await expect(page.getByText(/opk_|token/i).first()).toBeVisible();
    await expect(page.getByTestId("sync-connected-as")).toHaveCount(0);

    // The nav entry (in "More" on a wide screen) leads here.
    await page.goto("/tournaments");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Offline & Sync" }).click();
    await expect(page).toHaveURL(/\/sync$/);
  } finally {
    await deleteUserCascade(admin.email);
  }
});
