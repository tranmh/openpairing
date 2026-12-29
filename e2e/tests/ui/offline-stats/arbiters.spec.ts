/**
 * The per-account activity log in Admin → System (docs/plans/offline-arbiter-
 * activity.md, Phase 3), hosted profile: two arbiters use the sync with the
 * offline app's headers (the first checks a tournament out, the second is
 * refused ALREADY_CHECKED_OUT); the SUPER_ADMIN opens the card "Offline
 * version", follows the second arbiter from "Arbiters" to the timeline (a
 * refused row, the tournament name as a link), filters by outcome, then
 * finds the first arbiter through "All arbiters" + search (an ok row with the
 * tournament). Axe on both pages, 375 / 768 / 1280 without horizontal page
 * overflow, en + ar (RTL).
 *
 * Run: `./e2e/run.sh --driver ui -- tests/ui/offline-stats/arbiters.spec.ts`.
 * Screenshots under test-results/qa-offline-stats/.
 */
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";
import { getAppSettingDirect, getUserIdByEmail, restoreAppSettingDirect } from "../../../helpers/db-admin";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueId } from "../../../helpers/unique-id";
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
test.skip(OFFLINE, "hosted only: the pages are 404 in the offline profile");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

async function gotoSettled(page: Page, path: string) {
  const res = await page.goto(path);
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

async function noOverflow(page: Page, name: string) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
        message: `${name} ${vp.width}px: no horizontal page overflow`,
        timeout: 5_000,
      })
      .toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/${name}-${vp.width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("hosted: the card's 'Arbiters' → one arbiter's timeline (refused row, tournament link) → search → the other arbiter", async ({ page, roleFactory }) => {
  // Both settings are global: held under the cross-worker lock from the
  // snapshot to its restore (helpers/offline-settings-lock.ts).
  const release = await lockOfflineSettings();
  const snapshots: Record<string, string | null> = {};
  let su: RoleIdentity | undefined;
  let first: RoleIdentity | undefined;
  let second: RoleIdentity | undefined;
  try {
    for (const key of ["offline.statsEnabled", "offline.syncEnabled"]) snapshots[key] = await getAppSettingDirect(key);
    su = await roleFactory("SUPER_ADMIN");
    first = await roleFactory("ARBITER");
    second = await roleFactory("ARBITER");
    for (const key of ["offline.statsEnabled", "offline.syncEnabled"]) {
      const res = await su.driver.rawRequest("PUT", "/api/admin/settings", { key, value: true });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const name = `Activity UI Open ${uniqueId()}`;
    const t = await first.driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withName(name).build());
    await first.driver.addPlayersBulk(t.id, generatePlayers(4));
    const secondId = (await getUserIdByEmail(second.email))!;
    expect((await first.driver.rawRequest("POST", `/api/tournaments/${t.id}/collaborators`, { userId: secondId, permission: "FULL" })).status).toBeLessThan(300);
    const app = { "x-openpairing-installation": randomUUID(), "x-openpairing-app-version": "0.9.0-e2eui", "x-openpairing-os": "win-x64" };
    const out = await first.driver.rawRequest("POST", `/api/tournaments/${t.id}/offline/checkout`, { device: "Venue laptop" }, app);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const taken = await second.driver.rawRequest("POST", `/api/tournaments/${t.id}/offline/checkout`, { device: "Other laptop" }, app);
    expect(taken.status).toBe(409);

    for (const locale of ["en", "ar"]) {
      await signInPage(page, su, locale);
      expect((await gotoSettled(page, "/admin/system"))?.status()).toBe(200);
      const section = page.getByTestId("offline-arbiters");
      await expect(section).toBeVisible({ timeout: 60_000 });
      await expect(section.getByTestId("offline-arbiters-table")).toBeVisible();
      await expectNoAxe(page, '[data-testid="offline-arbiters"]');

      // The second arbiter (most recent activity) → the timeline.
      await section.getByRole("link", { name: second.name }).click();
      await expect(page.getByTestId("offline-arbiter-page")).toBeVisible({ timeout: 60_000 });
      const refused = page.getByTestId("offline-arbiter-timeline-row").filter({ has: page.locator('[data-outcome="refused"]') });
      await expect(refused).toHaveCount(1);
      await expect(refused).toContainText("ALREADY_CHECKED_OUT");
      await expect(refused).toContainText("409");
      await expect(refused.getByRole("link", { name })).toHaveAttribute("href", `/tournaments/${t.id}`);
      await expect(page.getByTestId("offline-arbiter-csv")).toHaveAttribute("href", `/api/offline/stats/activity.csv?userId=${secondId}`);
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expectNoAxe(page, '[data-testid="offline-arbiter-page"]');
      await noOverflow(page, `arbiter-detail-${locale}`);
    }

    // The filter is in the URL: only the refused rows.
    await signInPage(page, su, "en");
    await gotoSettled(page, `/admin/offline/arbiters/${secondId}`);
    await page.getByLabel("Outcome").selectOption("refused");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/outcome=refused/);
    await expect(page.getByTestId("offline-arbiter-timeline-row")).toHaveCount(1);

    // All arbiters → search the first → an ok row with the tournament.
    await gotoSettled(page, "/admin/system");
    await page.getByTestId("offline-arbiters-all").click();
    await expect(page.getByTestId("offline-arbiters-page")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("offline-arbiters-search").fill(first.email);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/q=/);
    await expect(page.getByTestId("offline-arbiters-list-row")).toHaveCount(1);
    await expectNoAxe(page, '[data-testid="offline-arbiters-page"]');
    await noOverflow(page, "arbiters-list-en");
    await page.getByTestId("offline-arbiters-list-row").getByRole("link", { name: first.name }).click();
    const ok = page.getByTestId("offline-arbiter-timeline-row").filter({ has: page.locator('[data-outcome="ok"]') });
    await expect(ok).toHaveCount(1, { timeout: 60_000 });
    await expect(ok.getByRole("link", { name })).toBeVisible();
    await expect(ok).toContainText("Venue laptop");
  } finally {
    try {
      for (const [key, v] of Object.entries(snapshots)) await restoreAppSettingDirect(key, v);
      for (const who of [first, second, su]) if (who) await deleteUserCascade(who.email).catch(() => undefined);
    } finally {
      release();
    }
  }
});
