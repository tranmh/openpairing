/**
 * Final review of docs/plans/arbiter-flexibility.md, finding 5: a round made
 * by hand stays extendable once a result is in. The individual pairing editor
 * (PairingsView) and the team pairing editor (TeamPairingsView) open on an
 * IN_PROGRESS round; the game / match with a result is shown locked, the rest
 * is edited and saved. Axe on what opens.
 *
 * The server rules (PAIRING_HAS_RESULT for a game with a result, decided
 * again under the round lock) are pinned by the route and real-DB tests
 * (`pairings/__tests__/in-progress-edit*.test.ts`, team-pairings route test).
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";

async function expectNoA11yViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

async function raw(driver: TournamentDriver, method: string, path: string, body?: unknown) {
  const res = await driver.rawRequest(method, path, body);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res.body as RoundData;
}

test.describe("Edit a round under way (pairings page)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("PairingsView (SWISS): the game with a result is locked, two late players are paired", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    // Round 1 by hand: one bye row per player; boards 1 and 2 paired, one result in.
    const r1 = await raw(driver, "POST", `/api/tournaments/${t.id}/rounds?manual=1`);
    const rows = r1.pairings ?? [];
    const rowOf = (i: number) => rows[i];
    const paired = await raw(driver, "PATCH", `/api/tournaments/${t.id}/rounds/1/pairings`, {
      updates: [
        { pairingId: rowOf(0).id, whitePlayerId: rowOf(0).whitePlayerId, blackPlayerId: rowOf(1).whitePlayerId, boardNumber: 1 },
        { pairingId: rowOf(2).id, whitePlayerId: rowOf(2).whitePlayerId, blackPlayerId: rowOf(3).whitePlayerId, boardNumber: 2 },
      ],
      deletions: [rowOf(1).id, rowOf(3).id],
      additions: [],
    });
    const game1 = (paired.pairings ?? []).find((p) => p.whitePlayerId === rowOf(0).whitePlayerId)!;
    await driver.submitResults(t.id, 1, [{ pairingId: game1.id, result: "WHITE_WIN" }]);
    const players = await driver.getPlayers(t.id);
    const nameOf = (id: string) => players.find((p) => p.id === id)!.name;
    const late = [rowOf(4).whitePlayerId, rowOf(5).whitePlayerId];

    const edit = page.getByRole("button", { name: "Edit Pairings" });
    await openPage(page, `/tournaments/${t.id}/pairings`, () => edit);
    await edit.click();

    await expect(page.getByTestId("pairing-editor-locked-hint")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pairing-editor-locked-0")).toBeVisible();
    // Axe on what this change adds (the hint, the lock marker). The editor's
    // table as a whole has a pre-existing nested-interactive finding (the
    // dnd-kit sortable rows are role=button around the row's buttons).
    await expectNoA11yViolations(page, '[data-testid="pairing-editor-locked-hint"]');
    await expectNoA11yViolations(page, '[data-testid="pairing-editor-locked-0"]');

    // Select the second late player, then drop them on the first one's bye cell.
    await page.locator("td", { hasText: nameOf(late[1]) }).first().click();
    const firstLateRow = page.locator("tr", { hasText: nameOf(late[0]) });
    await firstLateRow.getByText("Click to assign").click();
    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(page.getByRole("button", { name: "Edit Pairings" })).toBeVisible({ timeout: 30_000 });
    const after = await driver.getRound(t.id, 1);
    const games = (after.pairings ?? []).filter((p) => p.blackPlayerId !== null);
    expect(games.map((g) => [g.whitePlayerId, g.blackPlayerId].sort().join("|")).sort()).toEqual(
      [
        [rowOf(0).whitePlayerId, rowOf(1).whitePlayerId],
        [rowOf(2).whitePlayerId, rowOf(3).whitePlayerId],
        late,
      ]
        .map((pair) => [...pair].sort().join("|"))
        .sort(),
    );
    expect(games.find((g) => g.id === game1.id)?.result).toBe("WHITE_WIN");
    expect(after.status).toBe("IN_PROGRESS");
  });

  test("TeamPairingsView (SWISS_TEAM): the match with a result is locked, a match is added", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(12));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    for (const setup of generateTeams(6, 2, players)) {
      const team = await driver.createTeam(t.id, { name: setup.name, shortName: setup.shortName });
      await driver.assignMembers(t.id, team.id, setup.memberAssignments);
    }
    const teams = (await driver.getTeams(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    await raw(driver, "POST", `/api/tournaments/${t.id}/rounds?manual=1`);
    const placed = await raw(driver, "PATCH", `/api/tournaments/${t.id}/rounds/1/team-pairings`, {
      additions: [
        { homeTeamId: teams[0].id, awayTeamId: teams[1].id },
        { homeTeamId: teams[2].id, awayTeamId: teams[3].id },
      ],
    });
    const m1 = (placed.teamPairings ?? []).find((tp) => tp.homeTeam.id === teams[0].id)!;
    await driver.submitBoardResults(t.id, 1, [{ boardPairingId: m1.boardPairings![0].id, result: "WHITE_WIN" }]);

    const edit = page.getByTestId("edit-team-matches");
    await openPage(page, `/tournaments/${t.id}/pairings`, () => edit);
    await edit.click();

    const editor = page.getByTestId("match-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("match-editor-locked-hint")).toBeVisible();
    await expect(page.getByTestId("match-editor-locked-0")).toBeVisible();
    await expect(page.getByTestId("match-editor-home-0")).toBeDisabled();
    await expectNoA11yViolations(page, '[data-testid="match-editor"]');

    await page.getByTestId("match-editor-add").click();
    await page.getByTestId("match-editor-home-2").selectOption(teams[4].id);
    await page.getByTestId("match-editor-away-2").selectOption(teams[5].id);
    await page.getByTestId("match-editor-save").click();
    await expect(editor).toHaveCount(0, { timeout: 30_000 });

    const after = await driver.getRound(t.id, 1);
    const pairs = (after.teamPairings ?? []).map((tp) => [tp.homeTeam.id, tp.awayTeam?.id]);
    expect(pairs).toEqual(
      expect.arrayContaining([
        [teams[0].id, teams[1].id],
        [teams[2].id, teams[3].id],
        [teams[4].id, teams[5].id],
      ]),
    );
    const kept = (after.teamPairings ?? []).find((tp) => tp.id === m1.id)!;
    expect(kept.boardPairings![0].result).toBe("WHITE_WIN");
    expect(after.status).toBe("IN_PROGRESS");
  });
});
