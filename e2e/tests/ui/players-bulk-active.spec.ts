/**
 * E2E for the "Bulk actions" dropdown on the participant list — flipping
 * Player.active for the whole tournament with one click.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/players-bulk-active.spec.ts
 */
import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Players bulk activate / deactivate (UI)", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  test("arbiter deactivates all then re-activates all from the toolbar", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(8));

    await page.goto(`/tournaments/${t.id}/players`);

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(8);
    // Sanity: nothing should be marked withdrawn yet.
    await expect(page.getByText("Zurückgezogen", { exact: true })).toHaveCount(0);

    // ── Deactivate all ──
    await page.getByRole("button", { name: /Massenaktionen|Bulk actions/ }).click();
    await page.getByRole("menuitem", { name: /Alle deaktivieren|Deactivate all/ }).click();
    await expect(
      page.getByText(/Alle Spieler deaktivieren\?|Deactivate all players\?/),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^(Alle deaktivieren|Deactivate all)$/ })
      .click();

    // Toast shows the count and every row is now flagged withdrawn.
    await expect(
      page.getByText(/8 Spieler deaktiviert|8 players deactivated/),
    ).toBeVisible();
    await expect(page.getByText("Zurückgezogen", { exact: true })).toHaveCount(8);

    // ── Re-activate all ──
    await page.getByRole("button", { name: /Massenaktionen|Bulk actions/ }).click();
    await page.getByRole("menuitem", { name: /Alle aktivieren|Activate all/ }).click();
    await expect(
      page.getByText(/Alle Spieler aktivieren\?|Activate all players\?/),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^(Alle aktivieren|Activate all)$/ })
      .click();

    await expect(
      page.getByText(/8 Spieler aktiviert|8 players activated/),
    ).toBeVisible();
    await expect(page.getByText("Zurückgezogen", { exact: true })).toHaveCount(0);
  });

  test("disables the dropdown trigger when the tournament has no players", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    await page.goto(`/tournaments/${t.id}/players`);

    await expect(
      page.getByRole("button", { name: /Massenaktionen|Bulk actions/ }),
    ).toBeDisabled();
  });
});
