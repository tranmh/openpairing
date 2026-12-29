import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * TiedMatchResolver on its own: picks, submit, a refused pick
 * (the KnockoutView side — the request, the block, closing — is in
 * knockout-view.test.tsx).
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { TiedMatchResolver } from "../../tied-match-resolver";
import { fakeApi, isDisabled, mountView, treeText, type FakeApi } from "./fixtures";

const MATCHES = [
  { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4", whitePlayerName: "Anna", blackPlayerName: "Dirk" },
  { slotNumber: 2, whitePlayerId: "p2", blackPlayerId: "p3", whitePlayerName: "Bert", blackPlayerName: "Cleo" },
];
const wins = (name: string) => ({ label: `knockout.tiedMatch.playerWins${JSON.stringify({ name })}` });
const SUBMIT = { label: "knockout.tiedMatch.submit" };

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});
afterEach(() => vi.unstubAllGlobals());

function mount(onResolve: (slot: number, winner: string) => Promise<void>) {
  const onAllResolved = vi.fn();
  const onOpenChange = vi.fn();
  const v = mountView(TiedMatchResolver, { open: true, onOpenChange, tiedMatches: MATCHES, onResolve, onAllResolved });
  return { v, onAllResolved, onOpenChange };
}

describe("TiedMatchResolver", () => {
  it("shows the knockout texts and a button per player", async () => {
    const { v } = mount(vi.fn());
    await v.settle();
    // The dialog renders into a portal: read the element tree, not the markup.
    expect(treeText(v.tree)).toContain("knockout.tiedMatch.title");
    for (const name of ["Anna", "Dirk", "Bert", "Cleo"]) expect(isDisabled(v.tree, wins(name))).toBe(false);
  });

  it("no Berlin count (individual knockout): neither the hint nor a count is shown", async () => {
    const { v } = mount(vi.fn());
    await v.settle();
    expect(treeText(v.tree)).not.toContain("knockout.tiedMatch.berlin");
  });

  it("a level team match (D3.5) shows its Berlin count as a suggestion; the pick stays the arbiter's", async () => {
    const onResolve = vi.fn(async () => {});
    const teams = [
      { slotNumber: 1, whitePlayerId: "t1", blackPlayerId: "t4", whitePlayerName: "Alpha", blackPlayerName: "Delta", berlin: { white: 6, black: 4 } },
    ];
    const v = mountView(TiedMatchResolver, {
      open: true,
      onOpenChange: vi.fn(),
      tiedMatches: teams,
      onResolve,
      onAllResolved: vi.fn(),
    });
    await v.settle();
    const text = treeText(v.tree);
    expect(text).toContain("knockout.tiedMatch.berlinHint");
    expect(text).toContain(
      `knockout.tiedMatch.berlinCount${JSON.stringify({ white: "Alpha", whitePoints: 6, black: "Delta", blackPoints: 4 })}`,
    );
    // Nothing is picked for the arbiter: submit waits for a pick, even for the lower Berlin count.
    expect(isDisabled(v.tree, SUBMIT)).toBe(true);
    await v.click(wins("Delta"));
    await v.click(SUBMIT);
    expect(onResolve.mock.calls).toEqual([[1, "t4"]]);
  });

  it("submit is disabled until every match has a pick", async () => {
    const { v } = mount(vi.fn());
    await v.settle();
    expect(isDisabled(v.tree, SUBMIT)).toBe(true);
    await v.click(wins("Dirk"));
    expect(isDisabled(v.tree, SUBMIT)).toBe(true);
    await v.click(wins("Bert"));
    expect(isDisabled(v.tree, SUBMIT)).toBe(false);
  });

  it("submit hands each pick to the parent (no request of its own), then onAllResolved once and closes", async () => {
    const onResolve = vi.fn(async () => {});
    const { v, onAllResolved, onOpenChange } = mount(onResolve);
    await v.settle();
    await v.click(wins("Dirk"));
    await v.click(wins("Bert"));
    await v.click(SUBMIT);
    expect(onResolve.mock.calls).toEqual([
      [1, "p4"],
      [2, "p2"],
    ]);
    expect(onAllResolved).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(api.requests).toEqual([]);
  });

  it("a refused pick stops the loop without a rejection: no further pick, no retry, the dialog stays usable", async () => {
    const onResolve = vi.fn(async () => {
      throw new Error("refused");
    });
    const { v, onAllResolved, onOpenChange } = mount(onResolve);
    await v.settle();
    await v.click(wins("Anna"));
    await v.click(wins("Cleo"));
    await expect(v.click(SUBMIT)).resolves.toBeUndefined();
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onAllResolved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(isDisabled(v.tree, SUBMIT)).toBe(false);
  });
});
