/**
 * Smoke: the convert dialog of a WAM whose group rounds are played, to a
 * knockout stage (A9, the WAM knockout on stages, 2026-12-13).
 *
 * Two groups of four, three rounds played. The dialog asks the cut per
 * group: the hint names the two groups and the largest cut (2 × 4 = 8), a
 * cut that is not a multiple of the group count is explained and the
 * confirm button waits; cut 4 converts: the type stays WAM, a knockout stage
 * follows the WAM stage. Axe WCAG 2 A/AA on the open dialog.
 *
 * English is pinned (NEXT_LOCALE=en) so the copy is the hand-authored one.
 */
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { postRound } from "../../../helpers/blocks";
import { completeRound, openPage, pinEnglish } from "../refactor-parity/parity-helpers";

test.describe("Convert dialog: WAM → knockout stage (A9)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("the cut is asked per group, an uneven cut explained, cut 4 appends the knockout stage", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().wam().build());
    await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }));
    const schedule = await postRound(driver, t.id, { force: true });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    for (let n = 1; n <= 3; n++) await completeRound(driver, t.id, n);

    const trigger = () => page.getByTestId("convert-type-trigger");
    await openPage(page, `/tournaments/${t.id}`, trigger);
    await trigger().click();

    const dialog = page.getByTestId("convert-type-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Convert to" }).click();
    await page.getByRole("option", { name: /^Knockout/ }).first().click();

    const summary = dialog.getByTestId("convert-after-rounds");
    await expect(summary.getByTestId("convert-kept")).toHaveText("Rounds 1–3 with their results");
    const cut = summary.getByTestId("convert-cut-size");
    await expect(summary).toContainText(
      "The best of each group go through, the same number from each of the 2 groups: a multiple of 2, at most 8.",
    );

    await cut.fill("3");
    await expect(summary.getByTestId("convert-invalid")).toHaveText("Enter a multiple of 2, at most 8.");
    await expect(dialog.getByTestId("convert-confirm")).toBeDisabled();
    await cut.fill("4");
    await expect(summary.getByTestId("convert-invalid")).toHaveCount(0);

    await waitForAnimationsToSettle(page);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="convert-type-dialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(axe.violations).toEqual([]);

    await dialog.getByTestId("convert-confirm").click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const res = await driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`);
        return (res.body as { stages: { pairingSystem: string }[] }).stages.map((s) => s.pairingSystem);
      })
      .toEqual(["WAM", "KNOCKOUT"]);
    expect((await driver.getTournament(t.id)).type).toBe("WAM");
  });
});
