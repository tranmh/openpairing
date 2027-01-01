// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * KnockoutView with real clicks (KNOCKOUT single and double elimination,
 * KNOCKOUT_TEAM): the result Select of the list and its rollback, the
 * `confirm()` before a delete, the tied-match resolver (its picks live in the
 * dialog's own state across renders), the bracket / list tabs and the
 * "enter results" way out. The no-DOM twin is
 * ../view-behaviour/knockout-view.test.tsx.
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { KnockoutView } from "../../knockout-view";
import { TeamPairingsView } from "../../team-pairings-view";
import { chooseOption, dialogClosed, findDialog, renderDom, router, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, stubConfirm, type FakeApi } from "@/test/fake-api";
import { READINESS, T, blockBody, readiness } from "../view-behaviour/builders";
import { C, D, game, koRound, semis } from "../view-behaviour/ko-data";
import { teamRound } from "../view-behaviour/team-data";

type Props = Parameters<typeof KnockoutView>[0];

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
  api.on("GET", READINESS, json(200, readiness()));
});

function renderKo(props: Partial<Props> = {}) {
  return renderDom(
    <KnockoutView
      {...({
        tournamentId: "t1",
        initialRounds: [],
        initialPairings: [],
        persistedKoTotalRounds: 2,
        activeEntrantCount: 4,
        ...props,
      } as Props)}
    />,
  );
}

/** The semi-finals in `status`. */
function withSemis(status = "PAIRED", props: Partial<Props> = {}, r1 = "NOT_PLAYED", r2 = "NOT_PLAYED") {
  const s = semis(status, r1, r2);
  return renderKo({ initialRounds: [s.round], initialPairings: [s.pairings], ...props });
}

const VARIANTS: [string, Partial<Props>][] = [
  ["single elimination", {}],
  ["double elimination", { doubleElimination: true }],
];
const mutations = () => api.mutations().map((r) => `${r.method} ${r.url}`);
const tab = (name: string) => screen.getByRole("tab", { name });
/** Match 1's block of the list (Anna – Dirk). */
const match1 = () => screen.getByText("Anna").closest<HTMLElement>(".ko-block")!;

describe("bracket and list tabs", () => {
  it.each(VARIANTS)("%s: the bracket shows first; the list tab shows the games; back to the bracket", async (_v, props) => {
    const { user } = withSemis("PAIRED", props);
    expect(tab("pairing.bracketView").getAttribute("aria-selected")).toBe("true");
    // A double elimination is one drawing of both brackets, a single one a section each.
    const tree = () => document.querySelector(props.doubleElimination ? ".ko-tree" : "[data-testid=bracket-section-winner]");
    expect(tree()).toBeTruthy();
    expect(document.querySelector(".ko-list")).toBeNull();
    await user.click(tab("pairing.listView"));
    expect(tab("pairing.listView").getAttribute("aria-selected")).toBe("true");
    expect(tree()).toBeNull();
    expect(within(match1()).getByText("Anna")).toBeTruthy();
    // The query that finds no list in the bracket view finds it here.
    expect(document.querySelector(".ko-list")).toBe(match1().closest(".ko-list"));
    await user.click(tab("pairing.bracketView"));
    expect(tree()).toBeTruthy();
  });

  it("KNOCKOUT_TEAM: the list tab is the embedded team result entry", async () => {
    const { user } = withSemis("PAIRED", { isTeam: true, teamResultEntry: <div data-testid="embedded-team-view" /> });
    expect(screen.queryByTestId("embedded-team-view")).toBeNull();
    await user.click(tab("pairing.listView"));
    expect(screen.getByTestId("embedded-team-view")).toBeTruthy();
    expect(document.querySelector(".ko-list")).toBeNull();
  });
});

describe("result Select in the list", () => {
  it.each(VARIANTS)("%s: a saved result stays, the page is refreshed, and its next render is shown", async (_v, props) => {
    api.on("PATCH", `${T}/rounds/1`, json(200, {}));
    const { user, rerender } = withSemis("PAIRED", props);
    await user.click(tab("pairing.listView"));
    const box = within(match1()).getByRole("combobox");
    const match2Box = () => within(screen.getByText("Bert").closest<HTMLElement>(".ko-block")!).getByRole("combobox");
    await chooseOption(user, box, "1 - 0");
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { results: [{ pairingId: "g1", result: "WHITE_WIN" }] } }]);
    expect(box.textContent).toContain("1 - 0");
    expect(match2Box().textContent).toContain("–");
    // The refreshed server render (the KO view reads no PATCH body): match 2
    // was decided meanwhile elsewhere, and only the new props can show it.
    const next = semis("IN_PROGRESS", "WHITE_WIN", "BLACK_WIN");
    rerender(<KnockoutView {...({ tournamentId: "t1", initialRounds: [next.round], initialPairings: [next.pairings], persistedKoTotalRounds: 2, activeEntrantCount: 4, ...props } as Props)} />);
    await waitFor(() => expect(match2Box().textContent).toContain("0 - 1"));
    expect(within(match1()).getByRole("combobox").textContent).toContain("1 - 0");
  });

  it("a failed save rolls the cell back to the server's value and toasts; no refresh", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    const { user } = withSemis("PAIRED");
    await user.click(tab("pairing.listView"));
    const box = within(match1()).getByRole("combobox");
    await chooseOption(user, box, "½ - ½");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("closed"));
    await waitFor(() => expect(box.textContent).toContain("–"));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("KNOCKOUT (teams): no result Select in the list rows of a bracket shown without the embedded view", async () => {
    const { user } = withSemis("PAIRED", { isTeam: true });
    await user.click(tab("pairing.listView"));
    // The row is there, with its result as text, but no Select.
    expect(within(match1()).getByText("Anna")).toBeTruthy();
    expect(within(match1()).getByText("–")).toBeTruthy();
    expect(within(match1()).queryByRole("combobox")).toBeNull();
  });
});

describe("delete asks with confirm()", () => {
  it.each([...VARIANTS, ["KNOCKOUT_TEAM", { isTeam: true }] as [string, Partial<Props>]])(
    "%s: declined sends nothing; accepted DELETEs and refreshes",
    async (_v, props) => {
      api.on("DELETE", `${T}/rounds/1`, json(200, { scope: "single" }));
      const confirm = stubConfirm(false);
      const { user } = withSemis("PAIRED", props);
      await user.click(screen.getByTestId("ko-delete-round"));
      expect(confirm).toHaveBeenCalledWith("pairing.deleteRoundConfirm");
      expect(mutations()).toEqual([]);
      stubConfirm(true);
      await user.click(screen.getByTestId("ko-delete-round"));
      await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/1`]));
      await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    },
  );
});

describe("reopen asks with confirm()", () => {
  it.each([...VARIANTS, ["KNOCKOUT_TEAM", { isTeam: true }] as [string, Partial<Props>]])(
    "%s: declined sends nothing; accepted PATCHes reopen and refreshes",
    async (_v, props) => {
      api.on("PATCH", `${T}/rounds/1`, json(200, {}));
      const { user } = withSemis("COMPLETED", { canReopenRound: true, ...props }, "WHITE_WIN", "BLACK_WIN");
      const declined = stubConfirm(false);
      await user.click(screen.getByTestId("ko-reopen-round"));
      expect(declined).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
      expect(mutations()).toEqual([]);
      const accepted = stubConfirm(true);
      await user.click(screen.getByTestId("ko-reopen-round"));
      expect(accepted).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
      await waitFor(() => expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { action: "reopen" } }]));
      await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    },
  );
});

describe("tied-match resolver", () => {
  const twoTied = json(409, {
    error: "tied",
    roundNumber: 1,
    tiedMatches: [
      { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" },
      { slotNumber: 2, whitePlayerId: "p2", blackPlayerId: "p3" },
    ],
  });

  it.each(VARIANTS)("%s: a pick per match (kept while the other is picked), then submit resolves each and generates again", async (_v, props) => {
    api.once("POST", `${T}/rounds`, twoTied);
    api.on("POST", `${T}/rounds/1/resolve-tied-match`, { status: 204 });
    api.on("POST", `${T}/rounds`, json(201, {}));
    const { user } = withSemis("COMPLETED", props, "DRAW", "DRAW");
    await user.click(screen.getByRole("button", { name: "pairing.generateNextRound" }));
    const dialog = await findDialog("knockout.tiedMatch.title");
    const submit = () => within(dialog).getByRole("button", { name: /knockout\.tiedMatch\.(submit|tooltipPickFirst)/ }) as HTMLButtonElement;
    expect(submit().disabled).toBe(true);

    const dirk = within(dialog).getByRole("button", { name: 'knockout.tiedMatch.playerWins{"name":"Dirk"}' });
    await user.click(dirk);
    expect(dirk.getAttribute("aria-pressed")).toBe("true");
    expect(submit().disabled).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: 'knockout.tiedMatch.playerWins{"name":"Bert"}' }));
    // The first pick survived the re-render of the second.
    expect(dirk.getAttribute("aria-pressed")).toBe("true");
    // Changing a pick moves it.
    await user.click(within(dialog).getByRole("button", { name: 'knockout.tiedMatch.playerWins{"name":"Cleo"}' }));
    expect(within(dialog).getByRole("button", { name: 'knockout.tiedMatch.playerWins{"name":"Bert"}' }).getAttribute("aria-pressed")).toBe("false");
    expect(submit().disabled).toBe(false);
    expect(mutations()).toEqual([`POST ${T}/rounds`]);

    await user.click(submit());
    await waitFor(() => expect(api.mutations()).toHaveLength(4));
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds`, body: undefined },
      { method: "POST", url: `${T}/rounds/1/resolve-tied-match`, body: { slotNumber: 1, winnerId: "p4" } },
      { method: "POST", url: `${T}/rounds/1/resolve-tied-match`, body: { slotNumber: 2, winnerId: "p3" } },
      { method: "POST", url: `${T}/rounds`, body: undefined },
    ]);
    await dialogClosed("knockout.tiedMatch.title");
  });

  it("cancel closes it with nothing resolved", async () => {
    api.on("POST", `${T}/rounds`, twoTied);
    const { user } = withSemis("COMPLETED", {}, "DRAW", "DRAW");
    await user.click(screen.getByRole("button", { name: "pairing.generateNextRound" }));
    const dialog = await findDialog("knockout.tiedMatch.title");
    await user.click(within(dialog).getByRole("button", { name: 'knockout.tiedMatch.playerWins{"name":"Dirk"}' }));
    await user.click(within(dialog).getByRole("button", { name: "common.cancel" }));
    await dialogClosed("knockout.tiedMatch.title");
    expect(mutations()).toEqual([`POST ${T}/rounds`]);
  });
});

describe("the 'enter results' way out", () => {
  const withWayOut = (props: Partial<Props> = {}) => {
    const r1 = semis("IN_PROGRESS");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, C, D)] } };
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })] })));
    return renderKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings], ...props });
  };

  it.each(VARIANTS)("%s: from the bracket it lands on the list of round 1, where a result can be entered", async (_v, props) => {
    api.on("PATCH", `${T}/rounds/1`, json(200, {}));
    const { user } = withWayOut(props);
    expect(tab("pairing.bracketView").getAttribute("aria-selected")).toBe("true");
    await user.click(await screen.findByTestId("workaround-enterResults"));
    expect(tab("pairing.listView").getAttribute("aria-selected")).toBe("true");
    const box = within(match1()).getByRole("combobox");
    await chooseOption(user, box, "0 - 1");
    await waitFor(() => expect(api.mutations()).toHaveLength(1));
    expect(api.mutations()[0]).toEqual({ method: "PATCH", url: `${T}/rounds/1`, body: { results: [{ pairingId: "g1", result: "BLACK_WIN" }] } });
  });

  it("KNOCKOUT_TEAM: it lands on the embedded team result entry", async () => {
    const { user } = withWayOut({ isTeam: true, teamResultEntry: <div data-testid="embedded-team-view" /> });
    await user.click(await screen.findByTestId("workaround-enterResults"));
    expect(tab("pairing.listView").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("embedded-team-view")).toBeTruthy();
  });

  it("KNOCKOUT_TEAM as the page composes it (a real TeamPairingsView embedded): the bracket's selection moves to round 1 and the embedded view follows it", async () => {
    // pairings/page.tsx renders KnockoutView with isTeam and a
    // TeamPairingsView of the same rounds as teamResultEntry.
    const r1 = semis("IN_PROGRESS");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, C, D)] } };
    const rounds = [r1.round, r2.round];
    // The team rounds the embedded view loads; round 2 is told apart by a
    // player who is only in it.
    const team2 = teamRound(2);
    team2.teamPairings[0].boardPairings[0] = { ...team2.teamPairings[0].boardPairings[0], whitePlayer: { ...team2.teamPairings[0].boardPairings[0].whitePlayer, name: "Zora" } };
    api.on("GET", `${T}/rounds/1`, json(200, teamRound(1, { status: "IN_PROGRESS" })));
    api.on("GET", `${T}/rounds/2`, json(200, team2));
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })] })));
    const { user } = renderKo({
      isTeam: true,
      initialRounds: rounds,
      initialPairings: [r1.pairings, r2.pairings],
      teamResultEntry: (
        <TeamPairingsView
          {...({ tournamentId: "t1", tournamentType: "KNOCKOUT_TEAM", pairingSystem: "KNOCKOUT_TEAM", totalRounds: 2, initialRounds: rounds, sortingDisplay: "NATIONAL_RATING" } as Parameters<typeof TeamPairingsView>[0])}
        />
      ),
    });
    // The bracket's round buttons: the latest (the final) is selected ("acc").
    const roundButton = (key: string) => screen.getByRole("button", { name: `knockout.roundLabel.${key}` });
    expect(roundButton("final").className).toContain("acc");
    expect(roundButton("semiFinal").className).not.toContain("acc");

    await user.click(await screen.findByTestId("workaround-enterResults"));
    expect(tab("pairing.listView").getAttribute("aria-selected")).toBe("true");
    // KnockoutView selects round 1 (the semi-final) ...
    expect(roundButton("semiFinal").className).toContain("acc");
    expect(roundButton("final").className).not.toContain("acc");
    // ... and the embedded team view follows it (open-issues-after-refactoring.md
    // A15, decided 2026-12-13: KnockoutView hands it `steerRoundNumber`):
    // round 1's boards show, round 2's do not; it loads round 2 (the
    // latest, on show first), then round 1.
    expect(await screen.findByText(/^Anna/)).toBeTruthy();
    expect(screen.queryByText(/^Zora/)).toBeNull();
    expect(api.requests.filter((r) => r.method === "GET" && /\/rounds\/\d+$/.test(r.url)).map((r) => r.url)).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
  });
});
