import { describe, expect, it, vi } from "vitest";
import {
  checkWamKnockoutCut,
  loadWamCutGroups,
  wamCutGroups,
  wamKnockoutCutLimits,
  type WamGroupMember,
} from "@/lib/wam/cut-groups";
import { loadWamGroupSizes, wamGroupSizes } from "@/lib/wam/group-sizes";

/**
 * WAM → knockout: which groups can send players on, and which cut sizes the
 * arbiter may choose (convert dialog, conversion, stage close share them).
 */

const m = (group: string | null, active = true): WamGroupMember => ({ group, active });

describe("wamCutGroups — the groups that can still send players on", () => {
  it("no players: no group", () => {
    expect(wamCutGroups([])).toEqual([]);
  });

  it("one group of 4 active: one group, 4 eligible", () => {
    expect(wamCutGroups([m("A"), m("A"), m("A"), m("A")])).toEqual([{ label: "A", eligible: 4 }]);
  });

  it("withdrawn players do not count as eligible", () => {
    expect(wamCutGroups([m("A"), m("A", false), m("A"), m("B"), m("B", false)])).toEqual([
      { label: "A", eligible: 2 },
      { label: "B", eligible: 1 },
    ]);
  });

  it("a group whose players all withdrew is no group of the cut", () => {
    expect(wamCutGroups([m("A"), m("A"), m("B", false), m("B", false)])).toEqual([{ label: "A", eligible: 2 }]);
  });

  it("everybody withdrawn: no group at all", () => {
    expect(wamCutGroups([m("A", false), m("B", false)])).toEqual([]);
  });

  it("players without a group (null or empty) are in no group", () => {
    expect(wamCutGroups([m(null), m(""), m("A")])).toEqual([{ label: "A", eligible: 1 }]);
  });

  it("labels '10', '2', 'A' in the WAM group order: 2, 10, A", () => {
    expect(wamCutGroups([m("A"), m("10"), m("2")]).map((g) => g.label)).toEqual(["2", "10", "A"]);
  });

  it("'Gruppe 10' after 'Gruppe 9'", () => {
    expect(wamCutGroups([m("Gruppe 10"), m("Gruppe 9")]).map((g) => g.label)).toEqual(["Gruppe 9", "Gruppe 10"]);
  });

  it("uneven groups 6 / 4 / 3 keep their own eligible counts", () => {
    const members = [...Array(6).fill(m("A")), ...Array(4).fill(m("B")), ...Array(3).fill(m("C"))];
    expect(wamCutGroups(members).map((g) => g.eligible)).toEqual([6, 4, 3]);
  });
});

describe("wamKnockoutCutLimits", () => {
  it.each([
    [[], { groups: null, max: 0 }],
    [[1], { groups: null, max: 1 }],
    [[6], { groups: null, max: 6 }],
    [[4, 4], { groups: 2, max: 8 }],
    [[6, 4, 3], { groups: 3, max: 9 }],
    [[4, 1], { groups: 2, max: 2 }],
    [[5, 5, 5, 5], { groups: 4, max: 20 }],
  ])("eligible %j -> %j", (eligible, expected) => {
    expect(wamKnockoutCutLimits(eligible)).toEqual(expected);
  });
});

describe("checkWamKnockoutCut — the arbiter's cut size", () => {
  it.each([
    // two groups of 4
    [[4, 4], 2, { ok: true, perGroup: 1 }],
    [[4, 4], 4, { ok: true, perGroup: 2 }],
    [[4, 4], 8, { ok: true, perGroup: 4 }],
    // four groups of 4: top 2 of each = 8
    [[4, 4, 4, 4], 8, { ok: true, perGroup: 2 }],
    [[4, 4, 4, 4], 4, { ok: true, perGroup: 1 }],
    // one group: 2..eligible, whole-field cut
    [[6], 2, { ok: true, perGroup: null }],
    [[6], 5, { ok: true, perGroup: null }],
    [[6], 6, { ok: true, perGroup: null }],
    // three groups of 3: 3 = top 1 of each
    [[3, 3, 3], 3, { ok: true, perGroup: 1 }],
  ])("eligible %j, cut %i -> allowed", (eligible, cut, expected) => {
    expect(checkWamKnockoutCut(eligible, cut)).toEqual(expected);
  });

  it.each([
    [[4, 4], 3, "not a multiple of 2 groups"],
    [[4, 4], 10, "more than 4 per group"],
    [[4, 4], 0, "nobody"],
    [[4, 4], -2, "negative"],
    [[4, 4], 2.5, "fraction"],
    [[4, 4], Number.NaN, "NaN"],
    [[4, 4], Number.POSITIVE_INFINITY, "infinite"],
    [[4, 2], 6, "the smaller group has only 2 eligible"],
    [[4, 1], 4, "a group with one eligible caps the cut at 1 per group"],
    [[6], 1, "one player is no knockout"],
    [[6], 7, "more than the group"],
    [[6], 3.5, "fraction in one group"],
    [[1], 2, "a single eligible player cannot be cut to 2"],
    [[], 2, "no group at all"],
    [[], 0, "no group, zero cut"],
  ])("eligible %j, cut %s -> refused (%s)", (eligible, cut) => {
    const result = checkWamKnockoutCut(eligible, cut);
    expect(result.ok).toBe(false);
  });

  it("the refusal tells the arbiter the max and, for several groups, the group count", () => {
    expect(checkWamKnockoutCut([4, 3, 4], 5)).toEqual({ ok: false, params: { max: 9, groups: 3 } });
    expect(checkWamKnockoutCut([5], 9)).toEqual({ ok: false, params: { max: 5 } });
  });

  it("every cut the limits allow is accepted, every other in 0..max+2 refused (groups 4/4/4)", () => {
    const eligible = [4, 4, 4];
    const { max, groups } = wamKnockoutCutLimits(eligible);
    for (let cut = 0; cut <= max + 2; cut++) {
      const allowed = cut >= 2 && cut <= max && cut % groups! === 0;
      expect(checkWamKnockoutCut(eligible, cut).ok).toBe(allowed);
    }
  });
});

describe("loadWamCutGroups", () => {
  it("reads the grouped players and returns their eligible counts in group order", async () => {
    const findMany = vi.fn().mockResolvedValue([m("B"), m("A"), m("A", false), m("A"), m("C", false)]);
    await expect(loadWamCutGroups({ player: { findMany } } as never, "t1")).resolves.toEqual([2, 1]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tournamentId: "t1", group: { not: null } } }));
  });
});

describe("wamGroupSizes — how many played in each group (CONVERT_WAM_GROUPS_UNEVEN)", () => {
  const p = (id: string, group: string | null, active = true) => ({ id, group, active });

  it("active players count", () => {
    expect(wamGroupSizes([p("1", "A"), p("2", "A"), p("3", "B")], new Set()).sort()).toEqual([1, 2]);
  });

  it("a player withdrawn after playing still counts (the group played as many games)", () => {
    expect(wamGroupSizes([p("1", "A"), p("2", "A", false)], new Set(["2"]))).toEqual([2]);
  });

  it("a player withdrawn before playing anything does not count", () => {
    expect(wamGroupSizes([p("1", "A"), p("2", "A", false)], new Set())).toEqual([1]);
  });

  it("a group whose only player withdrew before playing has no size at all", () => {
    expect(wamGroupSizes([p("1", "A"), p("2", "B", false)], new Set())).toEqual([1]);
  });

  it("players without a group are not counted", () => {
    expect(wamGroupSizes([p("1", null), p("2", ""), p("3", "A")], new Set(["1", "2"]))).toEqual([1]);
  });

  it("loadWamGroupSizes reads completed rounds' pairings, byes included (black null)", async () => {
    const client = {
      player: {
        findMany: vi.fn().mockResolvedValue([p("a1", "A"), p("a2", "A", false), p("a3", "A", false), p("b1", "B")]),
      },
      pairing: {
        findMany: vi.fn().mockResolvedValue([{ whitePlayerId: "a2", blackPlayerId: null }]),
      },
    };
    // a2 played (a bye), a3 never did
    await expect(loadWamGroupSizes(client as never, "t1")).resolves.toEqual([2, 1]);
    expect(client.pairing.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { round: { tournamentId: "t1", status: "COMPLETED" } } }),
    );
  });
});
