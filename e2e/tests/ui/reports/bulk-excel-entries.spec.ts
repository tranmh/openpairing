/**
 * The bulk output dialog's Excel request names a round for every entry of a
 * round-specific report type (`type:round`). The Excel export refuses a
 * round-specific bulk entry without a round (400), so the dialog must never
 * send one. Its Excel mode lists only what the export can build for the
 * tournament (no print-only types; a knockout's standings and crosstable are
 * built, ranked by the bracket — F-B6), and a selection
 * kept from print mode that Excel cannot build is not sent.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/reports/bulk-excel-entries.spec.ts
 */
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { alternatingResults } from "../../../data/result-generators";
import { runTournament } from "../../../helpers/tournament-runner";

/** `REPORT_TYPES[].roundSpecific` (src/lib/reports/format.ts). */
const ROUND_SPECIFIC = new Set(["pairings", "results", "standings", "standings-2col"]);

test.describe("Bulk output dialog → Excel", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("every round-specific entry carries its round; the export answers 200", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6));
    await runTournament(driver, t.id, 2, alternatingResults);

    await page.goto(`/tournaments/${t.id}/reports`);
    await page.getByRole("button", { name: "Massenausgabe" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Two round-specific types (all completed rounds pre-selected) and one
    // whole-tournament type.
    for (const label of ["Startrangliste", "Paarungen", "Rangliste"]) {
      await dialog.getByText(label, { exact: true }).click();
    }
    await dialog.getByRole("button", { name: "Excel" }).click();

    const request = page.waitForRequest((req) => req.url().includes("/export/excel"));
    const response = page.waitForResponse((res) => res.url().includes("/export/excel"));
    await dialog.getByRole("button", { name: /Generieren/ }).click();

    const url = new URL((await request).url());
    expect(url.searchParams.get("bulk")).toBe("true");
    const entries = url.searchParams.get("reports")!.split(",");
    expect(entries.sort()).toEqual(
      ["pairings:1", "pairings:2", "standings:1", "standings:2", "starting-rank"].sort(),
    );
    for (const entry of entries) {
      const [type, round] = entry.split(":");
      if (ROUND_SPECIFIC.has(type)) expect(round, entry).toMatch(/^\d+$/);
    }
    expect((await response).status()).toBe(200);
  });

  test("Excel mode hides print-only types; a print-mode selection Excel cannot build is not sent", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6));
    await runTournament(driver, t.id, 1, alternatingResults);

    await page.goto(`/tournaments/${t.id}/reports`);
    await page.getByRole("button", { name: "Massenausgabe" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Print mode (default) lists the print-only types; tick two of them.
    for (const label of ["Namenskarten", "Preisliste", "Startrangliste"]) {
      await dialog.getByText(label, { exact: true }).click();
    }
    await expect(dialog.getByRole("button", { name: "Generieren (3 Berichte)" })).toBeVisible();

    await dialog.getByRole("button", { name: "Excel" }).click();
    for (const label of ["Namenskarten", "Partieprotokolle", "Preisliste"]) {
      await expect(dialog.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(dialog.getByText("Rangliste", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Generieren (1 Berichte)" })).toBeVisible();

    const request = page.waitForRequest((req) => req.url().includes("/export/excel"));
    const response = page.waitForResponse((res) => res.url().includes("/export/excel"));
    await dialog.getByRole("button", { name: /Generieren/ }).click();
    expect(new URL((await request).url()).searchParams.get("reports")).toBe("starting-rank");
    expect((await response).status()).toBe(200);
  });

  test("F-B6: KNOCKOUT: Excel mode offers the standings and crosstable (ranked by the bracket); print-only types hidden", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    await page.goto(`/tournaments/${t.id}/reports`);
    await page.getByRole("button", { name: "Massenausgabe" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const tables = ["Rangliste", "Rangliste (2-spaltig)", "Kreuztabelle"];
    for (const label of tables) {
      await expect(dialog.getByText(label, { exact: true })).toBeVisible();
    }
    await dialog.getByRole("button", { name: "Excel" }).click();
    for (const label of tables) {
      await expect(dialog.getByText(label, { exact: true })).toBeVisible();
    }
    for (const label of ["Namenskarten", "Mannschaftsprotokolle", "Preisliste"]) {
      await expect(dialog.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(dialog.getByText("Startrangliste", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Drucken / PDF" }).click();
    await expect(dialog.getByText("Kreuztabelle", { exact: true })).toBeVisible();
  });
});
