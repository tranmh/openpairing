/**
 * "Export SWT" on the tournament overview (docs/plans/swt-team-and-export.md,
 * Phase 5): the button asks the route first (`?check=1`), the dialog
 * (axe-checked) states that the export is experimental, and Download starts
 * a `.swt` download whose bytes import again with the same players.
 *
 * Fixture: the pseudonymized U10 Swiss of src/lib/parsers/swt/__tests__/
 * fixtures/real/swisschess/ (21 players, 5 rounds, all played), imported
 * through the import route with the arbiter's browser session.
 *
 * English is pinned (NEXT_LOCALE=en) so the copy is the hand-authored one.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { test, expect } from "../../../fixtures/base";
import { openPage, pinEnglish } from "../refactor-parity/parity-helpers";

const FIXTURE = join(
  __dirname,
  "../../../../src/lib/parsers/swt/__tests__/fixtures/real/swisschess/wjpt-u10.swt",
);

/** POST /api/tournaments/swt-import with the browser's session (page.request shares its cookies). */
async function importSwt(page: Page, name: string, buffer: Buffer): Promise<string> {
  const res = await page.request.post("/api/tournaments/swt-import", {
    multipart: {
      file: { name, mimeType: "application/octet-stream", buffer },
      ratedFide: "false",
      ratedNational: "false",
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

test.describe("Export SWT button (/tournaments/[id])", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("check → experimental dialog → a .swt download that imports again", async ({ driver, page }) => {
    // The `driver` fixture signs the arbiter in (the browser session the import uses).
    const id = await importSwt(page, "wjpt-u10.swt", readFileSync(FIXTURE));
    let reimported: string | null = null;
    try {
      const trigger = () => page.getByTestId("swt-export-button");
      await openPage(page, `/tournaments/${id}`, trigger);
      await expect(trigger()).toHaveText("Export SWT");

      const check = page.waitForResponse(
        (r) => new URL(r.url()).pathname === `/api/tournaments/${id}/export/swt` && r.url().includes("check=1"),
      );
      await trigger().click();
      expect((await check).status()).toBe(200);

      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Export SwissChess .SWT file");
      await expect(dialog).toContainText("Experimental");
      // The always-present unproven-bytes note is folded into the notice, never listed raw.
      await expect(dialog).not.toContainText("Bytes of unproven meaning");

      await waitForAnimationsToSettle(page);
      const axe = await new AxeBuilder({ page })
        .include('[role="alertdialog"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
      expect(axe.violations).toEqual([]);

      const downloadEvent = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download" }).click();
      const download = await downloadEvent;
      expect(download.suggestedFilename()).toMatch(/\.swt$/i);
      await expect(dialog).toBeHidden();

      const path = await download.path();
      reimported = await importSwt(page, download.suggestedFilename(), readFileSync(path));
      expect(await driver.getPlayers(reimported)).toHaveLength(21);
      expect(await driver.getTournament(reimported)).toMatchObject({ type: "SWISS", rounds: 5 });
    } finally {
      if (reimported) await driver.deleteTournament(reimported);
      await driver.deleteTournament(id);
    }
  });
});
