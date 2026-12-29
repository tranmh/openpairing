/**
 * Late entry and moving players after the start
 * (docs/plans/arbiter-flexibility.md, Phase 4), on the players / teams pages.
 *
 * 1. Swiss, round 1 completed: the add-player sheet shows "Missed rounds"
 *    with a labelled Select for round 1 (zero points preset); three players
 *    are added with each choice (0 / ½ / 1) — "Save & Add Another" twice,
 *    "Save & Close" once — each POST carries `missedRounds`, and round 1
 *    holds a bye row with that result for each. Axe WCAG 2 A/AA on the open
 *    sheet with the section.
 * 2. The edit sheet of a late entrant: the missed-rounds editor changes
 *    round 1 from zero points to a full bye; the PUT carries only that round.
 * 3. Swiss, round 2 paired: the sheet explains BEFORE submit that the player
 *    is not in round 2 (notice with a link); after "Save & Close" the notice
 *    dialog repeats it; OK closes it and the sheet.
 * 4. Round robin with its schedule paired: the not-paired notice and its
 *    ways out (links) before submit.
 * 5. Swiss team, round 1 paired: the add-team sheet explains the open round.
 * 6. Move after the source started: the block dialog (MOVE_SOURCE_STARTED)
 *    says what accepting does; axe on it; accept → toast; the player is
 *    withdrawn in A and copied to B.
 * 7. Move into a started target: the target is labelled "started", the
 *    dialog shows the target's missed rounds; ½ point is chosen; the block
 *    (MOVE_DEST_STARTED) is accepted; the request carries the missed rounds
 *    and the acknowledgement; B's round 1 holds the half-point bye.
 * 8. Move with a game still open in the source: MOVE_OPEN_GAME offers no
 *    accept, only the link to the pairings.
 * 9. Moving back when both started: the dialog sends A's completed round as
 *    a missed round (as it always does), the block says the player returns
 *    to the withdrawn entry with its games; accepting moves (was a 400).
 * 10. Reinstating a player a move made active in another tournament:
 *    PLAYER_ACTIVE_ELSEWHERE names it, links "move back from there", axe;
 *    accepting resends with the acknowledgement.
 *
 * English is pinned (NEXT_LOCALE=en) so the copy is the hand-authored one.
 * The server rules are e2e/tests/api (late entry, move); this is the click flow.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { uniqueId } from "../../../helpers/unique-id";
import { createEvent } from "../../../helpers/events";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { captureRequest, completeRound, openPage, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";

async function expectNoA11yViolations(page: Page, selector: string) {
  // The sheets and dialogs fade in: a scan mid-transition reports a blended
  // colour (muted text measured 4.0–4.3:1 on the opening sheet, 4.65:1 settled).
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

const RESULT_LABELS = {
  ZERO_POINT_BYE: "0 points (absent)",
  HALF_POINT_BYE: "½ point (bye)",
  BYE: "1 point (bye)",
} as const;

function rows(page: Page) {
  return page.locator("tbody tr");
}

async function openPlayers(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/players`, () => rows(page).first());
}

/** The add / edit sheet (a Base UI dialog on the right). */
function sheet(page: Page) {
  return page.getByRole("dialog").filter({ has: page.getByLabel("Name *") });
}

async function chooseResult(page: Page, testId: string, label: string) {
  await page.getByTestId(testId).click();
  await page.getByRole("option", { name: label, exact: true }).click();
  // The trigger's text also holds the chevron icon's glyph: contain, not equal.
  await expect(page.getByTestId(testId)).toContainText(label);
}

async function swissInEvent(driver: TournamentDriver, eventId: string, name: string) {
  const config = new TournamentBuilder().swiss().withRounds(5).build();
  config.eventId = eventId;
  config.name = `${name} ${uniqueId()}`;
  return driver.createTournament(config);
}

test.describe("Late entry: the add-player and add-team sheets", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("Swiss after round 1: each missed-round choice is sent and stored as a bye row", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);

    await openPlayers(page, t.id);
    await page.getByRole("button", { name: "+ Add Player" }).click();
    const section = page.getByTestId("late-entry-section");
    await expect(section).toBeVisible({ timeout: 30_000 });
    await expect(section.getByText("Missed rounds")).toBeVisible();
    // One labelled Select per completed round, zero points preset.
    await expect(page.getByRole("combobox", { name: "Round 1" })).toContainText(RESULT_LABELS.ZERO_POINT_BYE);
    await expect(page.getByTestId("missed-round-2")).toHaveCount(0);
    await expectNoA11yViolations(page, '[data-testid="late-entry-section"]');

    const added: Record<string, keyof typeof RESULT_LABELS> = {
      "Late Zero": "ZERO_POINT_BYE",
      "Late Half": "HALF_POINT_BYE",
      "Late Full": "BYE",
    };
    const names = Object.keys(added);
    for (const [i, name] of names.entries()) {
      const result = added[name];
      await sheet(page).getByLabel("Name *").fill(name);
      if (result !== "ZERO_POINT_BYE") await chooseResult(page, "missed-round-1", RESULT_LABELS[result]);
      const last = i === names.length - 1;
      const post = await captureRequest(page, "POST", /\/api\/tournaments\/[^/]+\/players$/, () =>
        page.getByRole("button", { name: last ? "Save & Close" : "Save & Add Another" }).click(),
      );
      expect(post.body).toMatchObject({ name, missedRounds: [{ roundNumber: 1, result }] });
      if (!last) {
        // "Save & Add Another": the sheet stays, the choice is back at zero points.
        await expect(sheet(page).getByLabel("Name *")).toHaveValue("");
        await expect(page.getByTestId("missed-round-1")).toContainText(RESULT_LABELS.ZERO_POINT_BYE);
      }
    }
    await expect(sheet(page)).toBeHidden();

    const players = await driver.getPlayers(t.id);
    const pairings = await driver.getPairings(t.id, 1);
    for (const name of names) {
      const player = players.find((p) => p.name === name)!;
      const bye = pairings.find((p) => p.whitePlayerId === player.id && p.blackPlayerId === null);
      expect(bye?.result, name).toBe(added[name]);
    }
  });

  test("the edit sheet changes a late entrant's missed round; only the changed round is sent", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    const res = await driver.rawRequest("POST", `/api/tournaments/${t.id}/players`, {
      name: "Late Edited",
      ratingNational: 1500,
      ratingInternational: 0,
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
    });
    expect(res.status).toBe(201);
    const playerId = (res.body as { id: string }).id;

    await openPlayers(page, t.id);
    await rows(page).filter({ hasText: "Late Edited" }).getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page.getByTestId("missed-rounds-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("missed-rounds-save")).toBeDisabled();
    await chooseResult(page, "missed-round-edit-1", RESULT_LABELS.BYE);
    await expectNoA11yViolations(page, '[data-testid="missed-rounds-editor"]');

    const put = await captureRequest(page, "PUT", /\/missed-rounds$/, () => page.getByTestId("missed-rounds-save").click());
    expect(put.path).toBe(`/api/tournaments/${t.id}/players/${playerId}/missed-rounds`);
    expect(put.body).toEqual({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    await expect(page.getByText("Missed rounds saved.")).toBeVisible();

    const bye = (await driver.getPairings(t.id, 1)).find((p) => p.whitePlayerId === playerId && p.blackPlayerId === null);
    expect(bye?.result).toBe("BYE");
  });

  test("Swiss with round 2 paired: explained before submit, the notice dialog after it", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);

    await openPlayers(page, t.id);
    await page.getByRole("button", { name: "+ Add Player" }).click();
    const before = page.getByTestId("late-entry-notice-LATE_ENTRY_OPEN_ROUND");
    await expect(before).toBeVisible({ timeout: 30_000 });
    await expect(before).toContainText("round 2 is already paired");
    await expect(before.getByTestId("blocked-workaround-openPairings")).toHaveAttribute("href", `/tournaments/${t.id}/pairings`);
    await expect(page.getByTestId("late-entry-section")).toBeVisible(); // round 1 still takes a missed-round choice
    await expectNoA11yViolations(page, '[data-testid="late-entry-notice-LATE_ENTRY_OPEN_ROUND"]');

    await sheet(page).getByLabel("Name *").fill("Late Notice");
    await page.getByRole("button", { name: "Save & Close" }).click();
    const dialog = page.getByTestId("late-entry-notice-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toContainText("Saved — please note");
    await expect(page.getByTestId("late-entry-notice-dialog-reason")).toContainText("round 2 is already paired");
    await expectNoA11yViolations(page, '[data-testid="late-entry-notice-dialog"]');
    await page.getByTestId("late-entry-notice-ok").click();
    await expect(dialog).toBeHidden();
    await expect(sheet(page)).toBeHidden();
    await expect(rows(page).filter({ hasText: "Late Notice" })).toBeVisible();
  });

  test("round robin with its schedule paired: not paired automatically, the ways out before submit", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin().build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    await driver.generateRound(t.id);

    await openPlayers(page, t.id);
    await page.getByRole("button", { name: "+ Add Player" }).click();
    const notice = page.getByTestId("late-entry-notice-LATE_ENTRY_NOT_PAIRED");
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice).toContainText("will not be paired automatically");
    await expect(notice.getByTestId("blocked-workaround-createRoundByHand")).toHaveAttribute(
      "href",
      `/tournaments/${t.id}/pairings`,
    );
    await expect(notice.getByTestId("blocked-workaround-convertToSwiss")).toHaveAttribute("href", `/tournaments/${t.id}`);
    await expect(page.getByTestId("late-entry-section")).toHaveCount(0);
    await expectNoA11yViolations(page, '[data-testid="late-entry-notice-LATE_ENTRY_NOT_PAIRED"]');
  });

  test("Swiss team with round 1 paired: the add-team sheet explains the open round", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    for (const setup of generateTeams(4, 2, players)) {
      const team = await driver.createTeam(t.id, { name: setup.name, shortName: setup.shortName });
      await driver.assignMembers(t.id, team.id, setup.memberAssignments);
    }
    await driver.generateRound(t.id);

    await openPage(page, `/tournaments/${t.id}/teams`, () => page.getByRole("button", { name: "+ Add Team" }));
    await page.getByRole("button", { name: "+ Add Team" }).click();
    const notice = page.getByTestId("late-entry-notice-LATE_ENTRY_OPEN_ROUND");
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expectNoA11yViolations(page, '[data-testid="late-entry-notice-LATE_ENTRY_OPEN_ROUND"]');
  });

  // F-B10: a tournament marked finished by hand before any round: the add
  // sheet once loaded nothing (no round → no late-entry request) and the CSV
  // import said nothing either; the add was refused only after the submit.
  test("F-B10: a finished tournament without rounds — the add sheet and the CSV import explain ENTRY_TOURNAMENT_COMPLETED first", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    const done = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, { action: "setStatus", status: "COMPLETED" });
    expect(done.status).toBe(200);

    await openPlayers(page, t.id);
    await page.getByRole("button", { name: "+ Add Player" }).click();
    const notice = page.getByTestId("late-entry-notice-ENTRY_TOURNAMENT_COMPLETED");
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice.getByTestId("blocked-workaround-reopenTournamentToAdd")).toHaveAttribute("href", `/tournaments/${t.id}`);
    await expectNoA11yViolations(page, '[data-testid="late-entry-notice-ENTRY_TOURNAMENT_COMPLETED"]');
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();

    await page.getByRole("button", { name: "Import Players", exact: true }).click();
    const importDialog = page.getByRole("dialog").filter({ hasText: "Import Players from CSV" });
    await expect(importDialog.getByTestId("late-entry-notice-ENTRY_TOURNAMENT_COMPLETED")).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("Moving players after the start", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  async function openMoveDialog(page: Page, tournamentId: string, playerName: string) {
    await openPlayers(page, tournamentId);
    await page.getByRole("checkbox", { name: `Select ${playerName}` }).click();
    await page.getByRole("button", { name: "Move 1", exact: true }).click();
    const dialog = page.getByTestId("player-move-dialog");
    await expect(dialog).toBeVisible();
    return dialog;
  }

  test("source started: the block dialog explains withdraw-and-copy; accept moves", async ({ driver, page }) => {
    const eventId = (await createEvent(driver, { name: `Late Entry Event ${uniqueId()}` })).id;
    const a = await swissInEvent(driver, eventId, "A-Open");
    const b = await swissInEvent(driver, eventId, "B-Open");
    await driver.addPlayersBulk(a.id, sortedPlayers(6));
    await driver.generateRound(a.id);
    await completeRound(driver, a.id, 1);
    const mover = (await driver.getPlayers(a.id)).find((p) => p.startingRank === 6)!;

    const dialog = await openMoveDialog(page, a.id, mover.name);
    await dialog.getByTestId("move-destination-trigger").click();
    await page.getByRole("option", { name: new RegExp(b.name) }).click();
    // B has not started: nothing to choose for it.
    await expect(page.getByTestId("move-dest-started")).toHaveCount(0);

    const first = await captureRequest(page, "POST", /\/players\/move$/, () => dialog.getByTestId("move-confirm").click());
    expect(first.body).toEqual({ destinationTournamentId: b.id, playerIds: [mover.id] });
    const blocked = page.getByTestId("blocked-action-dialog");
    await expect(blocked).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toContainText("has already started");
    await expect(page.getByTestId("blocked-action-consequence")).toContainText("withdrawn");
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');

    const second = await captureRequest(page, "POST", /\/players\/move$/, () =>
      page.getByTestId("blocked-action-accept").click(),
    );
    expect(second.body).toEqual({
      destinationTournamentId: b.id,
      playerIds: [mover.id],
      acknowledge: ["MOVE_SOURCE_STARTED"],
    });
    await expect(page.getByText(`Moved 1 players to ${b.name}.`)).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toBeHidden();

    const inA = (await driver.getPlayers(a.id)).find((p) => p.id === mover.id);
    expect(inA?.active).toBe(false);
    expect((await driver.getPlayers(b.id)).map((p) => p.name)).toContain(mover.name);
  });

  test("target started: labelled, its missed rounds chosen in the dialog, the acknowledgement sent", async ({
    driver,
    page,
  }) => {
    const eventId = (await createEvent(driver, { name: `Late Entry Event ${uniqueId()}` })).id;
    const a = await swissInEvent(driver, eventId, "A-Open");
    const b = await swissInEvent(driver, eventId, "B-Open");
    await driver.addPlayersBulk(a.id, sortedPlayers(2, "Mover"));
    await driver.addPlayersBulk(b.id, sortedPlayers(6, "Bee"));
    await driver.generateRound(b.id);
    await completeRound(driver, b.id, 1);
    const mover = (await driver.getPlayers(a.id))[0];

    const dialog = await openMoveDialog(page, a.id, mover.name);
    await dialog.getByTestId("move-destination-trigger").click();
    await page.getByRole("option", { name: `${b.name} (SWISS) · started` }).click();
    await expect(page.getByTestId("move-dest-started")).toContainText(`${b.name} has already started`);
    await expect(dialog.getByTestId("late-entry-section")).toBeVisible({ timeout: 30_000 });
    await chooseResult(page, "missed-round-1", RESULT_LABELS.HALF_POINT_BYE);
    await expectNoA11yViolations(page, '[data-testid="player-move-dialog"]');

    await dialog.getByTestId("move-confirm").click();
    await expect(page.getByTestId("blocked-action-dialog")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-consequence")).toContainText("late entrant");
    const accepted = await captureRequest(page, "POST", /\/players\/move$/, () =>
      page.getByTestId("blocked-action-accept").click(),
    );
    expect(accepted.body).toEqual({
      destinationTournamentId: b.id,
      playerIds: [mover.id],
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      acknowledge: ["MOVE_DEST_STARTED"],
    });
    await expect(page.getByText(`Moved 1 players to ${b.name}.`)).toBeVisible({ timeout: 30_000 });

    const bye = (await driver.getPairings(b.id, 1)).find((p) => p.whitePlayerId === mover.id && p.blackPlayerId === null);
    expect(bye?.result).toBe("HALF_POINT_BYE");
  });

  test("a game still open in the source: no accept, the way out is the pairings link", async ({ driver, page }) => {
    const eventId = (await createEvent(driver, { name: `Late Entry Event ${uniqueId()}` })).id;
    const a = await swissInEvent(driver, eventId, "A-Open");
    const b = await swissInEvent(driver, eventId, "B-Open");
    await driver.addPlayersBulk(a.id, sortedPlayers(6));
    const r1 = await driver.generateRound(a.id);
    const game = (r1.pairings ?? []).find((p) => p.blackPlayerId !== null)!;
    const mover = (await driver.getPlayers(a.id)).find((p) => p.id === game.whitePlayerId)!;

    const dialog = await openMoveDialog(page, a.id, mover.name);
    await dialog.getByTestId("move-destination-trigger").click();
    await page.getByRole("option", { name: new RegExp(b.name) }).click();
    await dialog.getByTestId("move-confirm").click();

    const blocked = page.getByTestId("blocked-action-dialog");
    await expect(blocked).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-reason")).toContainText("without a result in round 1");
    await expect(page.getByTestId("blocked-action-accept")).toHaveCount(0);
    await expect(page.getByTestId("blocked-workaround-openPairings")).toHaveAttribute("href", `/tournaments/${a.id}/pairings`);
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');
    await page.getByTestId("blocked-action-cancel").click();
    await expect(blocked).toBeHidden();
    expect((await driver.getPlayers(a.id)).find((p) => p.id === mover.id)?.active).not.toBe(false);
  });

  /** Both started; the player with start rank 6 moved A → B (A keeps a withdrawn row). */
  async function movedOut(driver: TournamentDriver) {
    const eventId = (await createEvent(driver, { name: `Late Entry Event ${uniqueId()}` })).id;
    const a = await swissInEvent(driver, eventId, "A-Open");
    const b = await swissInEvent(driver, eventId, "B-Open");
    await driver.addPlayersBulk(a.id, sortedPlayers(6));
    await driver.addPlayersBulk(b.id, sortedPlayers(6, "Bee"));
    for (const t of [a.id, b.id]) {
      await driver.generateRound(t);
      await completeRound(driver, t, 1);
    }
    const original = (await driver.getPlayers(a.id)).find((p) => p.startingRank === 6)!;
    const out = await driver.rawRequest("POST", `/api/tournaments/${a.id}/players/move`, {
      destinationTournamentId: b.id,
      playerIds: [original.id],
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      acknowledge: ["MOVE_SOURCE_STARTED"],
    });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const copyId = (out.body as { moves: { targetPlayerId: string }[] }).moves[0].targetPlayerId;
    return { a, b, original, copyId };
  }

  test("moving back when both started: the dialog's missed rounds are sent, the block says the player returns, accept moves", async ({
    driver,
    page,
  }) => {
    const { a, b, original, copyId } = await movedOut(driver);

    const dialog = await openMoveDialog(page, b.id, original.name);
    await dialog.getByTestId("move-destination-trigger").click();
    await page.getByRole("option", { name: `${a.name} (SWISS) · started` }).click();
    await expect(dialog.getByTestId("late-entry-section")).toBeVisible({ timeout: 30_000 });

    await dialog.getByTestId("move-confirm").click();
    await expect(page.getByTestId("blocked-action-dialog")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("blocked-action-consequence")).toContainText(
      `the withdrawn entry in ${a.name} is reactivated`,
    );
    const accepted = await captureRequest(page, "POST", /\/players\/move$/, () =>
      page.getByTestId("blocked-action-accept").click(),
    );
    // What the dialog sends: every completed round of A as a missed round.
    expect(accepted.body).toEqual({
      destinationTournamentId: a.id,
      playerIds: [copyId],
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      acknowledge: ["MOVE_SOURCE_STARTED"],
    });
    await expect(page.getByText(`Moved 1 players to ${a.name}.`)).toBeVisible({ timeout: 30_000 });

    // A's row is back with its round-1 game, no bye next to it.
    expect((await driver.getPlayers(a.id)).find((p) => p.id === original.id)?.active).not.toBe(false);
    const rows1 = (await driver.getPairings(a.id, 1)).filter(
      (p) => p.whitePlayerId === original.id || p.blackPlayerId === original.id,
    );
    expect(rows1).toHaveLength(1);
    expect(rows1[0].blackPlayerId).not.toBeNull();
  });

  test("reinstating a player a move made active elsewhere: explained, the way out links to the other tournament, accept reinstates", async ({
    driver,
    page,
  }) => {
    const { a, b, original } = await movedOut(driver);

    await openPlayers(page, a.id);
    const row = rows(page).filter({ hasText: original.name });
    // A click before hydration is lost on the dev server: click until the dialog opens
    // (a second click only asks again — nothing is written without the acknowledgement).
    await expect(async () => {
      await row.getByRole("button", { name: "Reactivate" }).click();
      await expect(page.getByTestId("blocked-action-dialog")).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByTestId("blocked-action-reason")).toContainText(`${original.name} (${b.name})`);
    await expect(page.getByTestId("blocked-workaround-moveBackInstead")).toHaveAttribute("href", `/tournaments/${b.id}/players`);
    await expectNoA11yViolations(page, '[data-testid="blocked-action-dialog"]');

    const accepted = await captureRequest(page, "PATCH", new RegExp(`/players/${original.id}$`), () =>
      page.getByTestId("blocked-action-accept").click(),
    );
    expect(accepted.body).toEqual({ active: true, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] });
    await expect(page.getByText(`${original.name} has been reactivated`)).toBeVisible({ timeout: 30_000 });
    expect((await driver.getPlayers(a.id)).find((p) => p.id === original.id)?.active).not.toBe(false);
  });
});
