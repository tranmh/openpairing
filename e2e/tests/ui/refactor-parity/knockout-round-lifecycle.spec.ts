/**
 * Refactor parity — round lifecycle in KnockoutView (individual single
 * elimination): reopen a completed round (`ko-reopen-round`, native confirm),
 * delete the latest round (`ko-delete-round`, native confirm) and the
 * "delete the later round" way out of KO_RESULT_LATER_ROUND (a completed
 * later round is reopened first, then deleted). Pinned before the knockout
 * view moves onto the shared round hooks
 * (docs/plans/entropy-refactoring-round-2.md, Issue 4, step 0).
 *
 * The bracket pairs its rounds itself: no bbpPairings binary needed.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import type { BlockPayload } from "../../../helpers/blocks";
import {
  captureRequest,
  completeRound,
  getRoundPairings,
  openPage,
  pinEnglish,
  recordMutations,
  sortedPlayers,
} from "./parity-helpers";

async function seedKnockout(driver: TournamentDriver, players: number, rounds: number) {
  const t = await driver.createTournament(
    new TournamentBuilder()
      .knockout({ bracketFormat: "SINGLE_ELIMINATION", seedingMethod: "BY_RATING", gamesPerMatch: 1 })
      .withRounds(rounds)
      .build(),
  );
  await driver.addPlayersBulk(t.id, sortedPlayers(players));
  await driver.generateRound(t.id);
  return t;
}

const roundTab = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true });

async function openRoundList(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/pairings`, () =>
    page.getByRole("tab", { name: "Round List", exact: true }),
  );
  await page.getByRole("tab", { name: "Round List", exact: true }).click();
}

function boardSelect(page: Page, board: number) {
  return page.locator("table tbody tr").nth(board).getByRole("combobox");
}

test.describe("Refactor parity — knockout round lifecycle", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("reopen a completed round: dismissing the confirm sends nothing, accepting reopens it", async ({
    driver,
    page,
  }) => {
    const t = await seedKnockout(driver, 4, 2);
    await completeRound(driver, t.id, 1);
    const mutations = recordMutations(page);
    await openRoundList(page, t.id);
    const reopen = page.getByTestId("ko-reopen-round");
    await expect(reopen).toBeVisible();
    // Completed: the result selects are locked, the round cannot be deleted.
    await expect(boardSelect(page, 0)).toBeDisabled();
    await expect(page.getByTestId("ko-delete-round")).toHaveCount(0);

    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.dismiss();
    });
    await reopen.click();
    expect(confirmText).toContain("This completed round will be reopened");
    await expect(boardSelect(page, 0)).toBeDisabled();
    expect(mutations).toEqual([]);

    page.once("dialog", (d) => void d.accept());
    const req = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => reopen.click());
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/1`);
    expect(req.body).toEqual({ action: "reopen" });

    // After the page refresh: the round is under way again — results open,
    // the reopen button gone, the (latest) round deletable.
    await expect(boardSelect(page, 0)).toBeEnabled({ timeout: 30_000 });
    await expect(boardSelect(page, 0)).toHaveText(/^1 - 0/);
    await expect(reopen).toHaveCount(0);
    await expect(page.getByTestId("ko-delete-round")).toBeVisible();
    expect((await driver.getRound(t.id, 1)).status).toBe("IN_PROGRESS");
    expect(mutations).toHaveLength(1);
  });

  test("delete the only round: dismissing the confirm sends nothing, accepting empties the bracket", async ({
    driver,
    page,
  }) => {
    const t = await seedKnockout(driver, 4, 2);
    const mutations = recordMutations(page);
    const del = page.getByTestId("ko-delete-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => del);

    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.dismiss();
    });
    await del.click();
    expect(confirmText).toContain("This will delete all pairings for this round.");
    await expect(roundTab(page, "Semi-Final")).toBeVisible();
    expect(mutations).toEqual([]);

    page.once("dialog", (d) => void d.accept());
    const req = await captureRequest(page, "DELETE", /\/rounds\/1$/, () => del.click());
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/1`);
    expect(req.body).toBeUndefined();

    await expect(roundTab(page, "Semi-Final")).toHaveCount(0, { timeout: 30_000 });
    await expect(del).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Generate First Round", exact: true })).toBeVisible();
    expect((await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/1`)).status).toBe(404);
    expect(mutations).toHaveLength(1);
  });

  test("only the latest round offers delete; deleting it selects the previous round again", async ({
    driver,
    page,
  }) => {
    const t = await seedKnockout(driver, 4, 2);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const mutations = recordMutations(page);
    const del = page.getByTestId("ko-delete-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => roundTab(page, "Final"));

    // The completed semi-final (not the latest round): reopen, no delete.
    await roundTab(page, "Semi-Final").click();
    await expect(page.getByTestId("ko-reopen-round")).toBeVisible();
    await expect(del).toHaveCount(0);

    await roundTab(page, "Final").click();
    await expect(del).toBeVisible();
    await expect(page.getByTestId("ko-reopen-round")).toHaveCount(0);
    page.once("dialog", (d) => void d.accept());
    const req = await captureRequest(page, "DELETE", /\/rounds\/2$/, () => del.click());
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/2`);
    expect(req.body).toBeUndefined();

    await expect(roundTab(page, "Final")).toHaveCount(0, { timeout: 30_000 });
    await expect(roundTab(page, "Semi-Final")).toBeVisible();
    // The selection fell back to the semi-final: completed, so reopen again.
    await expect(page.getByTestId("ko-reopen-round")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Generate Next Round", exact: true })).toBeVisible();
    expect(mutations).toHaveLength(1);
  });

  test("KO_RESULT_LATER_ROUND: the way out reopens the completed later round, then deletes it", async ({
    driver,
    page,
  }) => {
    const t = await seedKnockout(driver, 8, 3);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 2);
    expect((await driver.getRound(t.id, 2)).status).toBe("COMPLETED");
    const reopened = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, { action: "reopen" });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    const first = (await getRoundPairings(driver, t.id, 1))[0];

    // The refused flip writes nothing; its block names the way out.
    const probe = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      results: [{ pairingId: first.id, result: "BLACK_WIN" }],
    });
    expect(probe.status, JSON.stringify(probe.body)).toBe(409);
    const block = (probe.body as { block: BlockPayload }).block;
    expect(block.code).toBe("KO_RESULT_LATER_ROUND");
    const deleteLabel = block.workarounds.find((w) => w.id === "deleteRound")!.label;

    const mutations = recordMutations(page);
    await openRoundList(page, t.id);
    await roundTab(page, "Quarter-Final").click();
    const select = boardSelect(page, 0);
    await expect(select).toHaveText(/^1 - 0/);

    const flip = () =>
      captureRequest(page, "PATCH", /\/rounds\/1$/, async () => {
        await select.click();
        await page.getByRole("option", { name: "0 - 1", exact: true }).click();
      });
    const dialog = page.getByTestId("blocked-action-dialog");
    const way = page.getByTestId("blocked-workaround-deleteRound");

    // Dismissing the confirm keeps the later round.
    const refused = await flip();
    expect(refused.body).toEqual({ results: [{ pairingId: first.id, result: "BLACK_WIN" }] });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toHaveText(block.reason);
    await expect(way).toHaveText(deleteLabel);
    // Rolled back to the server's result.
    await expect(select).toHaveText(/^1 - 0/);
    page.once("dialog", (d) => void d.dismiss());
    await way.click();
    await expect(dialog).toHaveCount(0);
    await expect(roundTab(page, "Semi-Final")).toBeVisible();
    expect(mutations).toHaveLength(1);

    // Accepting it: reopen the completed semi-final, then delete it.
    await flip();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.accept();
    });
    const del = await captureRequest(page, "DELETE", /\/rounds\/2$/, () => way.click());
    expect(confirmText).toContain("This will delete all pairings for this round.");
    expect(del.body).toBeUndefined();

    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(roundTab(page, "Semi-Final")).toHaveCount(0, { timeout: 30_000 });
    expect((await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`)).status).toBe(404);
    // The refused change was not kept.
    expect((await getRoundPairings(driver, t.id, 1))[0].result).toBe("WHITE_WIN");
    expect(mutations.map((m) => [m.method, m.path, m.body])).toEqual([
      ["PATCH", `/api/tournaments/${t.id}/rounds/1`, { results: [{ pairingId: first.id, result: "BLACK_WIN" }] }],
      ["PATCH", `/api/tournaments/${t.id}/rounds/1`, { results: [{ pairingId: first.id, result: "BLACK_WIN" }] }],
      ["PATCH", `/api/tournaments/${t.id}/rounds/2`, { action: "reopen" }],
      ["DELETE", `/api/tournaments/${t.id}/rounds/2`, undefined],
    ]);
  });
});
