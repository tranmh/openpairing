/**
 * Restoring a test copy's backup over the original in the browser (final
 * review finding 16, docs/plans/arbiter-flexibility.md): the overview's
 * "Restore Backup" dialog sends the file, the server answers the explained
 * RESTORE_TEST_COPY_OVER_REAL block, and the BlockedActionDialog says why —
 * no "Accept" button (never overridable), the workaround "import as a new
 * tournament" (axe-checked). The workaround imports the same file and lands on
 * the new tournament, a test copy (its TEST banner); the original keeps its
 * players.
 *
 * The server behaviour of both restore routes: e2e/tests/api/arbiter-flexibility/restore-test-copy.spec.ts.
 */
import { writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";

test.describe("Restore a test copy's backup over the original", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("the block dialog explains it and imports the backup as a new test copy", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    const copy = await driver.rawRequest("POST", `/api/tournaments/${t.id}/copy`, { test: true });
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    const copyId = (copy.body as { id: string }).id;
    const backupFile = test.info().outputPath("test-copy-backup.json");
    writeFileSync(backupFile, JSON.stringify(await driver.exportBackup(copyId)));

    const restoreButton = () => page.getByRole("button", { name: "Restore Backup" });
    await openPage(page, `/tournaments/${t.id}`, restoreButton);
    await restoreButton().click();
    const restoreDialog = page.getByRole("alertdialog");
    await expect(restoreDialog).toBeVisible();
    await restoreDialog.locator('input[type="file"]').setInputFiles(backupFile);
    const answer = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/tournaments/${t.id}/restore`,
    );
    await restoreDialog.getByRole("button", { name: "Restore Backup" }).click();
    expect((await answer).status()).toBe(409);

    const blockDialog = page.getByTestId("blocked-action-dialog");
    await expect(blockDialog).toBeVisible();
    await expect(page.getByTestId("blocked-action-reason")).toContainText("test copy");
    await expect(page.getByTestId("blocked-action-accept")).toHaveCount(0);
    await waitForAnimationsToSettle(page);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="blocked-action-dialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
    expect(axe.violations).toEqual([]);

    await page.getByTestId("blocked-workaround-importAsNewTournament").click();
    await page.waitForURL(
      (url) => /^\/tournaments\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith(t.id) && !url.pathname.endsWith(copyId),
      { timeout: 60_000 },
    );
    await expect(page.getByTestId("test-copy-banner")).toBeVisible({ timeout: 30_000 });

    // The original is untouched.
    expect(await driver.getPlayers(t.id)).toHaveLength(4);
  });
});
