/**
 * Test copies in the browser (docs/plans/arbiter-flexibility.md, Phase 6),
 * with axe on every new surface:
 *
 * 1. Overview → "Duplicate" → "Test copy" + "Include rounds and results" →
 *    the copy's pairings page: the TEST banner (with the link back to the
 *    original) and "Fill with random results" (PairingsView, SWISS); filling
 *    completes the round; the original has neither banner nor button.
 * 2. TeamPairingsView (SWISS_TEAM) and KnockoutView (KNOCKOUT): the button on a
 *    test copy fills the round.
 * 3. `?duplicate=test` (a block's workaround link) opens the dialog on "Test copy".
 *
 * The per-type server behaviour is e2e/tests/api/arbiter-flexibility/test-copy.spec.ts.
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";
import { testCopyWithRounds } from "../../../helpers/test-copy";

async function expectNoA11yViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

/** Click "Fill with random results", confirm, wait for the fill's answer. */
async function fillThroughDialog(page: Page) {
  await page.getByTestId("fill-random-round").first().click();
  const dialog = page.getByTestId("fill-random-dialog");
  await expect(dialog).toBeVisible();
  await expectNoA11yViolations(page, '[data-testid="fill-random-dialog"]');
  const answer = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/fill-random"),
    { timeout: 60_000 },
  );
  await page.getByTestId("fill-random-confirm").click();
  expect((await answer).status()).toBe(200);
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

test.describe("Test copy (overview, banner, fill button)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("Duplicate → test copy with rounds → banner and fill button; the original has neither", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);

    await openPage(page, `/tournaments/${t.id}`, () => page.getByTestId("duplicate-tournament"));
    await expect(page.getByTestId("test-copy-banner")).toHaveCount(0);
    await page.getByTestId("duplicate-tournament").click();
    const dialog = page.getByTestId("duplicate-dialog");
    await expect(dialog).toBeVisible();
    await page.getByTestId("duplicate-mode-test").check();
    await expect(page.getByTestId("duplicate-with-rounds")).toBeEnabled();
    await expectNoA11yViolations(page, '[data-testid="duplicate-dialog"]');
    await page.getByTestId("duplicate-confirm").click();

    await page.waitForURL((url) => url.pathname.endsWith("/pairings") && !url.pathname.includes(t.id), {
      timeout: 60_000,
    });
    const banner = page.getByTestId("test-copy-banner");
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner).toContainText("TEST COPY");
    await expect(page.getByTestId("test-copy-original-link")).toHaveAttribute("href", `/tournaments/${t.id}`);
    await expectNoA11yViolations(page, '[data-testid="test-copy-banner"]');

    // Round 1 came along; fill it.
    await fillThroughDialog(page);
    await expect(page.getByTestId("fill-random-round")).toHaveCount(0, { timeout: 30_000 });

    // The original: no banner, no button, round 1 still without results.
    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    await expect(page.getByTestId("test-copy-banner")).toHaveCount(0);
    await expect(page.getByTestId("fill-random-round")).toHaveCount(0);
    const round = await driver.getRound(t.id, 1);
    expect((round.pairings ?? []).filter((p) => p.blackPlayerId !== null).every((p) => p.result === "NOT_PLAYED")).toBe(true);
  });

  test("TeamPairingsView (SWISS_TEAM): the fill button fills every board", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    for (const setup of generateTeams(4, 2, players)) {
      const team = await driver.createTeam(t.id, { name: setup.name, shortName: setup.shortName });
      await driver.assignMembers(t.id, team.id, setup.memberAssignments);
    }
    await driver.generateRound(t.id);
    const copyId = await testCopyWithRounds(driver, t.id);

    await openPage(page, `/tournaments/${copyId}/pairings`, () => page.getByTestId("fill-random-round"));
    await fillThroughDialog(page);
    const round = await driver.getRound(copyId, 1);
    const boards = (round.teamPairings ?? []).flatMap((m) => (m as unknown as { boardPairings: Array<{ result: string; blackPlayerId: string | null }> }).boardPairings);
    expect(boards.filter((b) => b.blackPlayerId !== null).every((b) => b.result !== "NOT_PLAYED")).toBe(true);
  });

  test("KnockoutView (KNOCKOUT): the fill button decides every match", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    const copyId = await testCopyWithRounds(driver, t.id);

    await openPage(page, `/tournaments/${copyId}/pairings`, () => page.getByTestId("fill-random-round"));
    await expect(page.getByTestId("test-copy-banner")).toBeVisible();
    await fillThroughDialog(page);
    const round = await driver.getRound(copyId, 1);
    const games = (round.pairings ?? []).filter((p) => p.blackPlayerId !== null);
    expect(games.every((p) => p.result !== "NOT_PLAYED" && p.result !== "DRAW")).toBe(true);
  });

  test("?duplicate=test opens the dialog on \"Test copy\"", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await openPage(page, `/tournaments/${t.id}?duplicate=test`, () => page.getByTestId("duplicate-dialog"));
    await expect(page.getByTestId("duplicate-mode-test")).toBeChecked();
  });
});
