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
 * sizes (group-size-solver.test.ts), the field dealt by effective rating
 * (rating + boost), group names the tables then list in draw order.
 */

function field(n: number, rating = (i: number) => 2400 - i * 10): WamPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: rating(i),
    club: "",
    boost: 0,
  }));
}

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
      expect(groups.map((g) => g.playerIds.length)).toEqual(solveGroupSizes(n, 4));
    }
  });

  it("SEQUENTIAL, [4, 3, 3]: the top 4 by rating form group 1", () => {
    const groups = assignPlayersToGroups(field(10), 4, "SEQUENTIAL");
    expect(groups.map((g) => g.playerIds)).toEqual([["p1", "p2", "p3", "p4"], ["p5", "p6", "p7"], ["p8", "p9", "p10"]]);
  });

  it("SERPENTINE, [4, 3, 3]: snake 1 2 3 | 3 2 1 | 1 2 3, then the rest to 1", () => {
    const groups = assignPlayersToGroups(field(10), 4, "SERPENTINE");
    expect(groups.map((g) => g.playerIds)).toEqual([["p1", "p6", "p7", "p10"], ["p2", "p5", "p8"], ["p3", "p4", "p9"]]);
  });

  it("SERPENTINE, [4, 3] (7 players): A B | B A | A B | A", () => {
    const groups = assignPlayersToGroups(field(7), 4, "SERPENTINE");
    expect(groups.map((g) => g.playerIds)).toEqual([
      ["p1", "p4", "p5", "p7"],
      ["p2", "p3", "p6"],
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

  it("the boost counts with the rating: 1500 + 600 is seeded above 2050", () => {
    const players: WamPlayer[] = [
      { id: "strong", name: "S", rating: 2050, club: "", boost: 0 },
      { id: "joker", name: "J", rating: 1500, club: "", boost: 600 },
      { id: "x", name: "X", rating: 1400, club: "", boost: 0 },
      { id: "y", name: "Y", rating: 1300, club: "", boost: 0 },
    ];
    expect(assignPlayersToGroups(players, 4, "SEQUENTIAL")[0].playerIds[0]).toBe("joker");
  });

  it("unrated players (rating 0) are seeded last, in the order given (starting rank)", () => {
    const players = field(6, (i) => (i < 3 ? 0 : 2000 - i));
    const ids = assignPlayersToGroups(players, 6, "SEQUENTIAL")[0].playerIds;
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

describe("group names of the draw", () => {
  it("are the numbers 1, 2, …, the strongest group first", () => {
    expect([0, 1, 26].map(wamGroupLabel)).toEqual(["1", "2", "27"]);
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
  const p = (id: string, club: string): WamPlayer => ({ id, name: id, rating: 1500, club, boost: 0 });

  it("no groups: no conflicts", () => {
    expect(detectClubConflicts([], [])).toEqual([]);
  });

  it("three clubmates in one group: one conflict naming all three", () => {
    const players = [p("a", "SK"), p("b", "SK"), p("c", "SK"), p("d", "TV")];
    const conflicts = detectClubConflicts([{ groupName: "A", playerIds: ["a", "b", "c", "d"] }], players);
    expect(conflicts).toEqual([{ groupName: "A", club: "SK", playerNames: ["a", "b", "c"] }]);
  });

  it("clubmates in different groups: no conflict", () => {
    const players = [p("a", "SK"), p("b", "SK")];
    expect(
      detectClubConflicts(
        [
          { groupName: "A", playerIds: ["a"] },
          { groupName: "B", playerIds: ["b"] },
        ],
        players,
      ),
    ).toEqual([]);
  });

  it("two pairs of clubmates in one group: two conflicts", () => {
    const players = [p("a", "SK"), p("b", "SK"), p("c", "TV"), p("d", "TV")];
    const conflicts = detectClubConflicts([{ groupName: "A", playerIds: ["a", "b", "c", "d"] }], players);
    expect(conflicts.map((c) => c.club).sort()).toEqual(["SK", "TV"]);
  });

  it("an id the draw lists but the field lacks (player deleted meanwhile) is skipped, no crash", () => {
    const players = [p("a", "SK")];
    expect(detectClubConflicts([{ groupName: "A", playerIds: ["a", "ghost"] }], players)).toEqual([]);
  });

  it("the same club in other spelling of case and spaces is the same club", () => {
    const players = [p("a", "SK Berlin"), p("b", " sk  berlin ")];
    expect(detectClubConflicts([{ groupName: "A", playerIds: ["a", "b"] }], players)).toHaveLength(1);
  });
});
