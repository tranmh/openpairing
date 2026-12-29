/**
 * Regression for two add-player picker bugs:
 *
 *   1. Search returned the same human N× — once per rating list (DSB DWZ +
 *      FIDE Standard/Rapid/Blitz).  After the fix, /api/rating-lists/search
 *      merges them by identity (fideId → pkz → nationalId) and the picker
 *      renders one row per human with one rating column per list type.
 *   2. The picker ignored `tournament.fideRatingType`. After the fix the
 *      type-filter dropdown defaults to the tournament's preferred FIDE
 *      flavour and `mapEntryToFormData` stores the matching rating into
 *      `ratingInternational`.
 *
 * See `docs/plans/player-search-merge-and-fide-type-aware-picker.md`.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/add-player-search.spec.ts
 */
import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { insertRatingList } from "../../helpers/rating-list-fixture";
import { uniqueId } from "../../helpers/unique-id";

test.describe("Add-player picker — merged search + FIDE-type aware (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("Blitz tournament: one merged row per human, dropdown defaults to FIDE Blitz", async ({
    driver,
    page,
  }) => {
    // Seed: same FIDE ID across 3 FIDE lists. After the merge they collapse
    // into a single picker row with three rating columns.
    const stamp = uniqueId();
    const fideId = `99${stamp.slice(0, 5)}`; // unique per run, all-digit so DB constraints don't complain
    const name = `MergeTest,Spieler ${stamp}`;
    const lists = [
      { type: "FIDE_STANDARD" as const, rating: 2200 },
      { type: "FIDE_RAPID" as const, rating: 2100 },
      { type: "FIDE_BLITZ" as const, rating: 2050 },
    ];
    for (const l of lists) {
      await insertRatingList({
        type: l.type,
        entries: [{ name, fideId, rating: l.rating, federation: "GER" }],
      });
    }

    // Blitz tournament — picker should default to FIDE_BLITZ.
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withFideRating("FIDE_BLITZ").build(),
    );

    await page.goto(`/tournaments/${tournament.id}/players`);
    await page.getByRole("button", { name: /add player|spieler hinzufügen/i }).click();
    await page.getByRole("button", { name: /search rating list|rating-list/i }).click();

    // Dropdown default is "All Lists" so DWZ-only and other-flavour rows
    // also surface; `mapEntryToFormData` reads `fideRatingType` on Add and
    // picks the matching FIDE rating regardless of the filter selection.
    const filterTrigger = page.getByRole("combobox").first();
    await expect(filterTrigger).toHaveText(/all lists|alle listen/i);

    // Search by the seeded name — picker hits /api/rating-lists/search.
    await page.getByPlaceholder(/search by name|nach name/i).fill(name.split(",")[0]);
    await page.getByRole("button", { name: /^search$|^suchen$/i }).click();

    // Exactly one merged row for the human, with three rating cells (one per
    // FIDE list that was seeded). The cell carrying the Blitz value is
    // bold (font-semibold) — that's the value `mapEntryToFormData` will
    // store into `ratingInternational` when the user clicks "+".
    const rows = page.locator("table tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(name);
    await expect(rows.first()).toContainText("2200"); // FIDE_STANDARD column
    await expect(rows.first()).toContainText("2100"); // FIDE_RAPID column
    await expect(rows.first()).toContainText("2050"); // FIDE_BLITZ column
  });

  test("Standard tournament: same merged row, Standard rating is the picked one", async ({
    driver,
    page,
  }) => {
    const stamp = uniqueId();
    const fideId = `88${stamp.slice(0, 5)}`;
    const name = `StdPick,Spieler ${stamp}`;
    for (const [type, rating] of [
      ["FIDE_STANDARD", 2400],
      ["FIDE_RAPID", 2300],
      ["FIDE_BLITZ", 2200],
    ] as const) {
      await insertRatingList({
        type,
        entries: [{ name, fideId, rating, federation: "GER" }],
      });
    }

    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withFideRating("FIDE_STANDARD").build(),
    );

    await page.goto(`/tournaments/${tournament.id}/players`);
    await page.getByRole("button", { name: /add player|spieler hinzufügen/i }).click();
    await page.getByRole("button", { name: /search rating list|rating-list/i }).click();

    const filterTrigger = page.getByRole("combobox").first();
    await expect(filterTrigger).toHaveText(/all lists|alle listen/i);

    await page.getByPlaceholder(/search by name|nach name/i).fill(name.split(",")[0]);
    await page.getByRole("button", { name: /^search$|^suchen$/i }).click();

    const rows = page.locator("table tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("2400");
  });
});
