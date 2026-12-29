/**
 * E2E for the progress table (Fortschrittstabelle) — docs/qa/progress-table.md.
 *
 * Surfaces: public crosstable page view toggle (`?view=progress`), dashboard
 * report `?type=progress`, Excel export `?type=progress`.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/public/progress-table.spec.ts
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { alternatingResults } from "../../../data/result-generators";
import { runTournament } from "../../../helpers/tournament-runner";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

test.describe("Progress table (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  async function setup(driver: TournamentDriver) {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(6));
    await driver.publishTournament(t.id, true);
    await runTournament(driver, t.id, 2, alternatingResults);
    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`)).body as {
      publicSlug: string;
    };
    return { id: t.id, slug: full.publicSlug };
  }

  test("public crosstable page toggles to the progress table", async ({ driver, page }) => {
    const { slug } = await setup(driver);
    await page.goto(`/public/tournaments/${slug}/crosstable`);

    const toggle = page.getByTestId("crosstable-view-toggle");
    await expect(toggle).toBeVisible();
    await expect(toggle.getByRole("link", { name: "Kreuztabelle" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await toggle.getByRole("link", { name: "Fortschrittstabelle" }).click();
    await expect(page).toHaveURL(/view=progress/);
    const table = page.getByTestId("progress-table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "R1" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "R2" })).toBeVisible();
    await expect(table.locator("tbody tr")).toHaveCount(6);
    await expect(
      toggle.getByRole("link", { name: "Fortschrittstabelle" }),
    ).toHaveAttribute("aria-current", "page");
  });

  for (const width of [375, 768, 1280]) {
    test(`public progress table is accessible at ${width}px`, async ({ driver, page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { slug } = await setup(driver);
      await page.goto(`/public/tournaments/${slug}/crosstable?view=progress`);
      await expect(page.getByTestId("progress-table")).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .include("[data-testid='progress-table']")
        .analyze();
      expect(results.violations).toEqual([]);
      // The table scrolls inside its own box and never pushes past the
      // viewport. (Measured on the table's scroll container, not the whole
      // document: the shared signed-in public header overflows at md/lg
      // widths on every public page — a separate, pre-existing issue.)
      const overflow = await page.getByTestId("progress-table").evaluate((table) => {
        const box = table.parentElement!.getBoundingClientRect();
        return box.right - document.documentElement.clientWidth;
      });
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }

  test("dashboard report + Excel export", async ({ driver, page }) => {
    const { id } = await setup(driver);
    await page.goto(`/tournaments/${id}/reports?type=progress`);
    const report = page.getByTestId("progress-report");
    await expect(report).toBeVisible();
    await expect(report).toContainText("Fortschrittstabelle");

    const res = await driver.rawRequest("GET", `/api/tournaments/${id}/export/excel?type=progress`);
    expect(res.status).toBe(200);
  });
});
