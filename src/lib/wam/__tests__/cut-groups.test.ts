import { checkWamKnockoutCut, wamCutGroups, wamKnockoutCutLimits } from "@/lib/wam/cut-groups";

describe("wamCutGroups — the groups a WAM's knockout cut is taken from", () => {
  it("counts the active players of each group, in the WAM group order", () => {
    expect(
      wamCutGroups([
        { group: "Gruppe 10", active: true },
        { group: "Gruppe 2", active: true },
        { group: "Gruppe 2", active: false },
        { group: "Gruppe 2", active: true },
      ]),
    ).toEqual([
      { label: "Gruppe 2", eligible: 2 },
      { label: "Gruppe 10", eligible: 1 },
    ]);
  });

  it("a label without an active player is no group; a player without a group is in none", () => {
    expect(
      wamCutGroups([
        { group: "A", active: true },
        { group: "B", active: false },
        { group: null, active: true },
        { group: "", active: true },
      ]),
    ).toEqual([{ label: "A", eligible: 1 }]);
  });
});

describe("checkWamKnockoutCut", () => {
  it("two or more groups: a multiple of the group count, at most the smallest group's eligible per group", () => {
    expect(wamKnockoutCutLimits([3, 4])).toEqual({ groups: 2, max: 6 });
    expect(checkWamKnockoutCut([3, 4], 6)).toEqual({ ok: true, perGroup: 3 });
    expect(checkWamKnockoutCut([3, 4], 8)).toEqual({ ok: false, params: { max: 6, groups: 2 } });
    expect(checkWamKnockoutCut([3, 4], 5)).toEqual({ ok: false, params: { max: 6, groups: 2 } });
  });

  it("one group: one table, 2 to its eligible players", () => {
    expect(checkWamKnockoutCut([5], 4)).toEqual({ ok: true, perGroup: null });
    expect(checkWamKnockoutCut([5], 6)).toEqual({ ok: false, params: { max: 5 } });
  });

  it("no group: nothing can be cut", () => {
    expect(checkWamKnockoutCut([], 2)).toEqual({ ok: false, params: { max: 0 } });
  });
});
