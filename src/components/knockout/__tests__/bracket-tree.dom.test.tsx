// @vitest-environment happy-dom
/** The tree's own view (docs/plans/knockout-live-tree.md): rounds hidden, halves changed over, kept in this browser, nothing sent. */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
import { renderDom } from "@/test/dom";
import { bracketView, type MatchViewRound } from "@/lib/knockout/match-view";
import { BracketTree, parseTreeView } from "../bracket-tree";

const side = (n: number) => ({ id: `p${n}`, name: `Spieler ${n}`, seed: 0 });
const bracket = (size: number) =>
  bracketView(
    [{
      roundNumber: 1, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null,
      games: Array.from({ length: size / 2 }, (_, i) => ({ id: `g${i}`, boardNumber: i + 1, result: "NOT_PLAYED", koBracketSlot: i + 1, koMatchNumber: 1, white: side(2 * i + 1), black: side(2 * i + 2) })),
    } satisfies MatchViewRound],
    { koTotalRounds: Math.log2(size), doubleElimination: false, thirdPlaceMatch: true },
  );
const leftOf = (name: string) => {
  const box = Array.from(document.querySelectorAll<HTMLElement>("[style*='left']")).filter((e) => e.textContent?.includes(name)).at(-1);
  return Number.parseFloat(box!.style.left);
};
const names = () => document.body.textContent!.match(/Spieler \d+/g)!.sort();
let request: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.localStorage.clear();
  request = vi.fn();
  vi.stubGlobal("fetch", request);
});

describe("BracketTree", () => {
  it("32 in the field: from one side, no button to change sides", () => {
    const { container } = renderDom(<BracketTree bracket={bracket(32)} tournamentId="t1" />);
    expect(container.textContent).not.toContain("knockout.tree.swap");
  });

  it("64: the halves change over; same matches, nothing sent; the choice is still there next time", async () => {
    const view = renderDom(<BracketTree bracket={bracket(64)} tournamentId="t1" />);
    const before = names();
    const [one, last] = [leftOf("Spieler 1"), leftOf("Spieler 63")];
    expect(one).toBeLessThan(last);
    await view.user.click(view.getByRole("button", { name: /tree\.swap/ }));
    expect(leftOf("Spieler 63")).toBeLessThan(leftOf("Spieler 1"));
    expect(names()).toEqual(before);
    view.unmount();
    renderDom(<BracketTree bracket={bracket(64)} tournamentId="t1" />);
    expect(leftOf("Spieler 63")).toBeLessThan(leftOf("Spieler 1"));
    expect(request).not.toHaveBeenCalled();
  });

  it("a round is hidden and shown again; the last one stays", async () => {
    const view = renderDom(<BracketTree bracket={bracket(4)} tournamentId="t2" />);
    expect(view.container.textContent).toContain("Spieler 1");
    const buttons = () => view.getAllByRole("button", { name: /tree\.(hide|show)/ });
    await view.user.click(buttons()[0]);
    expect(view.container.textContent).not.toContain("Spieler 1");
    expect((buttons()[1] as HTMLButtonElement).disabled).toBe(true);
    await view.user.click(buttons()[0]);
    expect(view.container.textContent).toContain("Spieler 1");
  });

  it("anything else in the store reads as the plain view", () => {
    for (const stored of ["", "null", "{", "[]", '{"hidden":3}']) expect(parseTreeView(stored)).toEqual({ hidden: [], swap: false });
  });
});
