// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * TeamPairingsView with real clicks (SWISS_TEAM, RR_TEAM, and KNOCKOUT_TEAM
 * — rendered standalone here with tournamentType KNOCKOUT_TEAM; the page's
 * composition inside KnockoutView is tested in knockout-view.dom.test.tsx):
 * the board Selects' popups, the delete confirmation Base UI portals into
 * the body, the reopen button while its request runs. The no-DOM twin is
 * ../view-behaviour/team-view.test.tsx.
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { TeamPairingsView } from "../../team-pairings-view";
import { chooseOption, dialogClosed, findDialog, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { deferred, fakeApi, json, stubConfirm, type FakeApi } from "@/test/fake-api";
import { READINESS, T, readiness } from "../view-behaviour/builders";
import { summary, teamRound } from "../view-behaviour/team-data";

type Props = Parameters<typeof TeamPairingsView>[0];

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
  api.on("GET", READINESS, json(200, readiness()));
  stubConfirm(true);
});

/** Rendered with `rounds` served and listed, the last one on show. */
async function withRounds(rounds: ReturnType<typeof teamRound>[], props: Partial<Props> = {}) {
  for (const r of rounds) api.on("GET", `${T}/rounds/${r.roundNumber}`, json(200, r));
  const view = renderDom(
    <TeamPairingsView
      {...({
        tournamentId: "t1",
        tournamentType: "SWISS_TEAM",
        totalRounds: 5,
        initialRounds: rounds.map((r) => summary(r.roundNumber, r.status)),
        sortingDisplay: "NATIONAL_RATING",
        ...props,
      } as Props)}
    />,
  );
  await screen.findAllByText(/Anna/);
  return view;
}

const mutations = () => api.mutations().map((r) => `${r.method} ${r.url}`);

/** The board row whose first cell reads `board`. */
function boardRow(board: number): HTMLTableRowElement {
  const rows = Array.from(document.querySelectorAll("tr")).filter((tr) => tr.querySelector("td")?.textContent?.trim() === String(board));
  expect(rows, `one row of board ${board}`).toHaveLength(1);
  return rows[0];
}
/** The comboboxes of a board row: [home player, result, away player] (players only before a result). */
const boxes = (board: number) => within(boardRow(board)).getAllByRole("combobox");
const resultBox = (board: number) => boxes(board).find((b) => /—|1 - 0|0 - 1|½/.test(b.textContent ?? ""))!;

describe("board result through the home-perspective Select", () => {
  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "%s: picking 1 - 0 on board 1 (white home) sends WHITE_WIN, on board 2 (black home) BLACK_WIN",
    async (tournamentType) => {
      api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1, { status: "IN_PROGRESS" })));
      const { user } = await withRounds([teamRound(1)], { tournamentType });
      await chooseOption(user, resultBox(1), "1 - 0");
      await waitFor(() => expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(1));
      await chooseOption(user, resultBox(2), "1 - 0");
      await waitFor(() => expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(2));
      expect(api.sent("PATCH", `${T}/rounds/1`).map((r) => r.body)).toEqual([
        { boardResults: [{ boardPairingId: "bp1-1", result: "WHITE_WIN" }] },
        { boardResults: [{ boardPairingId: "bp1-2", result: "BLACK_WIN" }] },
      ]);
    },
  );

  it("the round shows the server's answer, read from the home side", async () => {
    // The answer also carries board 1's draw, entered meanwhile elsewhere:
    // only the server's snapshot can show it.
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1, { status: "IN_PROGRESS", board1: "DRAW", board2: "BLACK_WIN" })));
    const { user } = await withRounds([teamRound(1)]);
    expect(resultBox(1).textContent).toContain("—");
    await chooseOption(user, resultBox(2), "1 - 0");
    await waitFor(() => expect(resultBox(1).textContent).toContain("½ - ½"));
    // Stored BLACK_WIN on a board whose black is home reads 1 - 0 for the home team.
    expect(resultBox(2).textContent).toContain("1 - 0");
  });

  it("a refused save is toasted and the board shows its result again", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    const { user } = await withRounds([teamRound(1)]);
    await chooseOption(user, resultBox(1), "½ - ½");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("closed"));
    await waitFor(() => expect(resultBox(1).textContent).toContain("—"));
  });
});

describe("board order through the player Select", () => {
  it("picking the team-mate of board 2 in board 1's home Select swaps the two seats", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1)));
    const { user } = await withRounds([teamRound(1)]);
    const [home] = boxes(1);
    expect(home.textContent).toMatch(/^Anna/);
    await chooseOption(user, home, /^Arne .*\[Bd 2\]/);
    await waitFor(() => expect(api.mutations()).toHaveLength(1));
    expect(api.mutations()[0]).toEqual({
      method: "PATCH",
      url: `${T}/rounds/1`,
      body: {
        boardPlayerUpdates: [
          { boardPairingId: "bp1-1", whitePlayerId: "a2", blackPlayerId: "b1" },
          { boardPairingId: "bp1-2", whitePlayerId: "b2", blackPlayerId: "a1" },
        ],
      },
    });
  });

  it("picking the player already seated sends nothing", async () => {
    const { user } = await withRounds([teamRound(1)]);
    await chooseOption(user, boxes(1)[0], /^Anna .*\[Bd 1\]/);
    expect(mutations()).toEqual([]);
  });
});

describe("delete through the confirmation dialog", () => {
  it("SWISS_TEAM: cancel sends nothing; delete removes the round and shows the one before", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "single" }));
    const { user } = await withRounds([teamRound(1, { status: "COMPLETED" }), teamRound(2)]);
    const tab2 = () => screen.queryByRole("button", { name: /^R2/ });
    const deleteButton = () => screen.queryByRole("button", { name: "pairing.deleteRound" });
    expect(tab2()).not.toBeNull();
    expect(deleteButton()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "pairing.deleteRound" }));
    let dialog = await findDialog("pairing.deleteRound 2?");
    await user.click(within(dialog).getByRole("button", { name: "common.cancel" }));
    await dialogClosed("pairing.deleteRound 2?");
    expect(mutations()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "pairing.deleteRound" }));
    dialog = await findDialog("pairing.deleteRound 2?");
    await user.click(within(dialog).getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/2`]));
    await waitFor(() => expect(tab2()).toBeNull());
    // Round 1 is completed: no delete button any more.
    await waitFor(() => expect(deleteButton()).toBeNull());
  });

  it("RR_TEAM: 'reset' through the dialog deletes the whole schedule; Escape first sends nothing", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "package" }));
    const { user } = await withRounds([teamRound(1), teamRound(2)], { tournamentType: "RR_TEAM" });
    await user.click(screen.getByRole("button", { name: "pairing.resetAllPairings" }));
    await findDialog("pairing.resetAllPairings?");
    await user.keyboard("{Escape}");
    await dialogClosed("pairing.resetAllPairings?");
    expect(mutations()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "pairing.resetAllPairings" }));
    const dialog = await findDialog("pairing.resetAllPairings?");
    await user.click(within(dialog).getByRole("button", { name: "common.reset" }));
    await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/2`]));
    expect(await screen.findByText("pairing.noRoundsYetRr")).toBeTruthy();
  });
});

describe("reopen", () => {
  it("SWISS_TEAM: asks first (declined sends nothing); while the request runs the button is disabled and reads common.loading", async () => {
    const answer = deferred();
    api.on("PATCH", `${T}/rounds/1`, () => answer.promise);
    const { user } = await withRounds([teamRound(1, { status: "COMPLETED" })], { canReopenRound: true });
    const button = screen.getByTestId("team-reopen-round");
    expect(button.textContent).toBe("pairing.reopenRound");
    const declined = stubConfirm(false);
    await user.click(button);
    expect(declined).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    expect(mutations()).toEqual([]);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const accepted = stubConfirm(true);
    await user.click(button);
    expect(accepted).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    await waitFor(() => expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(1));
    expect(api.sent("PATCH", `${T}/rounds/1`)[0].body).toEqual({ action: "reopen" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    expect(button.textContent).toBe("common.loading");
    // A second click on the busy button sends nothing more.
    await user.click(button);
    expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(1);
    answer.resolve(json(400, {}));
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    expect(button.textContent).toBe("pairing.reopenRound");
    expect(toast.error).toHaveBeenCalledWith("pairing.failedReopenRound");
  });

  it("RR_TEAM manual reopens the same way; RR_TEAM standard has no reopen", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, { ...teamRound(1), status: "IN_PROGRESS" }));
    const { user, unmount } = await withRounds([teamRound(1, { status: "COMPLETED" })], {
      tournamentType: "RR_TEAM",
      rrMode: "manual",
      canReopenRound: true,
    });
    // The reopened round, as it is loaded again after the PATCH.
    api.on("GET", `${T}/rounds/1`, json(200, teamRound(1, { status: "IN_PROGRESS" })));
    stubConfirm(false);
    await user.click(screen.getByTestId("team-reopen-round"));
    expect(mutations()).toEqual([]);
    const accepted = stubConfirm(true);
    await user.click(screen.getByTestId("team-reopen-round"));
    expect(accepted).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    await waitFor(() => expect(mutations()).toEqual([`PATCH ${T}/rounds/1`]));
    await waitFor(() => expect(screen.queryByTestId("team-reopen-round")).toBeNull());
    unmount();

    await withRounds([teamRound(1, { status: "COMPLETED" })], { tournamentType: "RR_TEAM", canReopenRound: true });
    expect(screen.queryByTestId("team-reopen-round")).toBeNull();
  });
});

// Final review, finding 9: the page passes a single stage's own system (a
// lone authored or mismatched stage) — the view decides on it, not on the
// type: a team round robin under type SWISS_TEAM resets its whole schedule,
// a team Swiss under type RR_TEAM deletes one round.
describe("composition: tournamentType !== pairingSystem", () => {
  it("type SWISS_TEAM, system RR_TEAM: 'reset' deletes the whole schedule, no single-round delete", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "package" }));
    const { user } = await withRounds([teamRound(1), teamRound(2)], { tournamentType: "SWISS_TEAM", pairingSystem: "RR_TEAM" });
    expect(screen.queryByRole("button", { name: "pairing.deleteRound" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "pairing.resetAllPairings" }));
    const dialog = await findDialog("pairing.resetAllPairings?");
    await user.click(within(dialog).getByRole("button", { name: "common.reset" }));
    await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/2`]));
    expect(await screen.findByText("pairing.noRoundsYetRr")).toBeTruthy();
  });

  it("type RR_TEAM, system SWISS_TEAM: one round deleted, the one before shown", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "single" }));
    const { user } = await withRounds([teamRound(1, { status: "COMPLETED" }), teamRound(2)], {
      tournamentType: "RR_TEAM",
      pairingSystem: "SWISS_TEAM",
    });
    expect(screen.queryByRole("button", { name: "pairing.resetAllPairings" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "pairing.deleteRound" }));
    const dialog = await findDialog("pairing.deleteRound 2?");
    await user.click(within(dialog).getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/2`]));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^R2/ })).toBeNull());
  });
});
