/**
 * Why-blocked panel + BlockedActionDialog on /tournaments/[id]/pairings
 * (docs/plans/arbiter-flexibility.md, "Shared mechanism" + "Phase 1").
 *
 * 1. A Swiss tournament with every planned round played: the readiness panel
 *    explains both blocks (tournament completed, rounds limit reached) and
 *    names the system the next round is paired as. "Next Round" opens the
 *    dialog; accepting (once per class-i block) generates round 3.
 * 2. A round with a missing result: the panel offers "complete by force";
 *    the dialog asks for FORCE_COMPLETE_ROUND; accepting completes the round
 *    and the incomplete-round block disappears from the panel.
 *
 * Expected texts are read from the API (readiness GET, a refused PATCH) in
 * the same locale as the page (NEXT_LOCALE=en is pinned on the browser
 * context, and the UI driver's `page.request` shares that cookie jar), so the
 * specs do not hard-code the block copy.
 *
 * 3. (F-A9) A knockout result flip after the next round exists: the dialog
 *    shows KO_RESULT_LATER_ROUND; its "Delete round N" button deletes the
 *    (completed) later round, then the result can be changed.
 *
 * Swiss for 1-2: the panel and dialog are one component shared by PairingsView,
 * TeamPairingsView and KnockoutView; the per-type block semantics are covered
 * by e2e/tests/api/arbiter-flexibility/explained-blocks.spec.ts.
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  completeRound,
  getRoundPairings,
  openPage,
  pinEnglish,
  sortedPlayers,
} from "../refactor-parity/parity-helpers";
import { readiness, type BlockPayload } from "../../../helpers/blocks";

async function expectNoA11yViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  if (axe.violations.length > 0) {
    console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  }
  expect(axe.violations).toEqual([]);
}

const roundChip = (page: Page, n: number) =>
  page.getByRole("button", { name: new RegExp(`^Round ${n}(?!\\d)`) });

test.describe("Blocked action dialog + readiness panel (pairings page)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("completed Swiss: panel explains, dialog accepts, round 3 is generated", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(2).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    for (let r = 1; r <= 2; r++) {
      await driver.generateRound(t.id);
      await completeRound(driver, t.id, r);
    }
    expect((await driver.getTournament(t.id)).status).toBe("COMPLETED");

    const ready = await readiness(driver, t.id);
    expect(ready.blocks.map((b) => b.block.code)).toEqual([
      "TOURNAMENT_COMPLETED",
      "ROUNDS_LIMIT_REACHED",
    ]);
    const expectedReasons = ready.blocks.map((b) => b.block.reason);
    expect(ready.pairingSystemLabel).toBeTruthy();

    await openPage(page, `/tournaments/${t.id}/pairings`, () => roundChip(page, 2));

    // ── Panel: every block reason, and what the next round is paired as ──
    const panel = page.getByTestId("readiness-panel");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    for (const reason of expectedReasons) await expect(panel).toContainText(reason);
    await expect(page.getByTestId("readiness-paired-as")).toContainText(ready.pairingSystemLabel!);

    // ── Generate: the dialog explains the first block and offers to accept ──
    await page.getByRole("button", { name: /Next Round$/ }).click();
    const dialog = page.getByTestId("blocked-action-dialog");
    const reason = page.getByTestId("blocked-action-reason");
    const accept = page.getByTestId("blocked-action-accept");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(reason).toHaveText(expectedReasons[0]);
    await expect(page.getByTestId("blocked-action-consequence")).toBeVisible();
    await expect(accept).toBeVisible();
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');

    // ── Accept, once per class-i block (the hook resends with the acks
    // accumulated, so the second block may or may not need its own click) ──
    const seen: string[] = [];
    for (let i = 0; i < expectedReasons.length; i++) {
      const shown = (await reason.innerText()).trim();
      seen.push(shown);
      await accept.click();
      await expect(reason.filter({ hasText: shown })).toHaveCount(0, { timeout: 30_000 });
      await expect(reason.or(roundChip(page, 3)).first()).toBeVisible({ timeout: 30_000 });
      if (await roundChip(page, 3).isVisible()) break;
    }
    expect(seen[0]).toBe(expectedReasons[0]);
    for (const s of seen) expect(expectedReasons).toContain(s);

    await expect(roundChip(page, 3)).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveCount(0);

    const after = await driver.getTournament(t.id);
    expect(after.status).toBe("IN_PROGRESS");
    expect(after.rounds).toBe(3);
  });

  test("missing result: the panel's force-complete workaround completes the round", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);
    const games = (await getRoundPairings(driver, t.id, 1)).filter((p) => p.blackPlayerId !== null);
    expect(games.length).toBe(3);
    await driver.submitResults(t.id, 1, [{ pairingId: games[0].id, result: "WHITE_WIN" }]);

    const ready = await readiness(driver, t.id);
    const incomplete = ready.blocks.find((b) => b.block.code === "PREVIOUS_ROUND_INCOMPLETE");
    expect(incomplete, JSON.stringify(ready.blocks)).toBeDefined();
    const incompleteReason = incomplete!.block.reason;

    // The dialog's text: a refused (unacknowledged) forceComplete writes
    // nothing and answers the exact block the page will show.
    const probe = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      action: "forceComplete",
    });
    expect(probe.status, JSON.stringify(probe.body)).toBe(409);
    const forceBlock = (probe.body as { block: BlockPayload }).block;
    expect(forceBlock.code).toBe("FORCE_COMPLETE_ROUND");
    expect((await driver.getRound(t.id, 1)).status).not.toBe("COMPLETED");

    await openPage(page, `/tournaments/${t.id}/pairings`, () => roundChip(page, 1));

    const panel = page.getByTestId("readiness-panel");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText(incompleteReason);

    const workaround = page.getByTestId("workaround-forceCompleteRound");
    await expect(workaround).toBeVisible();
    await workaround.click();

    const dialog = page.getByTestId("blocked-action-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toHaveText(forceBlock.reason);
    await expect(page.getByTestId("blocked-action-consequence")).toHaveText(forceBlock.consequence!);
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');

    await page.getByTestId("blocked-action-accept").click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    await expect
      .poll(async () => (await driver.getRound(t.id, 1)).status, { timeout: 30_000 })
      .toBe("COMPLETED");
    const forced = (await getRoundPairings(driver, t.id, 1)).filter((p) => p.blackPlayerId !== null);
    expect(forced.map((p) => p.result).sort()).toEqual(
      ["DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "WHITE_WIN"].sort(),
    );

    // The panel drops the incomplete-round block (it may vanish entirely,
    // since nothing blocks round 2 any more).
    await expect(panel.filter({ hasText: incompleteReason })).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("workaround-forceCompleteRound")).toHaveCount(0);
  });

  // F-A9: a knockout result flip after the next round exists answers
  // KO_RESULT_LATER_ROUND; the result entry shows it in the dialog, whose
  // "Delete round N" button deletes the latest round (reopening it first when
  // completed) so the result can then be changed.
  test("F-A9: knockout — the KO_RESULT_LATER_ROUND dialog deletes the completed later round, then the result changes", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .knockout({ bracketFormat: "SINGLE_ELIMINATION", seedingMethod: "BY_RATING", gamesPerMatch: 1 })
        .withRounds(3)
        .build(),
    );
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 2);
    expect((await driver.getRound(t.id, 2)).status).toBe("COMPLETED");
    const reopened = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, { action: "reopen" });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);

    // The dialog's text: the refused flip writes nothing.
    const first = (await getRoundPairings(driver, t.id, 1))[0];
    const probe = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      results: [{ pairingId: first.id, result: "BLACK_WIN" }],
    });
    expect(probe.status, JSON.stringify(probe.body)).toBe(409);
    const block = (probe.body as { block: BlockPayload }).block;
    expect(block.code).toBe("KO_RESULT_LATER_ROUND");
    const deleteLabel = block.workarounds.find((w) => w.id === "deleteRound")!.label;

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("tab", { name: "Round List", exact: true }),
    );
    await page.getByRole("tab", { name: "Round List", exact: true }).click();
    await page.getByRole("button", { name: "Quarter-Final", exact: true }).click();
    const board = page.locator("table tbody tr").first().getByRole("combobox");
    await expect(board).toHaveText(/^1 - 0/);

    await board.click();
    await page.getByRole("option", { name: "0 - 1", exact: true }).click();
    const dialog = page.getByTestId("blocked-action-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toHaveText(block.reason);
    await expect(page.getByTestId("blocked-action-accept")).toHaveCount(0);
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');
    const way = page.getByTestId("blocked-workaround-deleteRound");
    await expect(way).toHaveText(deleteLabel);
    page.once("dialog", (d) => void d.accept());
    await way.click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect
      .poll(async () => (await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`)).status, { timeout: 30_000 })
      .toBe(404);
    await expect(page.getByRole("button", { name: "Semi-Final", exact: true })).toHaveCount(0, { timeout: 30_000 });
    // The refused change was not kept.
    expect((await getRoundPairings(driver, t.id, 1))[0].result).toBe("WHITE_WIN");

    // Now the change goes through.
    await page.getByRole("button", { name: "Quarter-Final", exact: true }).click();
    await board.click();
    await page.getByRole("option", { name: "0 - 1", exact: true }).click();
    await expect
      .poll(async () => (await getRoundPairings(driver, t.id, 1))[0].result, { timeout: 30_000 })
      .toBe("BLACK_WIN");
    await expect(page.getByTestId("blocked-action-dialog")).toHaveCount(0);
  });

  // F-B7: a tied-match pick refused with KO_RESULT_LATER_ROUND (another
  // winner for a match a later round was paired from — here the next round
  // was generated from another tab while the resolver was open) was only
  // toasted. The resolver closes and the dialog explains, with its "Delete
  // round N" way out.
  test("F-B7: knockout — a tied-match pick refused with KO_RESULT_LATER_ROUND opens the dialog with Delete round 2", async ({
    driver,
    page,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "SINGLE_ELIMINATION", seedingMethod: "BY_RATING", gamesPerMatch: 1 })
      .withRounds(2)
      .build();
    const t = await driver.createTournament({ ...config, koTiebreakPolicy: "MANUAL" } as typeof config);
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    const r1 = (await getRoundPairings(driver, t.id, 1)).filter((p) => p.blackPlayerId);
    expect(r1).toHaveLength(2);
    const draw = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      results: [
        { pairingId: r1[0].id, result: "DRAW" },
        { pairingId: r1[1].id, result: "WHITE_WIN" },
      ],
    });
    expect(draw.status, JSON.stringify(draw.body)).toBe(200);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /Generate Next Round/ }));
    await page.getByRole("button", { name: /Generate Next Round/ }).click();
    const resolver = page.getByRole("dialog").filter({ hasText: "Resolve tied knockout matches" });
    await expect(resolver).toBeVisible({ timeout: 30_000 });

    // Another tab resolves the tie for White and pairs the final.
    const tied = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
    const slot = (tied.body as { tiedMatches: { slotNumber: number; whitePlayerId: string }[] }).tiedMatches[0];
    expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds/1/resolve-tied-match`, { slotNumber: slot.slotNumber, winnerId: slot.whitePlayerId })).status).toBe(200);
    expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(201);

    // Here the arbiter picks Black: refused, explained, the resolver closed.
    await resolver.getByRole("button", { name: new RegExp(`^${r1[0].blackPlayer!.name} advances$`) }).click();
    await resolver.getByRole("button", { name: "Submit and generate next round" }).click();
    const dialog = page.getByTestId("blocked-action-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(resolver).toHaveCount(0);
    await expect(page.getByTestId("blocked-workaround-deleteRound")).toBeVisible();
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');
    page.once("dialog", (d) => void d.accept());
    await page.getByTestId("blocked-workaround-deleteRound").click();
    await expect
      .poll(async () => (await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/2`)).status, { timeout: 30_000 })
      .toBe(404);
  });
});
