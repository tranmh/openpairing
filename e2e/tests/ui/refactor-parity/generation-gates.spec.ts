/**
 * Refactor parity — round generation and its gates (PairingsView,
 * TeamPairingsView): the pre-R1 sort warning (409 PARTICIPANTS_NOT_SORTED)
 * with "Sort now and continue" and "Continue anyway", the round-1 unrated
 * lottery (the 409 NO_RATING_FOR_DISPLAY block), and the hand-paired round that drops
 * straight into the editor.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page, Route } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder } from "../../../data/player-builder";
import {
  completeRound,
  getRoundPairings,
  nameOf,
  openPage,
  pairingRows,
  pinEnglish,
  recordMutations,
  sortedPlayers,
  unsortedPlayers,
} from "./parity-helpers";

const SORT_TITLE = "Participant list not sorted";

async function expectRoundOneShown(page: Page) {
  await expect(page.getByRole("button", { name: /^Round 1/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("table.bg-table-pairings tbody tr").first()).toBeVisible();
}

/** Four teams of two, created weakest first so the team order is unsorted. */
async function seedUnsortedTeams(driver: TournamentDriver, tournamentId: string) {
  await driver.addPlayersBulk(tournamentId, sortedPlayers(8));
  const players = [...(await driver.getPlayers(tournamentId))].sort(
    (a, b) => b.ratingNational - a.ratingNational,
  );
  for (let i = 3; i >= 0; i--) {
    const team = await driver.createTeam(tournamentId, { name: `Team ${"ABCD"[i]}` });
    await driver.assignMembers(tournamentId, team.id, [
      { playerId: players[i * 2].id, boardNumber: 1 },
      { playerId: players[i * 2 + 1].id, boardNumber: 2 },
    ]);
  }
}

test.describe("Refactor parity — round generation gates", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS unsorted list: sort now and continue resorts, then generates without force", async ({ driver, page }) => {
    // Follow-up 13a: sort-and-continue.ts used to call the global fetch as a
    // method of its args ("Illegal invocation" in the browser), so nothing was
    // sent after the 409. Unit pin: __tests__/fetch-receiver.test.ts.
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, unsortedPlayers(4));
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Generate Round 1", exact: true }),
    );
    await page.getByRole("button", { name: "Generate Round 1", exact: true }).click();
    await expect(page.getByText(SORT_TITLE)).toBeVisible();
    await page.getByRole("button", { name: "Sort now and continue", exact: true }).click();
    await expectRoundOneShown(page);
    await expect(page.getByText(SORT_TITLE)).toHaveCount(0);

    expect(mutations.map((m) => [m.method, m.path + m.search, m.body])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
      ["POST", `/api/tournaments/${t.id}/players/resort`, {}],
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
    ]);
    // The strongest player now holds starting rank 1.
    const players = await driver.getPlayers(t.id);
    expect(players.find((p) => p.startingRank === 1)?.name).toBe("Player 04");
  });

  test("SWISS unsorted list: continue anyway generates with force", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, unsortedPlayers(4));
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Generate Round 1", exact: true }),
    );
    await page.getByRole("button", { name: "Generate Round 1", exact: true }).click();
    await expect(page.getByText(SORT_TITLE)).toBeVisible();
    await page.getByRole("button", { name: "Continue anyway", exact: true }).click();
    await expectRoundOneShown(page);

    expect(mutations.map((m) => [m.method, m.path + m.search, m.body])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
      ["POST", `/api/tournaments/${t.id}/rounds?force=1`, undefined],
    ]);
    const players = await driver.getPlayers(t.id);
    expect(players.find((p) => p.startingRank === 1)?.name).toBe("Player 01");
  });

  test("SWISS round 1 with unrated players: the lottery dialog generates with unratedLottery", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(
      t.id,
      Array.from({ length: 4 }, (_, i) =>
        PlayerBuilder.create(i + 1).withName(`Unrated ${i + 1}`).withRating(0).build(),
      ),
    );
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Generate Round 1", exact: true }),
    );
    await page.getByRole("button", { name: "Generate Round 1", exact: true }).click();
    // The dialog title (the readiness panel offers a "Draw lots without ratings" button too).
    await expect(page.getByRole("heading", { name: "Draw lots without ratings" })).toBeVisible();
    await expect(page.getByText("4 players have no rating. Draw lots anyway?")).toBeVisible();
    await page.getByRole("button", { name: "Draw lots anyway", exact: true }).click();
    await expectRoundOneShown(page);
    await expect(page.getByText("Starting list drawn by lot; policy switched to “Sort to end”.")).toBeVisible();

    expect(mutations.map((m) => [m.method, m.path + m.search, m.body])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
      ["POST", `/api/tournaments/${t.id}/rounds?unratedLottery=1`, undefined],
    ]);
  });

  // A refusal because the tournament changed while the round was generated
  // (409 with a code) shows the message only: no "Pair manually" action in
  // the toast, the button is enabled again and the next click generates.
  // An engine refusal keeps the action.
  test("SWISS: a 'changed during generation' refusal toast offers no Pair manually action", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);

    const next = () => page.getByRole("button", { name: "+ Next Round", exact: true });
    await openPage(page, `/tournaments/${t.id}/pairings`, next);
    await expect(page.locator("table.bg-table-pairings tbody tr").first()).toBeVisible();

    const roundsPost = new RegExp(`/api/tournaments/${t.id}/rounds$`);
    const answers = [
      { status: 409, body: { error: "The player list changed while the round was being generated.", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" } },
      { status: 400, body: { error: "No valid pairing exists.", details: ["everyone has met"] } },
    ];
    await page.route(roundsPost, async (route: Route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const answer = answers.shift();
      if (!answer) return route.fallback();
      await route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
    });

    const toast = page.locator("[data-sonner-toast]");
    await next().click();
    await expect(toast.filter({ hasText: "The player list changed" })).toBeVisible();
    await expect(toast.getByRole("button", { name: "Pair manually" })).toHaveCount(0);
    await expect(next()).toBeEnabled();

    // Control: the engine refusal's toast has the action.
    await next().click();
    const engine = toast.filter({ hasText: "No valid pairing exists." });
    await expect(engine).toBeVisible();
    await expect(engine.getByRole("button", { name: "Pair manually" })).toBeVisible();

    // The third click reaches the server and generates round 2.
    await next().click();
    await expect(page.getByRole("button", { name: /^Round 2/ })).toBeVisible({ timeout: 30_000 });
  });

  test("SWISS pair manually: the hand-paired round opens straight in the editor", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Pair manually", exact: true }),
    );
    // Wait for round 1's own load first. A late mount load used to put round 1
    // back under the round-2 editor (follow-up 14, fixed; pinned by "Round
    // loads are ordered" below), so this test keeps the two apart.
    await expect(page.locator("table.bg-table-pairings tbody tr").first()).toBeVisible();
    await page.getByRole("button", { name: "Pair manually", exact: true }).click();

    // Edit mode on round 2: one bye row per active player.
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();
    await expect(page.getByText(/Click a player to select, then click another to swap/)).toBeVisible();
    const rows = page.locator("table.bg-table:not(.bg-table-pairings) tbody tr");
    await expect(rows).toHaveCount(4);
    await expect(rows.getByText("Click to assign", { exact: true })).toHaveCount(4);
    await expect(page.getByRole("button", { name: /^Round 2/ })).toBeVisible();

    // Seat a player who has not met row 1's player yet (no rematch prompt) on
    // row 1's free board and save. The bye-row order is not pinned here.
    const rowName = async (i: number) => (await rows.nth(i).locator("td").nth(2).innerText()).split("(")[0].trim();
    const first = await rowName(0);
    const r1 = await getRoundPairings(driver, t.id, 1);
    const metFirst = new Set(
      r1.flatMap((p) => {
        const w = p.whitePlayer?.name ?? "";
        const b = p.blackPlayer?.name ?? "";
        return w === first ? [b] : b === first ? [w] : [];
      }),
    );
    let partnerRow = 1;
    while (metFirst.has(await rowName(partnerRow))) partnerRow++;
    const partner = await rowName(partnerRow);
    await rows.nth(partnerRow).getByText(partner, { exact: true }).click();
    await rows.nth(0).getByText("Click to assign", { exact: true }).click();
    await expect(rows).toHaveCount(3);
    const save = page.waitForResponse((r) => /\/rounds\/2\/pairings$/.test(new URL(r.url()).pathname));
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    expect((await save).status()).toBe(200);
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();

    expect(mutations[0]).toEqual({
      method: "POST",
      path: `/api/tournaments/${t.id}/rounds`,
      search: "?manual=1",
      body: undefined,
    });
    const patch = mutations[1].body as {
      updates: { blackPlayerId: string | null; boardNumber: number }[];
      deletions: string[];
      additions: unknown[];
    };
    expect(mutations[1].method).toBe("PATCH");
    expect(patch.deletions).toHaveLength(1);
    expect(patch.additions).toEqual([]);
    expect(patch.updates.find((u) => u.boardNumber === 1)?.blackPlayerId).toBeTruthy();
    expect(mutations).toHaveLength(2);
  });

  test("SWISS_TEAM unsorted team list: continue anyway generates with force (shared dialogs)", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    await seedUnsortedTeams(driver, t.id);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Generate Round", exact: true }),
    );
    await page.getByRole("button", { name: "Generate Round", exact: true }).click();
    await expect(page.getByText(SORT_TITLE)).toBeVisible();
    await page.getByRole("button", { name: "Continue anyway", exact: true }).click();
    await expect(page.getByRole("button", { name: /^R1/ })).toBeVisible({ timeout: 30_000 });

    expect(mutations.map((m) => [m.method, m.path + m.search, m.body])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
      ["POST", `/api/tournaments/${t.id}/rounds?force=1`, undefined],
    ]);
  });

  test("RR_TEAM unsorted team list: sort now and continue sorts the teams, then generates", async ({ driver, page }) => {
    // Follow-up 13a: sort-and-continue.ts used to call the global fetch as a
    // method of its args ("Illegal invocation" in the browser), so nothing was
    // sent after the 409. Unit pin: __tests__/fetch-receiver.test.ts.
    const t = await driver.createTournament(new TournamentBuilder().rrTeam(2).withRounds(3).build());
    await seedUnsortedTeams(driver, t.id);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Generate All Rounds", exact: true }),
    );
    await page.getByRole("button", { name: "Generate All Rounds", exact: true }).click();
    await expect(page.getByText(SORT_TITLE)).toBeVisible();
    await page.getByRole("button", { name: "Sort now and continue", exact: true }).click();
    await expect(page.getByRole("button", { name: /^R1/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(SORT_TITLE)).toHaveCount(0);

    expect(mutations.map((m) => [m.method, m.path + m.search, m.body])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
      ["POST", `/api/tournaments/${t.id}/teams/sort`, { mode: "rating_avg" }],
      ["POST", `/api/tournaments/${t.id}/rounds`, undefined],
    ]);
  });
});

/**
 * Holds every GET of `/api/tournaments/<id>/rounds/<n>` until `release()`, so
 * a test can act while the view's load of that round is still in flight.
 * `release()` lets the held requests through and resolves, once each has
 * either delivered its body or failed, with what became of each:
 * "aborted" (the page aborted it — a superseded load, whose body can never
 * reach the view) or "delivered".
 */
async function holdRoundGets(page: Page, tournamentId: string, roundNumber: number) {
  const held: Route[] = [];
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  await page.route(new RegExp(`/api/tournaments/${tournamentId}/rounds/${roundNumber}$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    held.push(route);
    await opened;
    // An aborted request can no longer be continued.
    await route.continue().catch(() => {});
  });
  return {
    held: () => held.length,
    async release(): Promise<("aborted" | "delivered")[]> {
      open();
      return Promise.all(
        held.map(async (route) => {
          const res = await route.request().response().catch(() => null);
          if (!res) return "aborted" as const;
          await res.finished().catch(() => null);
          return route.request().failure() ? ("aborted" as const) : ("delivered" as const);
        }),
      );
    },
  };
}

test.describe("Refactor parity — round loads are ordered (follow-up 14)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("SWISS: Pair manually before the mount load resolves keeps the new round and saves it", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    const r1 = await getRoundPairings(driver, t.id, 1);
    const hold = await holdRoundGets(page, t.id, 1);
    const mutations = recordMutations(page);

    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Pair manually", exact: true }),
    );
    await expect.poll(() => hold.held()).toBeGreaterThan(0);
    const created = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).search === "?manual=1",
    );
    await page.getByRole("button", { name: "Pair manually", exact: true }).click();
    expect((await created).status()).toBeLessThan(300);
    // Every held load was superseded and aborted: no late body can land.
    expect(await hold.release()).not.toContain("delivered");

    // Still the round-2 editor: one bye row per active player.
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();
    const rows = page.locator("table.bg-table:not(.bg-table-pairings) tbody tr");
    await expect(rows).toHaveCount(4);
    await expect(rows.getByText("Click to assign", { exact: true })).toHaveCount(4);

    // Seat a player who has not met row 1's player yet (no rematch prompt).
    const rowName = async (i: number) => (await rows.nth(i).locator("td").nth(2).innerText()).split("(")[0].trim();
    const first = await rowName(0);
    const metFirst = new Set(
      r1.flatMap((p) => {
        const w = p.whitePlayer?.name ?? "";
        const b = p.blackPlayer?.name ?? "";
        return w === first ? [b] : b === first ? [w] : [];
      }),
    );
    let partnerRow = 1;
    while (metFirst.has(await rowName(partnerRow))) partnerRow++;
    const partner = await rowName(partnerRow);
    await rows.nth(partnerRow).getByText(partner, { exact: true }).click();
    await rows.nth(0).getByText("Click to assign", { exact: true }).click();
    await expect(rows).toHaveCount(3);
    const save = page.waitForResponse((r) => r.request().method() === "PATCH");
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    expect((await save).status()).toBe(200);
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();

    // The save went to round 2; round 1 is untouched.
    expect(mutations.map((m) => [m.method, m.path + m.search])).toEqual([
      ["POST", `/api/tournaments/${t.id}/rounds?manual=1`],
      ["PATCH", `/api/tournaments/${t.id}/rounds/2/pairings`],
    ]);
    expect(await getRoundPairings(driver, t.id, 1)).toEqual(r1);
  });

  test("SWISS: a round chip clicked during the initial load is not overtaken by it", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, sortedPlayers(6));
    for (let n = 1; n <= 3; n++) {
      await driver.generateRound(t.id);
      if (n < 3) await completeRound(driver, t.id, n);
    }
    const whites = async (n: number) =>
      (await getRoundPairings(driver, t.id, n)).map((p) => p.whitePlayer?.name ?? "").sort();
    const round2 = await whites(2);
    expect(round2).not.toEqual(await whites(3));
    const hold = await holdRoundGets(page, t.id, 3);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^Round 2/ }));
    await expect.poll(() => hold.held()).toBeGreaterThan(0);
    await page.getByRole("button", { name: /^Round 2/ }).click();
    const shownWhites = async () => (await pairingRows(page).locator("td.cell-white").allInnerTexts()).map(nameOf).sort();
    await expect.poll(shownWhites).toEqual(round2);

    // Every held load was superseded and aborted: no late body can land.
    expect(await hold.release()).not.toContain("delivered");
    expect(await shownWhites()).toEqual(round2);
  });

  test("SWISS Chess960: a position override on the visible round does not drop the load of the chip clicked meanwhile", async ({ driver, page }) => {
    // Follow-up 14b (F5): the override's refresh of round 2 used to abort the
    // load of round 1, leaving chip 1 selected over round 2's table.
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withChess960("ROUND").build(),
    );
    await driver.addPlayersBulk(t.id, sortedPlayers(4));
    await driver.generateRound(t.id);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const whites = async (n: number) =>
      (await getRoundPairings(driver, t.id, n)).map((p) => p.whitePlayer?.name ?? "").sort();
    const round1 = await whites(1);
    const round2 = await whites(2);
    expect(round1).not.toEqual(round2);
    const shownWhites = async () => (await pairingRows(page).locator("td.cell-white").allInnerTexts()).map(nameOf).sort();

    await openPage(page, `/tournaments/${t.id}/pairings`, () => pairingRows(page).first());
    await expect.poll(shownWhites).toEqual(round2);
    const hold = await holdRoundGets(page, t.id, 1);
    await page.getByRole("button", { name: /^Round 1/ }).click();
    await expect.poll(() => hold.held()).toBeGreaterThan(0);

    // Round 2's banner is still on show while round 1 loads.
    await page.getByTestId("chess960-override-trigger").click();
    await page.locator("#chess960-sp-input").fill("518");
    const put = page.waitForResponse((r) => r.request().method() === "PUT");
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    expect((await put).status()).toBe(200);

    expect(await hold.release()).toContain("delivered");
    await expect.poll(shownWhites).toEqual(round1);
  });

  test("RR_TEAM: a round chip clicked during the initial load is not overtaken by it", async ({ driver, page }) => {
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
      return { home: tp.homeTeam.shortName || tp.homeTeam.name, away: tp.awayTeam ? tp.awayTeam.shortName || tp.awayTeam.name : null };
    };
    const r2 = await firstMatch(2);
    const r3 = await firstMatch(3);
    expect(r2).not.toEqual(r3);
    const hold = await holdRoundGets(page, t.id, 3);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => page.getByRole("button", { name: /^R2/ }));
    await expect.poll(() => hold.held()).toBeGreaterThan(0);
    await page.getByRole("button", { name: /^R2/ }).click();
    const title = page.getByText(/^Match 1:/);
    const expectRound2 = async () => {
      await expect(title).toContainText(r2.home);
      await expect(title).toContainText(r2.away ? `vs ${r2.away}` : "BYE");
    };
    await expectRound2();

    // Every held load was superseded and aborted: no late body can land.
    expect(await hold.release()).not.toContain("delivered");
    await expectRound2();
  });

  test("RR_TEAM Chess960: an override whose reload is cut short by a chip click is not undone by the cache", async ({ driver, page }) => {
    // R1 (second review of 14b): refresh(n) of the round on show kept the
    // pre-override cache entry; a chip click aborted the reload, and coming
    // back showed the old position from the cache until a page reload.
    const t = await driver.createTournament(
      new TournamentBuilder().rrTeam(2).withRounds(3).withChess960("ROUND").build(),
    );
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
    const card = page.getByTestId("chess960-position-card");
    const shownSp = async () => Number(/#(\d+)/.exec(await card.innerText())?.[1]);

    await openPage(page, `/tournaments/${t.id}/pairings`, () => card);
    await expect(page.getByRole("button", { name: /^R3/ })).toBeVisible();
    const before = await shownSp();
    const after = before === 518 ? 519 : 518;
    const hold = await holdRoundGets(page, t.id, 3);

    await page.getByTestId("chess960-override-trigger").click();
    await page.locator("#chess960-sp-input").fill(String(after));
    const put = page.waitForResponse((r) => r.request().method() === "PUT");
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    expect((await put).status()).toBe(200);
    // The reload of R3 is held; R2 is clicked before it answers …
    await expect.poll(() => hold.held()).toBe(1);
    await page.getByRole("button", { name: /^R2/ }).click();
    await expect(page.getByText(/^Match 1:/)).toBeVisible();
    // … and R3 clicked again must fetch it, not re-show the cached old round.
    await page.getByRole("button", { name: /^R3/ }).click();
    await expect.poll(() => hold.held()).toBe(2);
    expect(await hold.release()).toEqual(["aborted", "delivered"]);
    await expect.poll(shownSp).toBe(after);
  });
});
