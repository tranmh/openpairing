/**
 * "Preview next round" in the three pairing views (docs/plans/arbiter-flexibility.md,
 * Phase 5), with axe on the dialog:
 *
 * 1. PairingsView (SWISS): the preview shows round 1's pairings and the
 *    system line; "Create this round" creates exactly them. Then the stale
 *    flow: a player is added after the round-2 preview; "Create this round"
 *    answers PREVIEW_STALE in the BlockedActionDialog, whose "Preview again"
 *    reopens the preview with the new field; creating it works.
 * 2. PairingsView (ROUND_ROBIN): the whole schedule, paged round by round.
 * 3. TeamPairingsView (SWISS_TEAM): preview → create; the stale flow.
 * 4. KnockoutView (KNOCKOUT): preview → create; the stale flow.
 *
 * The per-type server behaviour (all seven types, knockout ×3) is
 * e2e/tests/api/arbiter-flexibility/pairing-preview.spec.ts; this file is
 * the click flow.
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

/** Open the preview and wait for its content (or its blocks). */
async function openPreview(page: Page) {
  const open = page.getByTestId("preview-next-round");
  await expect(open).toBeEnabled({ timeout: 30_000 });
  await open.click();
  const dialog = page.getByTestId("round-preview-dialog");
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("round-preview-body")).toBeVisible({ timeout: 30_000 });
  return dialog;
}

/** After an API change the preview is stale: commit → PREVIEW_STALE → "Preview again" → commit. */
async function staleThenAgain(page: Page) {
  await page.getByTestId("round-preview-commit").click();
  const blocked = page.getByTestId("blocked-action-dialog");
  await expect(blocked).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("blocked-action-reason")).toContainText(/changed since the preview/i);
  await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');
  await page.getByTestId("blocked-workaround-previewAgain").click();
  await expect(page.getByTestId("round-preview-dialog")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("round-preview-body")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("round-preview-commit")).toBeEnabled();
  await commitAndWait(page);
}

/** "Create this round", and wait for the commit's answer (the dialog closes before it arrives). */
async function commitAndWait(page: Page) {
  const created = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      /\/api\/tournaments\/[^/]+\/rounds$/.test(new URL(r.url()).pathname) &&
      !r.url().includes("preview=1"),
    { timeout: 60_000 },
  );
  await page.getByTestId("round-preview-commit").click();
  expect((await created).status()).toBeLessThan(300);
  await expect(page.getByTestId("round-preview-dialog")).toBeHidden({ timeout: 30_000 });
}

test.describe("Pairing preview (pairings page)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("PairingsView (SWISS): preview round 1, create exactly it; a stale preview round 2 is previewed again", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    const dialog = await openPreview(page);
    await expect(dialog).toContainText("Preview of round 1");
    await expect(page.getByTestId("round-preview-paired-as")).toContainText(/Swiss/i);
    await expectNoA11yViolations(page, '[data-testid="round-preview-dialog"]');
    // The previewed boards, as the pairings table shows them.
    const previewed = (await dialog.locator("tbody tr").allInnerTexts()).map((r) => r.replace(/\s+/g, " ").trim());
    expect(previewed).toHaveLength(2);
    // Nothing was created yet.
    expect((await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/1`)).status).toBe(404);

    await commitAndWait(page);
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^Round 1(?!\d)/ })).toBeVisible({ timeout: 30_000 });
    const r1 = await driver.getRound(t.id, 1);
    const players = new Map((await driver.getPlayers(t.id)).map((p) => [p.id, p.name]));
    for (const [i, p] of (r1.pairings ?? []).entries()) {
      expect(previewed[i]).toContain(players.get(p.whitePlayerId)!);
      expect(previewed[i]).toContain(players.get(p.blackPlayerId!)!);
    }

    // Round 2: preview, then a player is added — the preview is stale.
    await completeRound(driver, t.id, 1);
    await page.reload();
    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    await openPreview(page);
    await driver.addPlayer(t.id, { name: "Late Entry", ratingNational: 1500, ratingInternational: 0 } as never);
    await staleThenAgain(page);
    const r2 = await driver.getRound(t.id, 2);
    expect(JSON.stringify(r2.pairings)).toContain((await driver.getPlayers(t.id)).find((p) => p.name === "Late Entry")!.id);
  });

  test("PairingsView (ROUND_ROBIN): the whole schedule, paged by round", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin("standard").withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    const dialog = await openPreview(page);
    await expect(dialog).toContainText("Preview of rounds 1–3");
    await expect(dialog).toContainText("Round 1 (1 of 3)");
    await page.getByTestId("round-preview-next").click();
    await expect(dialog).toContainText("Round 2 (2 of 3)");
    await expectNoA11yViolations(page, '[data-testid="round-preview-dialog"]');
    await expect(page.getByTestId("round-preview-commit")).toHaveText("Create these 3 rounds");
    await commitAndWait(page);
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^Round 3(?!\d)/ })).toBeVisible({ timeout: 30_000 });
  });

  test("TeamPairingsView (SWISS_TEAM): preview → create; a stale preview is previewed again", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    const teams = await addTeams(driver, t.id, 4, 2);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    const dialog = await openPreview(page);
    await expect(page.getByTestId("round-preview-matches")).toBeVisible();
    await expect(dialog).toContainText(teams[0].name);
    await expectNoA11yViolations(page, '[data-testid="round-preview-dialog"]');

    // A setting changes after the preview.
    await driver.updateTournament(t.id, { location: "Changed after the preview" });
    await staleThenAgain(page);
    const r1 = await driver.getRound(t.id, 1);
    expect(r1.teamPairings).toHaveLength(2);
  });

  test("KnockoutView (KNOCKOUT): preview → create; a stale preview is previewed again", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByTestId("preview-next-round"));
    const dialog = await openPreview(page);
    await expect(dialog).toContainText("Preview of round 1");
    await expectNoA11yViolations(page, '[data-testid="round-preview-dialog"]');

    await driver.updateTournament(t.id, { location: "Changed after the preview" });
    await staleThenAgain(page);
    const r1 = await driver.getRound(t.id, 1);
    expect((r1.pairings ?? []).filter((p) => p.blackPlayerId !== null)).toHaveLength(2);
  });
});
