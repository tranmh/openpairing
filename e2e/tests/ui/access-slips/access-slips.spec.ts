/**
 * Access slips and "other devices on this network" in the browser
 * (docs/plans/offline-single-binary.md, Phase 4 A/C/D). Both profiles:
 *
 * - `./e2e/run.sh --driver ui -- tests/ui/access-slips`
 * - `./e2e/run.sh --driver ui --profile offline -- tests/ui/access-slips`
 *
 * The print view (12 players → 2 A4 sheets of 10 cells; PDF page count,
 * cell geometry), en / de / ar (RTL), 375 / 1280 px, axe; the portal sign-in
 * by a scanned link (the code leaves the address bar) and by a typed code;
 * offline: the "switch on other devices first" notice and the LAN card.
 *
 * Screenshots under test-results/qa-access-slips/.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const OFFLINE = process.env[OFFLINE_PROFILE_VAR] === "offline";
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = "test-results/qa-access-slips";

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

async function gotoSettled(page: Page, path: string) {
  const res = await page.goto(path);
  await page.waitForEvent("framenavigated", { timeout: 3000 }).catch(() => null);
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

async function noOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label}: no horizontal overflow`).toBeLessThanOrEqual(0);
}

async function tournamentWithPlayers(who: RoleIdentity, count: number) {
  const slug = uniqueSlug("slips");
  const t = await who.driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(5).withPublicSlug(slug).withResultEntryMode("DIRECT_SUBMIT").build() });
  await who.driver.addPlayersBulk(t.id, generatePlayers(count));
  return { id: t.id, slug };
}

test("the print view: 2 sheets of 10, cut lines, PDF; en / de / ar; 375 / 1280; axe", async ({ page, roleFactory }) => {
  const arbiter = await roleFactory("ARBITER");
  try {
    const t = await tournamentWithPlayers(arbiter, 12);
    // "New slips for everyone?" (from the second locale on: the earlier slips exist).
    page.on("dialog", (d) => void d.accept());
    for (const locale of ["en", "de", "ar"]) {
      await signInPage(page, arbiter, locale);
      await gotoSettled(page, `/tournaments/${t.id}/players`);
      await page.getByTestId("players-access-slips-link").click();
      await expect(page).toHaveURL(new RegExp(`/tournaments/${t.id}/players/access-slips$`));
      await expect(page.getByTestId("slip-players")).toBeVisible({ timeout: 60_000 });
      if (OFFLINE) {
        // Phones cannot reach the laptop: the page says what to do first.
        await expect(page.getByTestId("slip-link-problem")).toBeVisible();
        await expect(page.getByTestId("slip-link-problem").locator('a[href="/sync"]')).toBeVisible();
      } else {
        await expect(page.getByTestId("slip-link-problem")).toHaveCount(0);
      }
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await page.getByTestId("slip-issue-all").click();
      await expect(page.getByTestId("slip-cell")).toHaveCount(12, { timeout: 30_000 });
      await expect(page.locator(".slip-sheet")).toHaveCount(2);
      await expect(page.locator(".slip-qr svg")).toHaveCount(12);
      for (const code of await page.getByTestId("slip-code").allTextContents()) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      await expect(page.locator('[data-testid="slip-player-row"][data-has-slip="true"]')).toHaveCount(12);
      await expectNoAxe(page, "main");
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await noOverflow(page, `${locale} ${width}px`);
        await page.screenshot({ path: `${SHOTS}/slips-${locale}-${width}.png`, fullPage: true });
      }
      await page.setViewportSize({ width: 1280, height: 800 });

      // Print: only the sheets, A4, 10 cells each, dashed cut lines.
      await page.emulateMedia({ media: "print" });
      const geometry = await page.evaluate(() => {
        const sheets = Array.from(document.querySelectorAll<HTMLElement>(".slip-sheet"));
        const cell = document.querySelector<HTMLElement>(".slip-cell")!;
        return {
          sheetWidths: sheets.map((s) => Math.round(s.getBoundingClientRect().width)),
          border: getComputedStyle(cell).borderTopStyle,
          tableHidden: getComputedStyle(document.querySelector('[data-testid="slip-players"]')!).visibility,
        };
      });
      expect(geometry.sheetWidths).toEqual([794, 794]); // 210 mm at 96 dpi
      expect(geometry.border).toBe("dashed");
      expect(geometry.tableHidden).toBe("hidden");
      const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
      const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      expect(pages, `${locale}: two A4 pages`).toBe(2);
      if (locale === "en") {
        const fs = await import("node:fs");
        fs.mkdirSync(SHOTS, { recursive: true });
        fs.writeFileSync(`${SHOTS}/slips-en.pdf`, pdf);
      }
      await page.emulateMedia({ media: "screen" });
    }
  } finally {
    await deleteUserCascade(arbiter.email);
  }
});

test("portal: a scanned link signs in and leaves no code in the address bar; a wrong typed code is explained", async ({ browser, roleFactory }) => {
  const arbiter = await roleFactory("ARBITER");
  try {
    const t = await tournamentWithPlayers(arbiter, 4);
    const issued = await arbiter.driver.rawRequest("POST", `/api/tournaments/${t.id}/walkin-slips`, { only: "all" });
    const slip = (issued.body as { slips: { code: string; name: string }[] }).slips[0];
    for (const locale of ["en", "ar"]) {
      const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await phone.addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
      const page = await phone.newPage();
      // Wrong code, typed.
      await gotoSettled(page, `/public/tournaments/${t.slug}/portal/access`);
      await page.locator("#slip-code").fill("ABCD-EFGH");
      await page.getByTestId("slip-access-submit").click();
      await expect(page.getByTestId("slip-access-error")).toBeVisible();
      await expectNoAxe(page, "body");
      await page.screenshot({ path: `${SHOTS}/access-${locale}-375.png`, fullPage: true });
      // The scanned link: signs in, the fragment is gone, the portal names the player.
      await page.goto(`/public/tournaments/${t.slug}/portal/access#code=${slip.code}`);
      await expect(page).toHaveURL(new RegExp(`/public/tournaments/${t.slug}/portal$`), { timeout: 30_000 });
      expect(page.url()).not.toContain(slip.code);
      await expect(page.getByText(slip.name).first()).toBeVisible();
      await expect(page.getByTestId("portal-slip-sign-out")).toBeVisible();
      await noOverflow(page, `portal ${locale} 375`);
      const history = await page.evaluate(() => window.location.hash);
      expect(history).toBe("");
      // No claim, no withdrawal, no registration controls with a slip.
      await expect(page.locator('a[href="/public/profile/claim"]')).toHaveCount(0);
      await page.getByTestId("portal-slip-sign-out").click();
      await expect(page.getByTestId("portal-slip-link")).toBeVisible();
      await phone.close();
    }
  } finally {
    await deleteUserCascade(arbiter.email);
  }
});

test("offline: the LAN card on Offline & Sync — switches, restart notice, warning; en / de / ar; 375 / 1280; axe", async ({ page, roleFactory }) => {
  test.skip(!OFFLINE, "offline profile only (--profile offline)");
  const owner = await roleFactory("ADMIN");
  try {
    for (const locale of ["en", "de", "ar"]) {
      await signInPage(page, owner, locale);
      expect((await gotoSettled(page, "/sync"))?.status()).toBe(200);
      const card = page.getByTestId("sync-lan");
      await expect(card).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("sync-lan-state")).toHaveAttribute("data-running", "false");
      await expect(page.getByTestId("sync-lan-arbiter-state")).toHaveAttribute("data-on", "false");
      await expectNoAxe(page, "main");
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await noOverflow(page, `${locale} ${width}px`);
        await card.screenshot({ path: `${SHOTS}/lan-card-${locale}-${width}.png` });
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await signInPage(page, owner, "en");
    await gotoSettled(page, "/sync");
    await page.getByTestId("sync-lan-toggle").click();
    await expect(page.getByTestId("sync-lan-restart")).toBeVisible();
    await page.getByTestId("sync-lan-arbiter-toggle").click();
    await expect(page.getByTestId("sync-lan-arbiter-state")).toHaveAttribute("data-on", "true");
    await expectNoAxe(page, "main");
    await card(page).screenshot({ path: `${SHOTS}/lan-card-switched-en.png` });
    // Back to the defaults (the switches live in the run's data directory).
    await page.getByTestId("sync-lan-toggle").click();
    await expect(page.getByTestId("sync-lan-restart")).toHaveCount(0);
    await page.getByTestId("sync-lan-arbiter-toggle").click();
    await expect(page.getByTestId("sync-lan-arbiter-state")).toHaveAttribute("data-on", "false");
    // The card's route is the local owner's, from this computer only.
    const res = await owner.driver.rawRequest("GET", "/api/offline/local/lan");
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/secret|token/i);
  } finally {
    await deleteUserCascade(owner.email);
  }
});

function card(page: Page) {
  return page.getByTestId("sync-lan");
}
