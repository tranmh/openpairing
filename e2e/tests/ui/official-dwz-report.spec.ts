/**
 * The DWZ engine test report (`?type=official-dwz`, src/lib/dwz/official/):
 * an experimental comparison of the legacy engine's port with the DWZ
 * preview, unverified against the DSB's evaluation, so SUPER_ADMIN only (by
 * the database role). A super admin sees it in the report picker with its
 * banner and the preview column and picks the algorithm; a plain ADMIN and an
 * arbiter do not see it, and the direct URL refuses them.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/official-dwz-report.spec.ts
 */
import { expect } from "@playwright/test";
import { test as adminTest } from "../../fixtures/admin-base";
import { test as arbiterTest } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";

const TITLE = "DWZ-Engine-Test (experimentell)";

adminTest.describe("DWZ engine test report — super admin", () => {
  adminTest.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  adminTest("banner, preview column, one row per player, algorithm switch", async ({ superAdminDriver, page }) => {
    const t = await superAdminDriver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await superAdminDriver.addPlayersBulk(t.id, generatePlayers(6));
    await runTournament(superAdminDriver, t.id, 3, alternatingResults);

    await page.goto(`/tournaments/${t.id}/reports?type=official-dwz`);
    await expect(page.getByRole("note")).toContainText("nicht gegen die Auswertung des DSB geprüft");
    await expect(page.getByRole("note")).toContainText("verbindlich ist die DWZ-Auswertung des DSB");
    await expect(page.getByRole("columnheader", { name: "Vorschau: DWZ neu" })).toBeVisible();
    await expect(page.getByText("Verfahren: Botwinnik")).toBeVisible();
    await expect(page.locator("table tbody tr")).toHaveCount(6);
    // Print-only: no Excel button.
    await expect(page.getByRole("button", { name: "Excel" })).toHaveCount(0);

    await page.getByRole("combobox", { name: "Verfahren" }).click();
    await page.getByRole("option", { name: "Aljechin" }).click();
    await expect(page).toHaveURL(/algorithm=aljechin/);
    await expect(page.getByText("Verfahren: Aljechin")).toBeVisible();
    await expect(page.getByRole("note")).toBeVisible();
  });

  adminTest("a plain ADMIN is not offered the report, and the direct URL is refused", async ({ adminDriver, page }) => {
    const t = await adminDriver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await adminDriver.addPlayersBulk(t.id, generatePlayers(6));
    await runTournament(adminDriver, t.id, 1, alternatingResults);

    await page.goto(`/tournaments/${t.id}/reports`);
    await page.getByRole("combobox", { name: "Berichtsart" }).click();
    await expect(page.getByRole("option", { name: TITLE })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.goto(`/tournaments/${t.id}/reports?type=official-dwz`);
    await expect(page.getByRole("alert")).toContainText("nur Super-Administratoren");
    await expect(page.locator("table")).toHaveCount(0);
  });
});

arbiterTest.describe("DWZ engine test report — arbiter", () => {
  arbiterTest.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  arbiterTest("not offered, and the direct URL is refused", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6));
    await runTournament(driver, t.id, 1, alternatingResults);

    await page.goto(`/tournaments/${t.id}/reports`);
    await page.getByRole("combobox", { name: "Berichtsart" }).click();
    await expect(page.getByRole("option", { name: TITLE })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.goto(`/tournaments/${t.id}/reports?type=official-dwz`);
    await expect(page.getByRole("alert")).toContainText("nur Super-Administratoren");
    await expect(page.locator("table")).toHaveCount(0);
  });
});
