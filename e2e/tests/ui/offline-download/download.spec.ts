/**
 * The public /download page (docs/plans/offline-single-binary.md, Phase 2b).
 *
 * Hosted (default profile): with no manifest the page says the download is
 * not available yet; with the manifest fixture written to
 * $OFFLINE_DOWNLOADS_DIR (the directory the server reads — export it before
 * starting the server) it shows both files with version, date, size and the
 * SHA-256, the SHA256SUMS link and the SmartScreen hint. Anonymous, axe WCAG 2
 * A/AA, no horizontal page overflow at 375 / 768 / 1280 px, de / en / ar (RTL)
 * / zh; the footer and the help page link it. Screenshots under
 * test-results/qa-offline-download/.
 *
 * Offline profile (`./e2e/run.sh --driver ui --profile offline`): the page
 * shows the running version and offers nothing to download.
 *
 * Run: OFFLINE_DOWNLOADS_DIR=<scratch dir> ./e2e/run.sh --driver ui --start-dev -- tests/ui/offline-download/
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const OFFLINE = process.env[OFFLINE_PROFILE_VAR] === "offline";
const DOWNLOADS_DIR = process.env.OFFLINE_DOWNLOADS_DIR;
const SHOTS = "test-results/qa-offline-download";

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

const WIN_SHA = "3f".repeat(32);
const LINUX_SHA = "9c".repeat(32);
const MANIFEST = {
  schema: 1,
  version: "0.1.0-6c95af9",
  commit: "6c95af99aa11bb22cc33dd44ee55ff6677889900",
  builtAt: "2026-12-17T09:30:00.000Z",
  files: [
    { target: "linux-x64", name: "openpairing-0.1.0-6c95af9-linux-x64", size: 172_412_345, sha256: LINUX_SHA, signed: false },
    { target: "win-x64", name: "openpairing-0.1.0-6c95af9-win-x64.exe", size: 133_098_765, sha256: WIN_SHA, signed: false },
  ],
  checksums: "SHA256SUMS",
};

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.describe.configure({ mode: "serial" });

async function open(page: Page, locale: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
  const res = await page.goto(`${BASE_URL}/download`, { waitUntil: "domcontentloaded" });
  expect(res?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/download"); // public: no login redirect
}

async function expectNoAxeViolations(page: Page) {
  const axe = await new AxeBuilder({ page }).include("article").withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

function manifestFile(): string {
  return path.join(DOWNLOADS_DIR as string, "manifest.json");
}

test.describe("hosted", () => {
  test.skip(OFFLINE, "the hosted page");

  test("no manifest: not available yet — no links, never an error", async ({ page }) => {
    if (DOWNLOADS_DIR) rmSync(manifestFile(), { force: true });
    await open(page, "en");
    await expect(page.getByTestId("download-unavailable")).toBeVisible();
    await expect(page.getByRole("status")).toContainText(/not available yet/i);
    await expect(page.locator('a[href^="/downloads/"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test("with the manifest: both downloads, checksums, start instructions", async ({ page }) => {
    test.skip(!DOWNLOADS_DIR, "export OFFLINE_DOWNLOADS_DIR before starting the server");
    mkdirSync(DOWNLOADS_DIR as string, { recursive: true });
    writeFileSync(manifestFile(), JSON.stringify(MANIFEST));
    await open(page, "en");

    const win = page.getByTestId("download-win-x64");
    const linux = page.getByTestId("download-linux-x64");
    await expect(win).toBeVisible();
    await expect(linux).toBeVisible();
    // Windows first.
    const [winBox, linuxBox] = [await win.boundingBox(), await linux.boundingBox()];
    expect(winBox && linuxBox && (winBox.y < linuxBox.y || winBox.x < linuxBox.x)).toBeTruthy();

    await expect(page.getByTestId("download-link-win-x64")).toHaveAttribute("href", "/download/file/openpairing-0.1.0-6c95af9-win-x64.exe");
    await expect(page.getByTestId("download-link-linux-x64")).toHaveAttribute("href", "/download/file/openpairing-0.1.0-6c95af9-linux-x64");
    await expect(page.getByTestId("download-checksums")).toHaveAttribute("href", "/downloads/SHA256SUMS");
    await expect(win).toContainText("0.1.0-6c95af9");
    await expect(win).toContainText("December 17, 2026");
    await expect(win).toContainText("133.1 MB");
    await expect(linux).toContainText("172.4 MB");
    await expect(page.getByTestId("download-sha256-win-x64")).toContainText(WIN_SHA);
    await expect(page.getByTestId("download-sha256-linux-x64")).toContainText(LINUX_SHA);
    await expect(page.getByTestId("download-smartscreen")).toContainText("Run anyway");
    await expect(page.getByTestId("download-linux-command")).toContainText("chmod +x ./openpairing-0.1.0-6c95af9-linux-x64");
    await expect(page.getByTestId("download-javafo")).toHaveText("JaVaFo — rrweb.org/javafo");
    await expectNoAxeViolations(page);
  });

  for (const locale of ["de", "en", "ar", "zh"] as const) {
    test(`${locale}: axe and no page overflow at 375 / 768 / 1280 px`, async ({ page }) => {
      test.skip(!DOWNLOADS_DIR, "export OFFLINE_DOWNLOADS_DIR before starting the server");
      for (const vp of VIEWPORTS) {
        await page.setViewportSize(vp);
        await open(page, locale);
        await expect(page.getByTestId("download-win-x64")).toBeVisible();
        if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `${SHOTS}/${locale}-${vp.width}.png`, fullPage: true });
      }
      await expectNoAxeViolations(page);
    });
  }

  test("linked from the footer and the help page", async ({ page }) => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE_URL }]);
    await page.goto(`${BASE_URL}/impressum`, { waitUntil: "domcontentloaded" });
    await expect(page.locator('footer a[href="/download"]')).toHaveText("Offline version");
    await page.goto(`${BASE_URL}/help`, { waitUntil: "domcontentloaded" });
    const card = page.locator('section[aria-labelledby="help-offline-download"]');
    await expect(card).toBeVisible();
    await card.locator('a[href="/download"]').click();
    await expect(page).toHaveURL(/\/download$/);
  });

  test.afterAll(() => {
    if (DOWNLOADS_DIR) rmSync(manifestFile(), { force: true });
  });
});

test.describe("offline profile", () => {
  test.skip(!OFFLINE, "the offline profile's page");

  test("shows the running version, offers nothing to download", async ({ page }) => {
    await open(page, "en");
    const box = page.getByTestId("download-offline");
    await expect(box).toBeVisible();
    await expect(box).toContainText("This is the offline version");
    // A launcher-started server names its version; `next dev` in the profile has none.
    await expect(box).toContainText(process.env.OPENPAIRING_VERSION ? `Version ${process.env.OPENPAIRING_VERSION}` : "development build");
    await expect(page.locator('a[href^="/downloads/"]')).toHaveCount(0);
    await expect(page.getByTestId("download-unavailable")).toHaveCount(0);
    await expectNoAxeViolations(page);
    await page.screenshot({ path: `${SHOTS}/offline-profile.png`, fullPage: true });
  });
});
