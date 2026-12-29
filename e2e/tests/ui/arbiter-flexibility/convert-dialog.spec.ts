/**
 * The convert dialog after rounds were played (docs/plans/arbiter-flexibility.md,
 * Phase 3), on the tournament overview.
 *
 * 1. Saturday's case: a round robin with two rounds played → Swiss. Before
 *    confirming the dialog states which rounds are kept (1–2 with their
 *    results), which are deleted (3–7, no results), asks the total rounds,
 *    says a backup is taken and that the next round is paired as Swiss. Axe
 *    WCAG 2 A/AA on the open dialog. Confirming converts; the pairings page
 *    then says "This round will be paired as: Swiss" and lists the system of
 *    each round.
 * 2. A knockout with a round played: the dialog explains why the type cannot
 *    change now and offers the ways out as links; the confirm button is
 *    disabled.
 * 3. The "Saturday state" (final review, finding 1): type Swiss, its stage
 *    still a round robin, two rounds played. STAGE_TYPE_MISMATCH's
 *    workaround link (`?convert=repair`) opens the dialog on the repair: it
 *    names both systems, targets Swiss, keeps rounds 1–2, deletes 3–7;
 *    confirming re-syncs the stage.
 *
 * English is pinned (NEXT_LOCALE=en) so the copy is the hand-authored one.
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { completeRound, openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";
import { setTournamentTypeDirect } from "../../../helpers/db-admin";

async function expectNoA11yViolations(page: Page, selector: string) {
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

test.describe("Convert dialog after rounds were played (overview)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("round robin, two rounds played → Swiss: kept, deleted, total, backup, then paired as Swiss", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await completeRound(driver, t.id, 2);

    const trigger = () => page.getByTestId("convert-type-trigger");
    await openPage(page, `/tournaments/${t.id}`, trigger);
    await trigger().click();

    const dialog = page.getByTestId("convert-type-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox", { name: "Convert to" })).toHaveText(/Swiss/);
    const summary = dialog.getByTestId("convert-after-rounds");
    await expect(summary.getByTestId("convert-kept")).toHaveText("Rounds 1–2 with their results");
    await expect(summary.getByTestId("convert-deleted")).toHaveText("Rounds 3–7 (paired, no results yet)");
    const total = summary.getByLabel("Rounds in total");
    await expect(total).toHaveValue("7");
    await total.fill("5");
    await expect(summary.getByTestId("convert-consequence")).toContainText("5 rounds in total");
    await expect(summary.getByTestId("convert-consequence")).toContainText("A backup is taken first");
    await expect(summary.getByTestId("convert-next-system")).toHaveText("The next round will be paired as: Swiss System");

    // Too small a total: explained, the confirm button waits.
    await total.fill("2");
    await expect(summary.getByTestId("convert-invalid")).toHaveText("Enter a number from 3 to 99.");
    await expect(dialog.getByTestId("convert-confirm")).toBeDisabled();
    await total.fill("5");

    await expectNoA11yViolations(page, '[data-testid="convert-type-dialog"]');

    await dialog.getByTestId("convert-confirm").click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await driver.getTournament(t.id)).type).toBe("SWISS");
    const converted = await driver.getTournament(t.id);
    expect(converted.rounds).toBe(5);

    // The pairings page: paired as Swiss right away, each round's system named.
    await page.goto(`/tournaments/${t.id}/pairings`);
    await expect(page.getByText("This round will be paired as: Swiss System")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("round-pairing-system")).toHaveCount(0); // only round robin rounds so far
    await driver.generateRound(t.id);
    await page.reload();
    const labels = page.getByTestId("round-pairing-system");
    await expect(labels).toHaveText(["Round Robin", "Round Robin", "Swiss System"]);
  });

  test("knockout with a round played: explained, ways out as links, no confirm", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);

    const trigger = () => page.getByTestId("convert-type-trigger");
    await openPage(page, `/tournaments/${t.id}`, trigger);
    await trigger().click();
    const dialog = page.getByTestId("convert-type-dialog");
    const blocked = dialog.getByTestId("convert-blocked");
    await expect(blocked).toBeVisible();
    await expect(blocked.getByTestId("convert-blocked-reason")).toContainText("knockout bracket has no score table");
    await expect(blocked.getByTestId("convert-workaround-copyTournament")).toHaveAttribute("href", `/tournaments/${t.id}`);
    await expect(blocked.getByTestId("convert-workaround-openPairings")).toHaveAttribute(
      "href",
      `/tournaments/${t.id}/pairings`,
    );
    await expect(dialog.getByTestId("convert-confirm")).toBeDisabled();
    await expectNoA11yViolations(page, '[data-testid="convert-type-dialog"]');
  });

  test("type Swiss, stage still a round robin: ?convert=repair opens the repair, confirming re-syncs the stage", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await completeRound(driver, t.id, 2);
    await setTournamentTypeDirect(t.id, "SWISS");

    const dialog = page.getByTestId("convert-type-dialog");
    await openPage(page, `/tournaments/${t.id}?convert=repair`, () => dialog);
    await expect(dialog).toBeVisible();
    const note = dialog.getByTestId("convert-type-mismatch");
    await expect(note).toContainText("set up as Swiss System");
    await expect(note).toContainText("paired as Round Robin");
    await expect(dialog.getByRole("combobox", { name: "Convert to" })).toHaveText(/Swiss/);
    const summary = dialog.getByTestId("convert-after-rounds");
    await expect(summary.getByTestId("convert-kept")).toHaveText("Rounds 1–2 with their results");
    await expect(summary.getByTestId("convert-deleted")).toHaveText("Rounds 3–7 (paired, no results yet)");
    await expect(summary.getByTestId("convert-next-system")).toHaveText("The next round will be paired as: Swiss System");
    await expectNoA11yViolations(page, '[data-testid="convert-type-dialog"]');

    await dialog.getByTestId("convert-confirm").click();
    await expect(dialog).toBeHidden();
    await page.goto(`/tournaments/${t.id}/pairings`);
    await expect(page.getByText("This round will be paired as: Swiss System")).toBeVisible({ timeout: 30_000 });
  });
});
