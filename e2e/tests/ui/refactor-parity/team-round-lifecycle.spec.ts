/**
 * Refactor parity — round lifecycle in TeamPairingsView: reopen a completed
 * team round (native confirm), delete the latest team round (AlertDialog),
 * delete a reopened round, and the "delete the later round" way out of
 * KO_RESULT_LATER_ROUND in the team view embedded in the knockout bracket
 * (KNOCKOUT_TEAM). Pinned before the team view moves onto the shared round
 * hooks (docs/plans/entropy-refactoring-round-2.md, Issue 4, step 0).
 *
 * No pairing engine: the SWISS_TEAM rounds are made by hand (POST
 * /rounds?manual=1, then PATCH …/team-pairings), the knockout rounds are
 * paired by the bracket (no bbpPairings binary needed).
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { RoundData, TeamData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { postRound, type BlockPayload } from "../../../helpers/blocks";
import { captureRequest, openPage, pinEnglish, recordMutations } from "./parity-helpers";

/** Four teams of two, strongest first; the roster map tells home from away on a board. */
async function addTeams(driver: TournamentDriver, tid: string) {
  await driver.addPlayersBulk(tid, generatePlayers(8));
  const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
  for (const setup of generateTeams(4, 2, players)) {
    const team = await driver.createTeam(tid, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(tid, team.id, setup.memberAssignments);
  }
  const teams = (await driver.getTeams(tid)).sort((a, b) => a.startingRank - b.startingRank);
  const teamOfPlayer = new Map(teams.flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)));
  return { teams, teamOfPlayer };
}

/** The white/black result that makes the home team win (`homeWins`) or lose a board. */
function homeResult(teamOfPlayer: Map<string, string>, homeTeamId: string, whitePlayerId: string, homeWins: boolean) {
  const homeIsWhite = teamOfPlayer.get(whitePlayerId) === homeTeamId;
  return homeIsWhite === homeWins ? "WHITE_WIN" : "BLACK_WIN";
}

/** Every board of every match: the home team wins it. */
function allHomeWins(round: RoundData, teamOfPlayer: Map<string, string>) {
  return (round.teamPairings ?? []).flatMap((tp) =>
    tp.boardPairings
      .filter((bp) => bp.blackPlayerId !== null)
      .map((bp) => ({ boardPairingId: bp.id, result: homeResult(teamOfPlayer, tp.homeTeam.id, bp.whitePlayerId, true) })),
  );
}

/** A SWISS_TEAM round made by hand with the two given matches (no engine). */
async function manualTeamRound(
  driver: TournamentDriver,
  tid: string,
  roundNumber: number,
  matches: [TeamData, TeamData][],
): Promise<RoundData> {
  const created = await postRound(driver, tid, { manual: true });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const placed = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${roundNumber}/team-pairings`, {
    additions: matches.map(([home, away]) => ({ homeTeamId: home.id, awayTeamId: away.id })),
  });
  expect(placed.status, JSON.stringify(placed.body)).toBe(200);
  return placed.body as RoundData;
}

/** SWISS_TEAM with round 1 made by hand and completed (home wins every board). */
async function seedCompletedTeamRound(driver: TournamentDriver) {
  const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
  const { teams, teamOfPlayer } = await addTeams(driver, t.id);
  const r1 = await manualTeamRound(driver, t.id, 1, [
    [teams[0], teams[2]],
    [teams[1], teams[3]],
  ]);
  await driver.submitBoardResults(t.id, 1, allHomeWins(r1, teamOfPlayer));
  expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
  return { t, teams, teamOfPlayer };
}

/** A team round tab ("R1 ✓", "R2 ○", …). */
const teamTab = (page: Page, n: number) => page.getByRole("button", { name: new RegExp(`^R${n}(?!\\d)`) });

/** The board result selects of the round on show (a board with a result has no lineup select). */
const resultSelects = (page: Page) => page.locator("table tbody tr").getByRole("combobox");

test.describe("Refactor parity — team round lifecycle", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS_TEAM: reopen a completed round — dismissing the confirm sends nothing, accepting reopens it", async ({
    driver,
    page,
  }) => {
    const { t } = await seedCompletedTeamRound(driver);
    const mutations = recordMutations(page);
    const reopen = page.getByTestId("team-reopen-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => reopen);
    // Completed: results are plain text, the round cannot be deleted.
    await expect(resultSelects(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete Round", exact: true })).toHaveCount(0);
    await expect(teamTab(page, 1)).toContainText("✓");

    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.dismiss();
    });
    await reopen.click();
    expect(confirmText).toContain("This completed round will be reopened");
    await expect(resultSelects(page)).toHaveCount(0);
    expect(mutations).toEqual([]);

    page.once("dialog", (d) => void d.accept());
    const req = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => reopen.click());
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/1`);
    expect(req.body).toEqual({ action: "reopen" });

    // Reopened (IN_PROGRESS): every board's result is a select again, the
    // tab shows the round under way, and the round may now be deleted.
    await expect(resultSelects(page)).toHaveCount(4, { timeout: 30_000 });
    await expect(resultSelects(page).first()).toHaveText(/^1 - 0/);
    await expect(teamTab(page, 1)).toContainText("●");
    await expect(reopen).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete Round", exact: true })).toBeVisible();
    expect((await driver.getRound(t.id, 1)).status).toBe("IN_PROGRESS");
    expect(mutations).toHaveLength(1);
  });

  test("SWISS_TEAM: a reopened round can be deleted — back to the empty state", async ({ driver, page }) => {
    const { t } = await seedCompletedTeamRound(driver);
    const mutations = recordMutations(page);
    const reopen = page.getByTestId("team-reopen-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => reopen);

    page.once("dialog", (d) => void d.accept());
    await captureRequest(page, "PATCH", /\/rounds\/1$/, () => reopen.click());
    const del = page.getByRole("button", { name: "Delete Round", exact: true });
    await expect(del).toBeVisible({ timeout: 30_000 });

    await del.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Delete Round 1?");
    await expect(dialog).toContainText("This will remove all team pairings and board results for this round.");
    const req = await captureRequest(page, "DELETE", /\/rounds\/1$/, () =>
      dialog.getByRole("button", { name: "Delete", exact: true }).click(),
    );
    expect(req.body).toBeUndefined();

    await expect(teamTab(page, 1)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText(/^No rounds yet\./)).toBeVisible();
    expect(mutations.map((m) => [m.method, m.path])).toEqual([
      ["PATCH", `/api/tournaments/${t.id}/rounds/1`],
      ["DELETE", `/api/tournaments/${t.id}/rounds/1`],
    ]);
  });

  test("SWISS_TEAM: deleting the latest round — cancel sends nothing, delete selects the previous round", async ({
    driver,
    page,
  }) => {
    const { t, teams } = await seedCompletedTeamRound(driver);
    await manualTeamRound(driver, t.id, 2, [
      [teams[0], teams[1]],
      [teams[2], teams[3]],
    ]);
    const mutations = recordMutations(page);
    const del = page.getByRole("button", { name: "Delete Round", exact: true });
    await openPage(page, `/tournaments/${t.id}/pairings`, () => del);
    await expect(teamTab(page, 2)).toBeVisible();

    await del.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Delete Round 2?");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(mutations).toEqual([]);

    await del.click();
    await expect(dialog).toContainText("Delete Round 2?");
    const req = await captureRequest(page, "DELETE", /\/rounds\/2$/, () =>
      dialog.getByRole("button", { name: "Delete", exact: true }).click(),
    );
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/2`);
    expect(req.body).toBeUndefined();

    // Round 2 is gone; round 1 (completed) is on show again: reopen, no delete.
    await expect(teamTab(page, 2)).toHaveCount(0, { timeout: 30_000 });
    await expect(teamTab(page, 1)).toBeVisible();
    await expect(page.getByTestId("team-reopen-round")).toBeVisible({ timeout: 30_000 });
    await expect(del).toHaveCount(0);
    expect((await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`)).status).toBe(404);
    expect(mutations).toHaveLength(1);
  });

  // The team view's "delete the later round" (F-A9) exists only in the team
  // knockout bracket: a board result that flips a match the final was paired
  // from answers KO_RESULT_LATER_ROUND, whose way out deletes the final.
  test("KNOCKOUT_TEAM: the KO_RESULT_LATER_ROUND way out deletes the later round from the team result entry", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockoutTeam(2).build());
    const { teamOfPlayer } = await addTeams(driver, t.id);
    await driver.generateRound(t.id);
    const r1 = await driver.getRound(t.id, 1);
    const matches = (r1.teamPairings ?? []).filter((tp) => tp.awayTeam);
    expect(matches).toHaveLength(2);
    // Each match 1½ – ½ for the home team: board 1 won, board 2 drawn. Flipping
    // board 1 of the first match hands that match to the away team.
    await driver.submitBoardResults(
      t.id,
      1,
      matches.flatMap((tp) => [
        { boardPairingId: tp.boardPairings[0].id, result: homeResult(teamOfPlayer, tp.homeTeam.id, tp.boardPairings[0].whitePlayerId, true) },
        { boardPairingId: tp.boardPairings[1].id, result: "DRAW" },
      ]),
    );
    await driver.generateRound(t.id);
    expect((await driver.getRound(t.id, 2)).status).toBe("PAIRED");
    const reopened = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, { action: "reopen" });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);

    const first = matches[0];
    const board = first.boardPairings[0];
    const flipped = homeResult(teamOfPlayer, first.homeTeam.id, board.whitePlayerId, false);
    // The refused flip writes nothing; its block names the way out.
    const probe = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      boardResults: [{ boardPairingId: board.id, result: flipped }],
    });
    expect(probe.status, JSON.stringify(probe.body)).toBe(409);
    const block = (probe.body as { block: BlockPayload }).block;
    expect(block.code).toBe("KO_RESULT_LATER_ROUND");
    const deleteLabel = block.workarounds.find((w) => w.id === "deleteRound")!.label;

    const mutations = recordMutations(page);
    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("tab", { name: "Round List", exact: true }),
    );
    await page.getByRole("tab", { name: "Round List", exact: true }).click();
    await expect(teamTab(page, 2)).toBeVisible();
    await teamTab(page, 1).click();
    // Board 1 of the first match, home perspective.
    const select = page.locator("table tbody tr").first().getByRole("combobox");
    await expect(select).toHaveText(/^1 - 0/, { timeout: 30_000 });

    const refused = await captureRequest(page, "PATCH", /\/rounds\/1$/, async () => {
      await select.click();
      await page.getByRole("option", { name: "0 - 1", exact: true }).click();
    });
    expect(refused.body).toEqual({ boardResults: [{ boardPairingId: board.id, result: flipped }] });
    const dialog = page.getByTestId("blocked-action-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toHaveText(block.reason);
    await expect(page.getByTestId("blocked-action-accept")).toHaveCount(0);
    // Rolled back to the server's result.
    await expect(select).toHaveText(/^1 - 0/);

    const way = page.getByTestId("blocked-workaround-deleteRound");
    await expect(way).toHaveText(deleteLabel);
    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.accept();
    });
    // The final is still PAIRED: deleted without a reopen first.
    const del = await captureRequest(page, "DELETE", /\/rounds\/2$/, () => way.click());
    expect(confirmText).toContain("This will delete all pairings for this round.");
    expect(del.path).toBe(`/api/tournaments/${t.id}/rounds/2`);
    expect(del.body).toBeUndefined();

    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(teamTab(page, 2)).toHaveCount(0, { timeout: 30_000 });
    // The knockout view around it reads its rounds from the refreshed page.
    await expect(page.getByRole("button", { name: "Final", exact: true })).toHaveCount(0, { timeout: 30_000 });
    expect((await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`)).status).toBe(404);
    // The refused change was not kept.
    const after = await driver.getRound(t.id, 1);
    const kept = (after.teamPairings ?? []).flatMap((tp) => tp.boardPairings).find((bp) => bp.id === board.id);
    expect(kept?.result).not.toBe(flipped);
    expect(mutations.map((m) => [m.method, m.path])).toEqual([
      ["PATCH", `/api/tournaments/${t.id}/rounds/1`],
      ["DELETE", `/api/tournaments/${t.id}/rounds/2`],
    ]);
  });
});
