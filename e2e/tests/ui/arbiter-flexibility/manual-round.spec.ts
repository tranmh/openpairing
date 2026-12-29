/**
 * "Create round by hand" in the three pairing views and the match editor
 * (docs/plans/arbiter-flexibility.md, Phase 2), with axe on what opens.
 *
 * 1. PairingsView (SWISS): round 1 has a game without a result. "Pair
 *    manually" answers the acceptable PREVIOUS_ROUND_INCOMPLETE block in the
 *    BlockedActionDialog; accepting creates round 2 (one bye row per player)
 *    and opens the pairing editor.
 * 2. TeamPairingsView (SWISS_TEAM): "Create round by hand" creates an empty
 *    round 1 and opens the team pairing editor; two matches are placed and
 *    saved; the round shows them.
 * 3. KnockoutView (KNOCKOUT single elimination): the bracket round by hand is
 *    filled in the match editor with round 1's winners.
 * 4. KnockoutView (double elimination): the bracket side is asked first.
 *
 * The per-type server behaviour is e2e/tests/api/arbiter-flexibility/
 * manual-round-lifecycle.spec.ts; this file is the click flow.
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { completeRound, openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";

async function expectNoA11yViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

async function addTeams(driver: TournamentDriver, tid: string, teamCount: number, boards: number) {
  await driver.addPlayersBulk(tid, generatePlayers(teamCount * boards));
  const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
  for (const setup of generateTeams(teamCount, boards, players)) {
    const team = await driver.createTeam(tid, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(tid, team.id, setup.memberAssignments);
  }
  return (await driver.getTeams(tid)).sort((a, b) => a.startingRank - b.startingRank);
}

test.describe("Create a round by hand (pairings page)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("PairingsView (SWISS): accept the open round, round 2 by hand opens the editor", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    const r1 = await driver.generateRound(t.id);
    const game = (r1.pairings ?? []).find((p) => p.blackPlayerId !== null)!;
    await driver.submitResults(t.id, 1, [{ pairingId: game.id, result: "WHITE_WIN" }]);

    const create = page.getByTestId("create-manual-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => create);
    await expect(create).toBeEnabled({ timeout: 30_000 });
    await create.click();

    const dialog = page.getByTestId("blocked-action-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-consequence")).toBeVisible();
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');
    await page.getByTestId("blocked-action-accept").click();

    await expect(page.getByRole("button", { name: /^Round 2(?!\d)/ })).toBeVisible({ timeout: 30_000 });
    const r2 = await driver.getRound(t.id, 2);
    expect(r2.pairings).toHaveLength(4);
    expect((r2.pairings ?? []).every((p) => p.blackPlayerId === null)).toBe(true);
  });

  test("TeamPairingsView (SWISS_TEAM): round 1 by hand, two matches placed in the team editor", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    const teams = await addTeams(driver, t.id, 4, 2);

    const create = page.getByTestId("create-manual-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => create);
    await expect(create).toBeEnabled({ timeout: 30_000 });
    await create.click();

    const editor = page.getByTestId("match-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("match-editor-empty")).toBeVisible();

    await page.getByTestId("match-editor-add").click();
    await page.getByTestId("match-editor-add").click();
    await expect(page.getByTestId("match-editor-home-0").locator(`option[value="${teams[0].id}"]`)).toHaveCount(1);
    await page.getByTestId("match-editor-home-0").selectOption(teams[0].id);
    await page.getByTestId("match-editor-away-0").selectOption(teams[2].id);
    await page.getByTestId("match-editor-home-1").selectOption(teams[1].id);
    await page.getByTestId("match-editor-away-1").selectOption(teams[3].id);
    await expectNoA11yViolations(page, '[data-testid="match-editor"]');
    await page.getByTestId("match-editor-save").click();

    await expect(editor).toHaveCount(0, { timeout: 30_000 });
    // No round existed: round 1 is the one made by hand.
    const r1 = await driver.getRound(t.id, 1);
    const pairs = (r1.teamPairings ?? []).map((tp) => [tp.homeTeam.id, tp.awayTeam?.id]);
    expect(pairs).toEqual([
      [teams[0].id, teams[2].id],
      [teams[1].id, teams[3].id],
    ]);
    for (const tp of r1.teamPairings ?? []) expect(tp.boardPairings).toHaveLength(2);
    // The round's match cards show the teams (short name when there is one).
    await expect(page.getByText(teams[2].shortName || teams[2].name).first()).toBeVisible({ timeout: 30_000 });
  });

  test("KnockoutView (single elimination): the bracket round by hand is filled in the match editor", async ({ driver, page }) => {
    const t = await driver.createTournament({
      ...new TournamentBuilder().knockout().build(),
      koTiebreakPolicy: "MANUAL",
    });
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    const r1 = await driver.getRound(t.id, 1);
    const winners = (r1.pairings ?? []).filter((p) => p.blackPlayerId !== null).map((p) => p.whitePlayerId);

    const create = page.getByTestId("create-manual-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => create);
    await expect(create).toBeEnabled({ timeout: 30_000 });
    await create.click();

    const editor = page.getByTestId("match-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("match-editor-add").click();
    await page.getByTestId("match-editor-home-0").selectOption(winners[0]);
    await page.getByTestId("match-editor-away-0").selectOption(winners[1]);
    await expectNoA11yViolations(page, '[data-testid="match-editor"]');
    await page.getByTestId("match-editor-save").click();
    await expect(editor).toHaveCount(0, { timeout: 30_000 });

    const r2 = await driver.getRound(t.id, 2);
    expect(r2.koBracketType).toBe("WINNER");
    expect((r2.pairings ?? []).map((p) => [p.whitePlayerId, p.blackPlayerId, p.koBracketSlot])).toEqual([
      [winners[0], winners[1], 1],
    ]);
  });

  test("KnockoutView (double elimination): the bracket side is asked first", async ({ driver, page }) => {
    const t = await driver.createTournament({
      ...new TournamentBuilder().knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL" }).build(),
      koTiebreakPolicy: "MANUAL",
    });
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);

    const create = page.getByTestId("create-manual-round");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => create);
    await expect(create).toBeEnabled({ timeout: 30_000 });
    await create.click();
    const picker = page.getByTestId("ko-side-picker");
    await expect(picker).toBeVisible();
    await expectNoA11yViolations(page, '[data-testid="ko-side-picker"]');
    await picker.getByRole("button", { name: "Loser bracket" }).click();

    await expect(page.getByTestId("match-editor")).toBeVisible({ timeout: 30_000 });
    const r2 = await driver.getRound(t.id, 2);
    expect(r2.koBracketType).toBe("LOSER");
  });
});
