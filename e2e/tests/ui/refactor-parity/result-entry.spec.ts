/**
 * Refactor parity — result entry and round corrections in PairingsView
 * (SWISS): result select (optimistic update, round status), forced failures
 * with a JSON and a non-JSON error body (rollback + toast), reopening a
 * completed round (native confirm) and the narrow colour swap.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Locator, Page, Response as PwResponse } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  captureRequest,
  completeRound,
  getRoundPairings,
  nameOf,
  openPage,
  pairingRows,
  pinEnglish,
  recordMutations,
  rowNames,
  sortedPlayers,
} from "./parity-helpers";

async function seedPairedSwiss(driver: TournamentDriver) {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
  await driver.addPlayersBulk(t.id, sortedPlayers(4));
  await driver.generateRound(t.id);
  const pairings = await getRoundPairings(driver, t.id, 1);
  return { t, pairings };
}

async function openPairings(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/pairings`, () => pairingRows(page).first());
}

function resultSelect(page: Page, row: number) {
  return pairingRows(page).nth(row).getByRole("combobox");
}

async function pickResult(page: Page, row: number, label: string) {
  await resultSelect(page, row).click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

/** The status tag of the round toolbar. */
function statusTag(page: Page) {
  return page.locator("span.bg-tag").filter({ hasText: /^(Paired|In Progress|Completed|Pending)$/ });
}

const roundOneUrl = (id: string) => `/api/tournaments/${id}/rounds/1`;

test.describe("Refactor parity — result entry (SWISS)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("setting results patches one pairing at a time and moves the round status", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    await openPairings(page, t.id);
    await expect(statusTag(page)).toHaveText("Paired");

    const first = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 0, "1 - 0"));
    expect(first.path).toBe(roundOneUrl(t.id));
    expect(first.body).toEqual({ results: [{ pairingId: pairings[0].id, result: "WHITE_WIN" }] });
    await expect(resultSelect(page, 0)).toHaveText(/^1 - 0/);
    await expect(statusTag(page)).toHaveText("In Progress");

    const second = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 1, "½ - ½"));
    expect(second.body).toEqual({ results: [{ pairingId: pairings[1].id, result: "DRAW" }] });
    await expect(statusTag(page)).toHaveText("Completed");
    // Completed round: selects locked, chip carries the check mark.
    await expect(resultSelect(page, 0)).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Round 1\s*✓/ })).toBeVisible();
  });

  test("a 500 with a JSON error rolls the select back and toasts the server message", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    await page.route(`**${roundOneUrl(t.id)}`, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Parity forced failure" }) })
        : route.continue(),
    );
    await openPairings(page, t.id);

    const req = await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 0, "0 - 1"));
    expect(req.body).toEqual({ results: [{ pairingId: pairings[0].id, result: "BLACK_WIN" }] });
    await expect(page.getByText("Parity forced failure", { exact: true })).toBeVisible();
    await expect(resultSelect(page, 0)).toHaveText(/^—/);
    await expect(statusTag(page)).toHaveText("Paired");
  });

  test("a 500 with a non-JSON body rolls back and toasts the generic message", async ({ driver, page }) => {
    const { t } = await seedPairedSwiss(driver);
    await page.route(`**${roundOneUrl(t.id)}`, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 500, contentType: "text/html", body: "<html>upstream exploded</html>" })
        : route.continue(),
    );
    await openPairings(page, t.id);

    await captureRequest(page, "PATCH", /\/rounds\/1$/, () => pickResult(page, 0, "1 - 0"));
    await expect(page.getByText("Failed to save result", { exact: true })).toBeVisible();
    await expect(resultSelect(page, 0)).toHaveText(/^—/);
  });

  test("reopen a completed round: dismissing the confirm sends nothing, accepting reopens it", async ({ driver, page }) => {
    const { t } = await seedPairedSwiss(driver);
    await completeRound(driver, t.id, 1);
    const mutations = recordMutations(page);
    await openPairings(page, t.id);
    await expect(statusTag(page)).toHaveText("Completed");
    await expect(resultSelect(page, 0)).toBeDisabled();

    let confirmText = "";
    page.once("dialog", (d) => {
      confirmText = d.message();
      void d.dismiss();
    });
    await page.getByRole("button", { name: "Reopen round", exact: true }).click();
    expect(confirmText).toContain("This completed round will be reopened");
    await expect(statusTag(page)).toHaveText("Completed");
    expect(mutations).toEqual([]);

    page.once("dialog", (d) => void d.accept());
    const req = await captureRequest(page, "PATCH", /\/rounds\/1$/, () =>
      page.getByRole("button", { name: "Reopen round", exact: true }).click(),
    );
    expect(req.body).toEqual({ action: "reopen" });
    await expect(statusTag(page)).toHaveText("In Progress");
    await expect(resultSelect(page, 0)).toBeEnabled();
    await expect(page.getByRole("button", { name: "Reopen round", exact: true })).toHaveCount(0);
  });

  test("colour swap: cancel sends nothing, confirm swaps the seats of one game", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1] = pairings;
    const mutations = recordMutations(page);
    await openPairings(page, t.id);

    await pairingRows(page).nth(0).getByRole("button", { name: "Swap colors" }).click();
    await expect(page.getByText("Swap colors?", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("Swap colors?", { exact: true })).toHaveCount(0);
    expect(mutations).toEqual([]);

    await pairingRows(page).nth(0).getByRole("button", { name: "Swap colors" }).click();
    const req = await captureRequest(page, "POST", /\/pairings\/swap-colors$/, () =>
      page.getByRole("alertdialog").getByRole("button", { name: "Swap colors", exact: true }).click(),
    );
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/1/pairings/swap-colors`);
    expect(req.body).toEqual({ pairingIds: [p1.id] });
    await expect
      .poll(async () => (await rowNames(page, 0)).map(nameOf))
      .toEqual([p1.blackPlayer?.name, p1.whitePlayer?.name]);
  });
});

/**
 * Holds every PATCH of `/api/tournaments/<id>/rounds/<n>` (result entry)
 * until `release()`, which lets them through and resolves with the first
 * response once its body has arrived.
 */
async function holdRoundPatch(page: Page, tournamentId: string, roundNumber: number) {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  const sent = page.waitForRequest(
    (r) => r.method() === "PATCH" && new RegExp(`/rounds/${roundNumber}$`).test(new URL(r.url()).pathname),
  );
  await page.route(new RegExp(`/api/tournaments/${tournamentId}/rounds/${roundNumber}$`), async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await opened;
    await route.continue();
  });
  return {
    sent,
    async release() {
      const req = await sent;
      open();
      const res = await req.response();
      await res?.finished();
      return res;
    },
  };
}

/** The games (no byes) of the read-mode table, as sorted "white - black". */
async function shownGames(page: Page) {
  const rows = pairingRows(page);
  const games: string[] = [];
  for (let i = 0; i < (await rows.count()); i++) {
    const [white, black] = (await rowNames(page, i)).map(nameOf);
    if (black !== "") games.push(`${white} - ${black}`);
  }
  return games.sort();
}

async function gamesOf(driver: TournamentDriver, tournamentId: string, roundNumber: number) {
  return (await getRoundPairings(driver, tournamentId, roundNumber))
    .filter((p) => p.blackPlayer)
    .map((p) => `${p.whitePlayer?.name} - ${p.blackPlayer?.name}`)
    .sort();
}

test.describe("Refactor parity — a result answered for a round no longer on show (follow-up 14b)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS: the PATCH answer for round 2 does not replace round 1 clicked meanwhile; round 2 is cached with it", async ({ driver, page }) => {
    // Three players: one game and one bye per round, so one result completes
    // round 2 and its chip gains the check mark when the answer is applied.
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(3));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const round1 = await gamesOf(driver, t.id, 1);
    const round2 = await gamesOf(driver, t.id, 2);
    expect(round1).not.toEqual(round2);

    await openPairings(page, t.id);
    await expect.poll(() => shownGames(page)).toEqual(round2);
    const patch = await holdRoundPatch(page, t.id, 2);
    await pairingRows(page).getByRole("combobox").first().click();
    await page.getByRole("option", { name: "1 - 0", exact: true }).click();
    await patch.sent;

    await page.getByRole("button", { name: /^Round 1/ }).click();
    await expect.poll(() => shownGames(page)).toEqual(round1);
    expect((await patch.release())?.status()).toBe(200);
    // The answer was applied (round 2's chip is now completed) …
    await expect(page.getByRole("button", { name: /^Round 2\s*✓/ })).toBeVisible();
    // … but round 1 stays on show under its selected chip.
    expect(await shownGames(page)).toEqual(round1);
    await expect(statusTag(page)).toHaveText("Completed");

    // Round 2 comes back from the cache with the saved result.
    await page.getByRole("button", { name: /^Round 2/ }).click();
    await expect.poll(() => shownGames(page)).toEqual(round2);
    await expect(pairingRows(page).getByRole("combobox").first()).toHaveText(/^1 - 0/);
  });

  test("SWISS: after the GET of a newly clicked round fails, a failed result on the round still visible rolls back", async ({ driver, page }) => {
    // R2 (second review of 14b): the failed GET of round 2 left round 1 on
    // screen under chip 2 while the loader held round 2 as on show, so the
    // failed PATCH on round 1 was no longer rolled back. The selection now
    // goes back to the round still rendered.
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const round1 = await gamesOf(driver, t.id, 1);
    const round2 = await gamesOf(driver, t.id, 2);
    expect(round1).not.toEqual(round2);
    // Round 2 (on show at mount) is cached; round 2 is the editable one, so
    // this test fails the GET of round 1 and enters the result on round 2.
    await openPairings(page, t.id);
    await expect.poll(() => shownGames(page)).toEqual(round2);
    await page.route(new RegExp(`/api/tournaments/${t.id}/rounds/(1|2)$`), (route) => {
      const { pathname } = new URL(route.request().url());
      const method = route.request().method();
      if ((method === "GET" && pathname.endsWith("/rounds/1")) || (method === "PATCH" && pathname.endsWith("/rounds/2"))) {
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Parity forced failure" }) });
      }
      return route.fallback();
    });

    const failedGet = page.waitForResponse(
      (r) => r.request().method() === "GET" && new URL(r.url()).pathname.endsWith("/rounds/1"),
    );
    await page.getByRole("button", { name: /^Round 1/ }).click();
    expect((await failedGet).status()).toBe(500);
    // Round 2's table is back once the failed load has ended.
    await expect.poll(() => shownGames(page)).toEqual(round2);

    await captureRequest(page, "PATCH", /\/rounds\/2$/, () => pickResult(page, 0, "1 - 0"));
    await expect(page.getByText("Parity forced failure", { exact: true })).toBeVisible();
    await expect(resultSelect(page, 0)).toHaveText(/^—/);
    await expect(statusTag(page)).toHaveText("Paired");
    // The chip follows the round on screen.
    await expect(page.getByRole("button", { name: /^Round 2/ })).toHaveClass(/(^|\s)on(\s|$)/);
    await expect(page.getByRole("button", { name: /^Round 1/ })).not.toHaveClass(/(^|\s)on(\s|$)/);
  });

  test("RR_TEAM: the board-result answer for R3 does not replace R2 clicked meanwhile", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().rrTeam(2).withRounds(3).build());
    // Four teams of two, strongest first (passes the pre-R1 sort check).
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    const players = [...(await driver.getPlayers(t.id))].sort((a, b) => b.ratingNational - a.ratingNational);
    for (let i = 0; i < 4; i++) {
      const team = await driver.createTeam(t.id, { name: `Team ${"ABCD"[i]}` });
      await driver.assignMembers(t.id, team.id, [
        { playerId: players[i * 2].id, boardNumber: 1 },
        { playerId: players[i * 2 + 1].id, boardNumber: 2 },
      ]);
    }
    await driver.generateRound(t.id);
    const firstMatch = async (n: number) => {
      const res = await page.request.get(`/api/tournaments/${t.id}/rounds/${n}`);
      const round = (await res.json()) as {
        teamPairings: { homeTeam: { name: string; shortName?: string | null }; awayTeam: { name: string; shortName?: string | null } | null }[];
      };
      const tp = round.teamPairings[0];
      return [tp.homeTeam.shortName || tp.homeTeam.name, tp.awayTeam ? `vs ${tp.awayTeam.shortName || tp.awayTeam.name}` : "BYE"];
    };
    const r2 = await firstMatch(2);
    const r3 = await firstMatch(3);
    expect(r2).not.toEqual(r3);
    const title = page.getByText(/^Match 1:/);
    const matchOf = async () => {
      const text = await title.innerText();
      const i = [r2, r3].findIndex(([home, away]) => text.includes(home) && text.includes(away));
      return i < 0 ? text : i + 2;
    };

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^R3/ }));
    await expect.poll(matchOf).toBe(3);
    const patch = await holdRoundPatch(page, t.id, 3);
    // Board 1 of match 1: the result select sits in the centre cell.
    await page.locator("table tbody tr").first().locator("td").nth(2).getByRole("combobox").click();
    await page.getByRole("option", { name: "1 - 0", exact: true }).click();
    await patch.sent;

    await page.getByRole("button", { name: /^R2/ }).click();
    await expect.poll(matchOf).toBe(2);
    expect((await patch.release())?.status()).toBe(200);
    // The answer was applied (R3's tab now shows "in progress") …
    await expect(page.getByRole("button", { name: /^R3\s*●/ })).toBeVisible();
    // … but R2 stays on show.
    expect(await matchOf()).toBe(2);
  });
});

/**
 * Lets the first result PATCH of round `roundNumber` reach the server (it
 * commits and its answer — a round snapshot — is taken) but holds that answer
 * back until `release()`. Every other request goes through untouched.
 */
async function holdFirstPatchAnswer(page: Page, tournamentId: string, roundNumber: number) {
  const roundPath = `/api/tournaments/${tournamentId}/rounds/${roundNumber}`;
  let firstBody: string | null = null;
  let answered!: () => void;
  const serverAnswered = new Promise<void>((r) => (answered = r));
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  await page.route(new RegExp(`${roundPath}$`), async (route) => {
    if (route.request().method() !== "PATCH" || firstBody !== null) return route.fallback();
    firstBody = route.request().postData();
    const response = await route.fetch();
    answered();
    await opened;
    await route.fulfill({ response });
  });
  const isPatch = (r: PwResponse) => r.request().method() === "PATCH" && new URL(r.url()).pathname === roundPath;
  return {
    /** The held PATCH has committed on the server. */
    serverAnswered,
    /** The answer of the next PATCH other than the held one, body received. */
    async nextAnswer(send: () => Promise<void>) {
      const res = page.waitForResponse((r) => isPatch(r) && r.request().postData() !== firstBody);
      await send();
      const delivered = await res;
      await delivered.finished();
      return delivered;
    },
    /**
     * Delivers the held answer, then waits until the view has acted on it:
     * either it regressed to the stale snapshot (`stale` shows up) or it
     * reloaded the round (a GET of the round answered).
     */
    async releaseAndSettle(stale: Locator) {
      const delivered = page.waitForResponse((r) => isPatch(r) && r.request().postData() === firstBody);
      const reloaded = page.waitForResponse(
        (r) => r.request().method() === "GET" && new URL(r.url()).pathname === roundPath,
      );
      const regressed = stale.waitFor({ state: "visible" });
      reloaded.catch(() => {});
      regressed.catch(() => {});
      open();
      const res = await delivered;
      await res.finished();
      await Promise.race([reloaded, regressed]);
      return res;
    },
  };
}

test.describe("Refactor parity — overlapping result PATCHes end on the server state", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS: the first result's answer arriving after the second's leaves both results and the round completed", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    await openPairings(page, t.id);
    await expect(statusTag(page)).toHaveText("Paired");
    const held = await holdFirstPatchAnswer(page, t.id, 1);

    // Game 1 commits first; its answer (game 2 still open, round in
    // progress) is held back.
    await pickResult(page, 0, "1 - 0");
    await held.serverAnswered;
    // Game 2 commits second and its answer (both games, completed) arrives.
    const second = await held.nextAnswer(() => pickResult(page, 1, "½ - ½"));
    expect(second.status()).toBe(200);
    await expect(statusTag(page)).toHaveText("Completed");

    // Game 1's stale answer arrives last.
    const first = await held.releaseAndSettle(statusTag(page).filter({ hasText: "In Progress" }));
    expect(first.status()).toBe(200);

    await expect(statusTag(page)).toHaveText("Completed");
    await expect(resultSelect(page, 0)).toHaveText(/^1 - 0/);
    await expect(resultSelect(page, 1)).toHaveText(/^½ - ½/);
    await expect(page.getByRole("button", { name: /^Round 1\s*✓/ })).toBeVisible();
    // What the view shows is what the server holds.
    const saved = await getRoundPairings(driver, t.id, 1);
    expect(saved.map((p) => p.result)).toEqual(["WHITE_WIN", "DRAW"]);
    expect(saved.map((p) => p.id)).toEqual(pairings.map((p) => p.id));
    expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
  });

  test("SWISS_TEAM: the first board's answer arriving after the second's leaves both results and the round completed", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(1).build());
    // Two teams of two, strongest first (passes the pre-R1 sort check): one
    // match, two boards.
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    const players = [...(await driver.getPlayers(t.id))].sort((a, b) => b.ratingNational - a.ratingNational);
    for (let i = 0; i < 2; i++) {
      const team = await driver.createTeam(t.id, { name: `Team ${"AB"[i]}` });
      await driver.assignMembers(t.id, team.id, [
        { playerId: players[i * 2].id, boardNumber: 1 },
        { playerId: players[i * 2 + 1].id, boardNumber: 2 },
      ]);
    }
    await driver.generateRound(t.id);

    const boardRows = page.locator("table tbody tr");
    const resultCell = (row: number) => boardRows.nth(row).locator("td").nth(2);
    const pickBoard = async (row: number, label: string) => {
      await resultCell(row).getByRole("combobox").click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    await openPage(page, `/tournaments/${t.id}/pairings`, () => resultCell(0).getByRole("combobox"));
    await expect(boardRows).toHaveCount(2);
    const held = await holdFirstPatchAnswer(page, t.id, 1);

    await pickBoard(0, "1 - 0");
    await held.serverAnswered;
    const second = await held.nextAnswer(() => pickBoard(1, "0 - 1"));
    expect(second.status()).toBe(200);
    await expect(page.getByRole("button", { name: /^R1\s*✓/ })).toBeVisible();

    const first = await held.releaseAndSettle(page.getByRole("button", { name: /^R1\s*●/ }));
    expect(first.status()).toBe(200);

    // Completed round: the results are plain text, the tab carries the check.
    await expect(page.getByRole("button", { name: /^R1\s*✓/ })).toBeVisible();
    await expect(resultCell(0)).toHaveText("1 - 0");
    await expect(resultCell(1)).toHaveText("0 - 1");
    await expect(resultCell(0).getByRole("combobox")).toHaveCount(0);
    expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
  });
});
