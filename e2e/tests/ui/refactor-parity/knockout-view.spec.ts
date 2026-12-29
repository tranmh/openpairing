/**
 * Refactor parity — KnockoutView (individual single elimination): result
 * entry in the round list (optimistic update + refresh, rollback on a forced
 * failure) and generating the next round.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { captureRequest, getRoundPairings, openPage, pinEnglish, recordMutations, sortedPlayers } from "./parity-helpers";

async function seedKnockout(driver: TournamentDriver) {
  const t = await driver.createTournament(
    new TournamentBuilder()
      .knockout({ bracketFormat: "SINGLE_ELIMINATION", seedingMethod: "BY_RATING", gamesPerMatch: 1 })
      .withRounds(2)
      .build(),
  );
  await driver.addPlayersBulk(t.id, sortedPlayers(4));
  await driver.generateRound(t.id);
  const pairings = await getRoundPairings(driver, t.id, 1);
  return { t, pairings };
}

async function openRoundList(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/pairings`, () =>
    page.getByRole("tab", { name: "Round List", exact: true }),
  );
  await page.getByRole("tab", { name: "Round List", exact: true }).click();
  await expect(page.getByRole("combobox").first()).toBeVisible();
}

function boardSelect(page: Page, board: number) {
  return page.locator("table tbody tr").nth(board).getByRole("combobox");
}

async function pickResult(page: Page, board: number, label: string) {
  await boardSelect(page, board).click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

test.describe("Refactor parity — knockout view", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("results in the round list, then generate the next round", async ({ driver, page }) => {
    const { t, pairings } = await seedKnockout(driver);
    expect(pairings).toHaveLength(2);
    const mutations = recordMutations(page);
    await openRoundList(page, t.id);

    const first = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 0, "1 - 0"));
    expect(first.body).toEqual({ results: [{ pairingId: pairings[0].id, result: "WHITE_WIN" }] });
    await expect(boardSelect(page, 0)).toHaveText(/^1 - 0/);

    const second = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 1, "0 - 1"));
    expect(second.body).toEqual({ results: [{ pairingId: pairings[1].id, result: "BLACK_WIN" }] });

    // Round complete after the refresh: the generate button appears.
    const generate = page.getByRole("button", { name: "Generate Next Round", exact: true });
    await expect(generate).toBeVisible({ timeout: 30_000 });
    const req = await captureRequest(page, "POST", /\/rounds$/, () => generate.click());
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds`);
    expect(req.search).toBe("");
    expect(req.body).toBeUndefined();
    await expect(page.getByText("Round generated successfully", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Final", exact: true })).toBeVisible({ timeout: 30_000 });

    // The final pits the two winners against each other.
    const finalPairings = await getRoundPairings(driver, t.id, 2);
    const finalists = new Set([finalPairings[0].whitePlayerId, finalPairings[0].blackPlayerId]);
    expect(finalists).toEqual(new Set([pairings[0].whitePlayerId, pairings[1].blackPlayerId]));
    expect(mutations.map((m) => m.method)).toEqual(["PATCH", "PATCH", "POST"]);
  });

  test("a failed result save rolls back and toasts the server message", async ({ driver, page }) => {
    const { t, pairings } = await seedKnockout(driver);
    await page.route(`**/api/tournaments/${t.id}/rounds/1`, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "KO forced failure" }) })
        : route.continue(),
    );
    await openRoundList(page, t.id);

    const req = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 0, "½ - ½"));
    expect(req.body).toEqual({ results: [{ pairingId: pairings[0].id, result: "DRAW" }] });
    await expect(page.getByText("KO forced failure", { exact: true })).toBeVisible();
    await expect(boardSelect(page, 0)).toHaveText(/^—/);
  });
});
