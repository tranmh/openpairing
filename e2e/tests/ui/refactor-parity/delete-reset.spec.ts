/**
 * Refactor parity — deleting rounds in PairingsView: the latest SWISS round,
 * the last remaining SWISS round (back to the empty state), "Reset all
 * pairings" of an automatic ROUND_ROBIN and the WAM schedule reset.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import {
  captureRequest,
  completeRound,
  getRoundPairings,
  nameOf,
  openPage,
  pairingRows,
  pinEnglish,
  recordMutations,
  sortedPlayers,
} from "./parity-helpers";

const EMPTY_STATE = "No rounds yet. Generate the first round to start the tournament.";

/**
 * Clicks a round chip once the round on show has loaded, and waits until the
 * table shows that round. A chip clicked while the initial round's GET was
 * still in flight used to be overtaken by that late response (follow-up 14,
 * fixed; pinned in generation-gates.spec.ts, "round loads are ordered").
 */
async function selectRound(page: Page, driver: TournamentDriver, tournamentId: string, roundNumber: number) {
  await expect(pairingRows(page).first()).toBeVisible();
  const expected = (await getRoundPairings(driver, tournamentId, roundNumber)).map((p) => p.whitePlayer?.name ?? "");
  await page.getByRole("button", { name: new RegExp(`^Round ${roundNumber}(?!\\d)`) }).click();
  await expect
    .poll(async () => (await pairingRows(page).locator("td.cell-white").allInnerTexts()).map(nameOf).sort())
    .toEqual([...expected].sort());
}

async function confirmDelete(page: Page, title: string) {
  await expect(page.getByRole("alertdialog")).toContainText(title);
  return page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
}

test.describe("Refactor parity — delete round / reset all", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS: deleting the latest round selects the previous one", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^Round 2/ }));
    await page.getByRole("button", { name: /^Round 2/ }).click();
    await page.getByRole("button", { name: "Delete Round", exact: true }).click();

    // Cancel first: nothing is sent.
    await expect(page.getByRole("alertdialog")).toContainText("Delete Round 2?");
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel", exact: true }).click();
    expect(mutations).toEqual([]);

    await page.getByRole("button", { name: "Delete Round", exact: true }).click();
    const req = await captureRequest(page, "DELETE", /\/rounds\/2$/, () => confirmDelete(page, "Delete Round 2?"));
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/2`);
    expect(req.body).toBeUndefined();

    await expect(page.getByRole("button", { name: /^Round 2/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Round 1/ })).toBeVisible();
    await expect(page.locator("span.bg-tag").filter({ hasText: /^Completed$/ })).toBeVisible();
    await expect(pairingRows(page)).toHaveCount(2);
    expect(mutations).toHaveLength(1);
  });

  test("SWISS: deleting the only round returns to the empty state", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Delete Round", exact: true }),
    );
    await page.getByRole("button", { name: "Delete Round", exact: true }).click();
    await captureRequest(page, "DELETE", /\/rounds\/1$/, () => confirmDelete(page, "Delete Round 1?"));
    await expect(page.getByText(EMPTY_STATE)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate Round 1", exact: true })).toBeVisible();
  });

  test("ROUND_ROBIN (standard): reset all pairings returns to the empty state", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin("standard").withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^Round 1/ }));
    await expect(page.getByRole("button", { name: /^Round 3/ })).toBeVisible();
    await selectRound(page, driver, t.id, 1);
    await page.getByRole("button", { name: "Reset All Pairings", exact: true }).click();
    const req = await captureRequest(page, "DELETE", /\/rounds\/1$/, () => confirmDelete(page, "Reset All Pairings?"));
    expect(req.body).toBeUndefined();

    await expect(page.getByText(EMPTY_STATE)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate All Rounds", exact: true })).toBeVisible();
    expect(mutations).toHaveLength(1);
  });

  test("WAM: deleting resets the whole schedule", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().wam().withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6, { groupSplit: ["A", "A", "A", "B", "B", "B"] }));
    await driver.generateRound(t.id);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^Round 1/ }));
    await selectRound(page, driver, t.id, 1);
    await expect(page.getByRole("heading", { name: /Group A/ })).toBeVisible();
    await page.getByRole("button", { name: "Delete Round", exact: true }).click();
    const req = await captureRequest(page, "DELETE", /\/rounds\/1$/, () => confirmDelete(page, "Delete Round 1?"));
    expect(req.body).toBeUndefined();

    await expect(page.getByText(EMPTY_STATE)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Round \d/ })).toHaveCount(0);
  });
});
