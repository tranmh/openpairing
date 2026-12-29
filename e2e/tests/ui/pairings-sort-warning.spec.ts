/**
 * E2E for the pre-R1 sort-warning dialog on /tournaments/[id]/pairings.
 *
 * The check fires when participants aren't seeded by rating; the dialog must
 * offer a "Trotzdem fortfahren" escape hatch in every empty-state entry point:
 *   - Swiss          → "Runde 1 generieren"
 *   - RR (manual)    → "Runde hinzufügen"
 *   - RR (standard)  → "Alle Runden generieren"
 *
 * Bug being covered: the dialog was only mounted in the main-UI branch of
 * pairings-view; for rounds.length === 0 it never rendered, so arbiters with
 * an unsorted list got a toast warning and no way to override.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/pairings-sort-warning.spec.ts
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";

// Players intentionally inserted in *ascending* rating order so startingRank=1
// gets the weakest player — guaranteed to fail isSortedByRating.
function unsortedPlayers(count: number) {
  return Array.from({ length: count }, (_, i) =>
    PlayerBuilder.create(i + 1)
      .withName(`Player ${String(i + 1).padStart(2, "0")}`)
      .withRating(1200 + i * 100)
      .build(),
  );
}

async function expectContinueAnywayAndProceed(page: Page) {
  const continueBtn = page.getByRole("button", { name: "Trotzdem fortfahren" });
  await expect(continueBtn).toBeVisible();
  await continueBtn.click();
  // After the override the round selector renders R1.
  await expect(
    page.getByRole("button", { name: /^Runde 1/ }).first(),
  ).toBeVisible({ timeout: 30_000 });
}

test.describe("Pairings sort-warning dialog — empty state (UI)", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  test("Swiss empty state shows dialog with Trotzdem fortfahren", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, unsortedPlayers(4));

    await page.goto(`/tournaments/${t.id}/pairings`);
    await page.getByRole("button", { name: "Runde 1 generieren" }).click();
    await expectContinueAnywayAndProceed(page);
  });

  test("Round Robin (manual) empty state shows dialog with Trotzdem fortfahren", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().roundRobin("manual").withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, unsortedPlayers(4));

    await page.goto(`/tournaments/${t.id}/pairings`);
    await page.getByRole("button", { name: "Runde hinzufügen" }).click();
    await expectContinueAnywayAndProceed(page);
  });

  test("Round Robin (standard) empty state shows dialog with Trotzdem fortfahren", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().roundRobin("standard").withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, unsortedPlayers(4));

    await page.goto(`/tournaments/${t.id}/pairings`);
    await page.getByRole("button", { name: "Alle Runden generieren" }).click();
    await expectContinueAnywayAndProceed(page);
  });
});
