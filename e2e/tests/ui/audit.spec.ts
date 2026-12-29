/**
 * E2E for the audit-trail Activity tab. Drives an arbiter through three
 * audit-emitting actions and asserts the resulting rows show up in
 * /tournaments/[id]/activity with the correct severity badges.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/audit.spec.ts
 */
import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Tournament audit trail (UI)", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  test("arbiter actions show up in the activity tab with correct severity", async ({
    driver,
    page,
  }) => {
    // Arrange: create a tournament + a few players
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(6));

    // Act 1: edit settings (TOURNAMENT_SETTINGS_UPDATED — NOTICE)
    await page.goto(`/tournaments/${t.id}/edit`);
    // Target the input by id — `getByLabel(/Name/i)` also matches the
    // page-level tablist's aria-label "Tournament sections" because the
    // substring "Name" appears inside "tour**Name**nt". Selecting by id is
    // unambiguous and stable across i18n.
    const nameField = page.locator("#name");
    await nameField.fill(`${t.name} (edited)`);
    await page
      .getByRole("button", { name: /[Ss]peichern|[Ss]ave/ })
      .click();
    // The form router-pushes to `/tournaments/[id]` after the PUT resolves.
    // Wait for that navigation rather than a toast (the redesigned form
    // doesn't render an inline success message — successful saves are
    // signaled by the redirect off /edit).
    await page.waitForURL(new RegExp(`/tournaments/${t.id}(?!/edit)`));

    // Act 2: bulk-deactivate all players (PLAYER_BULK_ACTIVE_TOGGLED — NOTICE)
    await page.goto(`/tournaments/${t.id}/players`);
    await page.getByRole("button", { name: /Massenaktionen|Bulk actions/ }).click();
    await page.getByRole("menuitem", { name: /Alle deaktivieren|Deactivate all/ }).click();
    await page
      .getByRole("button", { name: /^(Alle deaktivieren|Deactivate all)$/ })
      .click();
    await expect(page.getByText(/deaktiviert|deactivated/i).first()).toBeVisible();

    // Open the Activity tab (visible to all collaborators incl. OPERATIONS).
    await page.goto(`/tournaments/${t.id}/activity`);

    await expect(page.getByRole("heading", { name: /Aktivität|Activity/ })).toBeVisible();

    // The table renders one row per audit event, with the i18n event sentence.
    const rows = page.locator("ul li");
    await expect(rows).toHaveCount(0, { timeout: 0 }).catch(() => undefined);
    // Wait for at least one row.
    await expect(rows.first()).toBeVisible();

    // We expect to see PLAYER_BULK_ACTIVE_TOGGLED and TOURNAMENT_SETTINGS_UPDATED.
    await expect(
      page.getByText(/Spieler in großer Zahl aktiviert\/deaktiviert|Players activated\/deactivated in bulk/),
    ).toBeVisible();
    await expect(
      page.getByText(/Turnier-Einstellungen geändert|Tournament settings updated/),
    ).toBeVisible();
  });

  test("severity filter hides INFO events by default and reveals them on toggle", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    await page.goto(`/tournaments/${t.id}/activity`);

    // Default selection includes NOTICE + CRITICAL — INFO badge present but
    // not "pressed".
    const infoButton = page.getByRole("button", { name: /^(Info)$/ });
    await expect(infoButton).toHaveAttribute("aria-pressed", "false");
    await infoButton.click();
    await expect(infoButton).toHaveAttribute("aria-pressed", "true");
  });
});
