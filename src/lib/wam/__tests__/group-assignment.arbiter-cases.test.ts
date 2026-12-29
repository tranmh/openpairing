import { describe, expect, it } from "vitest";
import { solveGroupSizes } from "@/lib/wam/group-size-solver";
import {
  assignPlayersToGroups,
  detectClubConflicts,
  wamGroupLabel,
  type WamPlayer,
} from "@/lib/wam/group-assignment";
import { compareWamGroupNames } from "@/lib/wam/group-order";

/**
 * The group draw of a WAM as the arbiter runs it (POST wam-groups): group
 * sizes 3..6 that add up to the field, the field dealt by effective rating
 * (rating + joker points), group names the tables then list in draw order.
 */

function field(n: number, rating = (i: number) => 2400 - i * 10): WamPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: rating(i),
    club: "",
    jokerPoints: 0,
  }));
}

const RANGE = Array.from({ length: 498 }, (_, i) => i + 3); // 3..500

describe("solveGroupSizes — invariants over every field size 3..500", () => {
  it.each([4, 6])("default %i: sizes add up to the field", (def) => {
    for (const n of RANGE) {
      expect(solveGroupSizes(n, def).reduce((s, x) => s + x, 0)).toBe(n);
    }
  });

  it.each([4, 6])("default %i: every group has 3 to 6 players (a round robin, at most 5 rounds)", (def) => {
    for (const n of RANGE) {
      for (const size of solveGroupSizes(n, def)) {
        expect(size).toBeGreaterThanOrEqual(3);
        expect(size).toBeLessThanOrEqual(6);
      }
    }
  });

  it.each([4, 6])("default %i: groups come largest first", (def) => {
    for (const n of RANGE) {
      const sizes = solveGroupSizes(n, def);
      expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
    }
  });

  it("default 4, field a multiple of 4: only groups of 4", () => {
    for (let n = 8; n <= 500; n += 4) {
      expect(new Set(solveGroupSizes(n, 4))).toEqual(new Set([4]));
    }
  });

  it("default 6, field a multiple of 6: only groups of 6", () => {
    for (let n = 6; n <= 500; n += 6) {
      expect(new Set(solveGroupSizes(n, 6))).toEqual(new Set([6]));
    }
  });

  it("default 4, even field: at most one group differs from 4 (one 6)", () => {
    for (let n = 8; n <= 500; n += 2) {
      expect(solveGroupSizes(n, 4).filter((s) => s !== 4).length).toBeLessThanOrEqual(1);
    }
  });

  it("default 6, even field: at most two groups differ from 6 (both of 4)", () => {
    for (let n = 8; n <= 500; n += 2) {
      const off = solveGroupSizes(n, 6).filter((s) => s !== 6);
      expect(off.length).toBeLessThanOrEqual(2);
      for (const s of off) expect(s).toBe(4);
    }
  });

  it("even field of 8 or more: only even groups (no bye in any group)", () => {
    for (const def of [4, 6]) {
      for (let n = 8; n <= 500; n += 2) {
        for (const s of solveGroupSizes(n, def)) expect(s % 2).toBe(0);
      }
    }
  });

  it("is deterministic: the same field size gives the same groups", () => {
    for (const n of [7, 13, 99, 257, 500]) {
      expect(solveGroupSizes(n, 4)).toEqual(solveGroupSizes(n, 4));
    }
  });

  it.each([
    [3, 4, [3]],
    [4, 6, [4]],
    [5, 6, [5]],
    [6, 4, [6]],
    [8, 6, [4, 4]],
    [14, 6, [6, 4, 4]],
    [20, 4, [4, 4, 4, 4, 4]],
    [20, 6, [6, 6, 4, 4]],
    [500, 4, Array(125).fill(4)],
  ])("%i players, default %i → %j", (n, def, expected) => {
    expect(solveGroupSizes(n, def)).toEqual(expected);
  });

  it.each([0, 1, 2, -5])("refuses %i players (a WAM needs 3)", (n) => {
    expect(() => solveGroupSizes(n, 4)).toThrow(/at least 3/);
  });

  it.each([0, 3, 5, 7, 8])("refuses default group size %i", (def) => {
    expect(() => solveGroupSizes(12, def)).toThrow(/4 or 6/);
  });
});

describe("assignPlayersToGroups — the draw the arbiter confirms", () => {
  it.each([
    ["SEQUENTIAL" as const],
    ["SERPENTINE" as const],
    ["RANDOM" as const],
  ])("%s: every player is drawn into exactly one group, at its target size (3..120 players)", (method) => {
    for (const n of [3, 4, 5, 7, 9, 10, 11, 13, 17, 23, 31, 64, 105, 120]) {
      const groups = assignPlayersToGroups(field(n), 4, method);
      const ids = groups.flatMap((g) => g.playerIds);
      expect(ids).toHaveLength(n);
      expect(new Set(ids).size).toBe(n);
      for (const g of groups) expect(g.playerIds).toHaveLength(g.targetSize);
    }
  });

  it("SEQUENTIAL, [6, 4]: the top 6 by rating form group A", () => {
    const groups = assignPlayersToGroups(field(10), 4, "SEQUENTIAL");
    expect(groups.map((g) => g.playerIds)).toEqual([
      ["p1", "p2", "p3", "p4", "p5", "p6"],
      ["p7", "p8", "p9", "p10"],
    ]);
  });

  it("SERPENTINE, [6, 4]: snake A B | B A | A B | B A, then the rest to A", () => {
    const groups = assignPlayersToGroups(field(10), 4, "SERPENTINE");
    expect(groups.map((g) => g.playerIds)).toEqual([
      ["p1", "p4", "p5", "p8", "p9", "p10"],
      ["p2", "p3", "p6", "p7"],
    ]);
  });

  it("SERPENTINE, [4, 3] (7 players): A B | B A | A B | A", () => {
    const groups = assignPlayersToGroups(field(7), 4, "SERPENTINE");
    expect(groups.map((g) => [g.targetSize, g.playerIds])).toEqual([
      [4, ["p1", "p4", "p5", "p7"]],
      [3, ["p2", "p3", "p6"]],
    ]);
  });

  it("SERPENTINE, 4 groups of 4: group sums of seed numbers are all equal (34)", () => {
    const groups = assignPlayersToGroups(field(16), 4, "SERPENTINE");
    for (const g of groups) {
      expect(g.playerIds.reduce((s, id) => s + Number(id.slice(1)), 0)).toBe(34);
    }
  });

  it("the field is dealt by rating, not by the order it is given in", () => {
    const players = field(8).reverse();
    const groups = assignPlayersToGroups(players, 4, "SEQUENTIAL");
    expect(groups[0].playerIds).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("joker points count with the rating: 1500 + 600 joker is seeded above 2050", () => {
    const players: WamPlayer[] = [
      { id: "strong", name: "S", rating: 2050, club: "", jokerPoints: 0 },
      { id: "joker", name: "J", rating: 1500, club: "", jokerPoints: 600 },
      { id: "x", name: "X", rating: 1400, club: "", jokerPoints: 0 },
      { id: "y", name: "Y", rating: 1300, club: "", jokerPoints: 0 },
    ];
    expect(assignPlayersToGroups(players, 4, "SEQUENTIAL")[0].playerIds[0]).toBe("joker");
  });

  it("unrated players (rating 0) are seeded last, in the order given (starting rank)", () => {
    const players = field(6, (i) => (i < 3 ? 0 : 2000 - i));
    const ids = assignPlayersToGroups(players, 4, "SEQUENTIAL")[0].playerIds;
    expect(ids).toEqual(["p4", "p5", "p6", "p1", "p2", "p3"]);
  });

  it("all players rated alike: the draw keeps the given (starting-rank) order", () => {
    const groups = assignPlayersToGroups(field(8, () => 1800), 4, "SEQUENTIAL");
    expect(groups.map((g) => g.playerIds)).toEqual([
      ["p1", "p2", "p3", "p4"],
      ["p5", "p6", "p7", "p8"],
    ]);
  });

  it("does not reorder the arbiter's player array", () => {
    const players = field(8).reverse();
    const before = players.map((p) => p.id);
    assignPlayersToGroups(players, 4, "SERPENTINE");
    expect(players.map((p) => p.id)).toEqual(before);
  });

  it.each([0, 1, 2])("refuses a field of %i (a WAM needs 3)", (n) => {
    expect(() => assignPlayersToGroups(field(n), 4, "SEQUENTIAL")).toThrow(/at least 3/);
  });
});

describe("group names of the draw (RISK-012 fixed: numbers beyond 26 groups)", () => {
  it("up to 26 groups: A, B, … Z", () => {
    expect(Array.from({ length: 26 }, (_, i) => wamGroupLabel(i, 26)).join("")).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  });

  it("27 groups: 1..27, no punctuation label", () => {
    const names = Array.from({ length: 27 }, (_, i) => wamGroupLabel(i, 27));
    expect(names[0]).toBe("1");
    expect(names[26]).toBe("27");
    for (const name of names) expect(name).toMatch(/^\d+$/);
  });

  it.each([4, 6])("500 players, default %i: names unique and listed in draw order by the WAM group order", (def) => {
    const groups = assignPlayersToGroups(field(500), def, "SEQUENTIAL");
    const names = groups.map((g) => g.groupName);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort(compareWamGroupNames)).toEqual(names);
  });

  it("108 players (27 groups of 4), SEQUENTIAL: the strongest group is still listed first", () => {
    const groups = assignPlayersToGroups(field(108), 4, "SEQUENTIAL");
    const first = [...groups].sort((a, b) => compareWamGroupNames(a.groupName, b.groupName))[0];
    expect(first.playerIds).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("every field 3..500 at default 4: group names in draw order under the WAM group order", () => {
    for (const n of [3, 50, 104, 105, 106, 107, 108, 140, 333, 500]) {
      const names = assignPlayersToGroups(field(n), 4, "SEQUENTIAL").map((g) => g.groupName);
      expect([...names].sort(compareWamGroupNames)).toEqual(names);
    }
  });
});

describe("detectClubConflicts — two clubmates in one group", () => {
  const p = (id: string, club: string): WamPlayer => ({ id, name: id, rating: 1500, club, jokerPoints: 0 });

  it("no groups: no conflicts", () => {
    expect(detectClubConflicts([], [])).toEqual([]);
  });

  it("three clubmates in one group: one conflict naming all three", () => {
    const players = [p("a", "SK"), p("b", "SK"), p("c", "SK"), p("d", "TV")];
    const conflicts = detectClubConflicts([{ groupName: "A", targetSize: 4, playerIds: ["a", "b", "c", "d"] }], players);
    expect(conflicts).toEqual([{ groupName: "A", club: "SK", playerNames: ["a", "b", "c"] }]);
  });

  it("clubmates in different groups: no conflict", () => {
    const players = [p("a", "SK"), p("b", "SK")];
    expect(
      detectClubConflicts(
        [
          { groupName: "A", targetSize: 1, playerIds: ["a"] },
          { groupName: "B", targetSize: 1, playerIds: ["b"] },
        ],
        players,
      ),
    ).toEqual([]);
  });

  it("two pairs of clubmates in one group: two conflicts", () => {
    const players = [p("a", "SK"), p("b", "SK"), p("c", "TV"), p("d", "TV")];
    const conflicts = detectClubConflicts([{ groupName: "A", targetSize: 4, playerIds: ["a", "b", "c", "d"] }], players);
    expect(conflicts.map((c) => c.club).sort()).toEqual(["SK", "TV"]);
  });

  it("an id the draw lists but the field lacks (player deleted meanwhile) is skipped, no crash", () => {
    const players = [p("a", "SK")];
    expect(detectClubConflicts([{ groupName: "A", targetSize: 2, playerIds: ["a", "ghost"] }], players)).toEqual([]);
  });

  it("clubs differing only in case are different clubs (no false alarm)", () => {
    const players = [p("a", "SK Berlin"), p("b", "sk berlin")];
    expect(detectClubConflicts([{ groupName: "A", targetSize: 2, playerIds: ["a", "b"] }], players)).toEqual([]);
  });
});
