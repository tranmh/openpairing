/**
 * E2E for the TRF export warning on /tournaments/[id].
 *
 * FIDE does not rate players without birth date, FIDE ID or federation code,
 * so "TRF exportieren" first checks the file's players and, when any lack one
 * of those, shows a dialog naming them with "Trotzdem exportieren" as the
 * escape hatch. A complete field downloads straight away.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/tournaments/trf-missing-data-warning.spec.ts
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder } from "../../../data/player-builder";

function incompletePlayer(index: number) {
  return PlayerBuilder.create(index).withName(`Unvollständig ${index}`).build();
}

function completePlayer(index: number) {
  return PlayerBuilder.create(index)
    .withFideId(String(1_000_000 + index))
    .withBirthDate("1990-05-01")
    .withFederation("GER");
}

test.describe("TRF export — missing FIDE data warning (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("warns about players without birth date, FIDE ID or federation", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, [
      completePlayer(1).build(),
      PlayerBuilder.create(2).withName("Ohne Geburtsdatum").withFideId("1000002").build(),
      completePlayer(3).withName("Ohne Daten").build(),
      completePlayer(4).build(),
    ].map((p, i) =>
      // Player 3 keeps its name but loses every FIDE field.
      i === 2 ? { ...p, fideId: undefined, birthDate: undefined, federation: undefined } : p,
    ));

    await page.goto(`/tournaments/${t.id}`);
    await page.getByRole("button", { name: "TRF exportieren" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Fehlende Daten für die FIDE-Auswertung");
    await expect(dialog).toContainText("Bei 2 von 4 Spielern");
    await expect(dialog).toContainText("Ohne Geburtsdatum");
    await expect(dialog).toContainText("Ohne Daten");

    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Trotzdem exportieren" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.trf$/);
  });

  test("downloads directly when every player is complete", async ({ driver, page }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, [1, 2, 3, 4].map((i) => completePlayer(i).build()));

    await page.goto(`/tournaments/${t.id}`);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "TRF exportieren" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.trf$/);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  for (const width of [375, 768, 1280]) {
    test(`dialog is accessible and fits at ${width}px`, async ({ driver, page }) => {
      await page.setViewportSize({ width, height: 800 });
      const t = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).build(),
      );
      // Enough incomplete players to make the list scroll.
      await driver.addPlayersBulk(
        t.id,
        Array.from({ length: 20 }, (_, i) => incompletePlayer(i + 1)),
      );

      await page.goto(`/tournaments/${t.id}`);
      await page.getByRole("button", { name: "TRF exportieren" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Bei 20 von 20 Spielern");

      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(800);
      // Nothing inside (table, footer buttons) may overflow the dialog.
      const overflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      const axe = await new AxeBuilder({ page })
        .include('[role="alertdialog"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      if (axe.violations.length > 0) {
        console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
      }
      expect(axe.violations).toEqual([]);
    });
  }
});
