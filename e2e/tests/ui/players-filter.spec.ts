/**
 * E2E for the dual filter on the dashboard players page:
 *   - Auto-derived CategoryConfig (e.g. "U20") filters by birthDate.
 *   - Manual Player.group string filter (e.g. "Open") filters by exact match.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/players-filter.spec.ts
 */
import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";

test.describe("Players page filter — categories + groups (UI)", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  test("U20 CategoryConfig filters by birth year", async ({ driver, page }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );

    // Born 2010 → U20 (current year 2026, cutoff = 2026 - 20 + 1 = 2007).
    const young = PlayerBuilder.create(1)
      .withName("Young Player")
      .withRating(1400)
      .withBirthDate("2010-05-01")
      .build();
    // Born 2000 → not U20.
    const adult = PlayerBuilder.create(2)
      .withName("Adult Player")
      .withRating(1800)
      .withBirthDate("2000-05-01")
      .build();
    await driver.addPlayersBulk(t.id, [young, adult]);

    await driver.setCategories(t.id, [
      { type: "AGE", name: "U20", maxValue: 2007, priority: 1 },
    ]);

    await page.goto(`/tournaments/${t.id}/players`);

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);

    // Open the filter dropdown and pick U20.
    await page.getByTestId("players-filter-trigger").click();
    await page.getByRole("option", { name: "U20" }).click();

    await expect(rows).toHaveCount(1);
    await expect(page.getByText("Young Player")).toBeVisible();
    await expect(page.getByText("Adult Player")).toBeHidden();

    // Caption shows the active filter and the count.
    await expect(page.getByTestId("players-filter-count")).toContainText("U20");
    await expect(page.getByTestId("players-filter-count")).toContainText("1");
  });

  test("manual Player.group filter selects only matching players", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(3).build(),
      ageGroups: "Open",
    });

    const open = PlayerBuilder.create(1)
      .withName("Open Player")
      .withRating(1800)
      .withGroup("Open")
      .build();
    const other = PlayerBuilder.create(2)
      .withName("Other Player")
      .withRating(1700)
      .build();
    await driver.addPlayersBulk(t.id, [open, other]);

    await page.goto(`/tournaments/${t.id}/players`);

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);

    await page.getByTestId("players-filter-trigger").click();
    await page.getByRole("option", { name: "Open" }).click();

    await expect(rows).toHaveCount(1);
    await expect(page.getByText("Open Player")).toBeVisible();
    await expect(page.getByText("Other Player")).toBeHidden();
  });

  test("dropdown stays hidden when no categories or groups are configured", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, [
      PlayerBuilder.create(1).withRating(1500).build(),
    ]);

    await page.goto(`/tournaments/${t.id}/players`);

    await expect(page.getByTestId("players-filter-trigger")).toBeHidden();
  });
});
