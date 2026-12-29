import { describe, expect, it } from "vitest";
import { compareWamGroupNames, groupWamPlayers } from "@/lib/wam/group-order";
import { wamGroupNames } from "@/lib/wam/group-names";

/**
 * The arbiter's view of the WAM group order: every table, the cut's group
 * index and the cross-group seeding list the groups in this one order, so it
 * must read the way an arbiter numbers groups ("Gruppe 2" before "Gruppe 10",
 * "A" before "B") and be a total, stable order.
 */

const sorted = (names: string[]) => [...names].sort(compareWamGroupNames);

describe("compareWamGroupNames — how an arbiter expects groups listed", () => {
  it.each([
    [["2", "10", "1"], ["1", "2", "10"]],
    [["10", "9", "100", "11"], ["9", "10", "11", "100"]],
    [["Gruppe 10", "Gruppe 9", "Gruppe 1"], ["Gruppe 1", "Gruppe 9", "Gruppe 10"]],
    [["C", "A", "B"], ["A", "B", "C"]],
    [["B2", "B10", "A10", "A2"], ["A2", "A10", "B2", "B10"]],
    [["Group 3a", "Group 10", "Group 3"], ["Group 3", "Group 3a", "Group 10"]],
    [["Z", "Y", "X"], ["X", "Y", "Z"]],
  ])("sorts %j as %j", (input, expected) => {
    expect(sorted(input)).toEqual(expected);
  });

  it("numbered groups come before lettered groups (digits collate before letters)", () => {
    expect(sorted(["A", "10", "2", "B"])).toEqual(["2", "10", "A", "B"]);
  });

  it("is reflexive: a name compares 0 with itself", () => {
    for (const name of ["A", "Gruppe 10", "", "Ä", "10"]) {
      expect(compareWamGroupNames(name, name)).toBe(0);
    }
  });

  it("is antisymmetric on names that collate alike (A / a / Ä / ä)", () => {
    const names = ["A", "a", "Ä", "ä"];
    for (const x of names) {
      for (const y of names) {
        if (x === y) continue;
        const xy = Math.sign(compareWamGroupNames(x, y));
        const yx = Math.sign(compareWamGroupNames(y, x));
        expect(xy).not.toBe(0);
        expect(xy).toBe(-yx);
      }
    }
  });

  it("distinguishes leading zeros: 'Gruppe 02' and 'Gruppe 2' are two groups, never equal", () => {
    expect(compareWamGroupNames("Gruppe 02", "Gruppe 2")).not.toBe(0);
  });

  it("distinguishes a trailing blank: 'A ' and 'A' are two labels, never equal", () => {
    expect(compareWamGroupNames("A ", "A")).not.toBe(0);
  });

  it("is transitive over a seeded random set of labels (a total order)", () => {
    // mulberry32, seeded
    let seed = 42;
    const rnd = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const parts = ["A", "a", "B", "Gruppe ", "G", "1", "2", "10", "Ä", " "];
    const labels = Array.from({ length: 40 }, () =>
      Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => parts[Math.floor(rnd() * parts.length)]).join(""),
    );
    const once = sorted(labels);
    for (let i = 0; i + 1 < once.length; i++) {
      expect(compareWamGroupNames(once[i], once[i + 1])).toBeLessThanOrEqual(0);
    }
    // the same order whatever the input order
    expect(sorted([...labels].reverse())).toEqual(once);
  });

  it("26 letter groups A..Z stay in alphabetical order", () => {
    const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
    expect(sorted([...letters].reverse())).toEqual(letters);
  });

  it("numbered groups 1..125 (500 players in groups of 4) stay in numeric order", () => {
    const numbers = Array.from({ length: 125 }, (_, i) => String(i + 1));
    expect(sorted([...numbers].reverse())).toEqual(numbers);
  });

  it("umlaut labels sort next to their base letter, not after Z", () => {
    expect(sorted(["Z", "Ö", "O", "P"])).toEqual(["O", "Ö", "P", "Z"]);
  });
});

describe("groupWamPlayers — the group tables an arbiter sees", () => {
  type P = { id: string; group: string | null };
  const labels = (players: P[]) => groupWamPlayers(players).map((g) => g.label);
  const members = (players: P[]) => groupWamPlayers(players).map((g) => g.members.map((m) => m.id));

  it("no players: no groups", () => {
    expect(groupWamPlayers([])).toEqual([]);
  });

  it("everybody without a group: no tables at all", () => {
    expect(groupWamPlayers([{ id: "1", group: null }, { id: "2", group: "" }])).toEqual([]);
  });

  it("one group: one table holding every player", () => {
    const ps = [1, 2, 3, 4].map((i) => ({ id: `p${i}`, group: "A" }));
    expect(members(ps)).toEqual([["p1", "p2", "p3", "p4"]]);
  });

  it("a group of one player is still its own table", () => {
    expect(members([{ id: "p1", group: "A" }, { id: "p2", group: "B" }, { id: "p3", group: "B" }])).toEqual([
      ["p1"],
      ["p2", "p3"],
    ]);
  });

  it("labels '10', '2' and 'A' come out as 2, 10, A", () => {
    expect(labels([{ id: "x", group: "A" }, { id: "y", group: "10" }, { id: "z", group: "2" }])).toEqual(["2", "10", "A"]);
  });

  it("keeps each group's players in the input (starting-rank) order", () => {
    const ps = [
      { id: "r1", group: "B" },
      { id: "r2", group: "A" },
      { id: "r3", group: "B" },
      { id: "r4", group: "A" },
      { id: "r5", group: "B" },
    ];
    expect(members(ps)).toEqual([
      ["r2", "r4"],
      ["r1", "r3", "r5"],
    ]);
  });

  it("uneven groups (5 / 3 / 1) keep their own sizes", () => {
    const ps: P[] = [
      ...[1, 2, 3, 4, 5].map((i) => ({ id: `a${i}`, group: "A" })),
      ...[1, 2, 3].map((i) => ({ id: `b${i}`, group: "B" })),
      { id: "c1", group: "C" },
    ];
    expect(groupWamPlayers(ps).map((g) => [g.label, g.members.length])).toEqual([
      ["A", 5],
      ["B", 3],
      ["C", 1],
    ]);
  });

  it("every grouped player is in exactly one table; ungrouped in none", () => {
    const ps: P[] = Array.from({ length: 30 }, (_, i) => ({
      id: `p${i}`,
      group: i % 7 === 0 ? null : ["A", "B", "10", "2"][i % 4],
    }));
    const seen = groupWamPlayers(ps).flatMap((g) => g.members.map((m) => m.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.sort()).toEqual(ps.filter((p) => p.group).map((p) => p.id).sort());
  });

  it("'a' and 'A' are two groups (labels are case-sensitive)", () => {
    expect(labels([{ id: "1", group: "a" }, { id: "2", group: "A" }])).toHaveLength(2);
  });

  it("keeps extra fields of the member rows (active flag) untouched", () => {
    const ps = [{ id: "w", group: "A", active: false }];
    expect(groupWamPlayers(ps)[0].members[0]).toBe(ps[0]);
  });
});

describe("wamGroupNames — the group choices of the add-player / move dialogs", () => {
  it("no rows: no names", () => {
    expect(wamGroupNames([])).toEqual([]);
  });

  it("drops null, empty and blank-only labels", () => {
    expect(wamGroupNames([{ group: null }, { group: "" }, { group: "   " }])).toEqual([]);
  });

  it("de-duplicates the labels of a group's many players", () => {
    expect(wamGroupNames([{ group: "A" }, { group: "A" }, { group: "B" }, { group: "A" }])).toEqual(["A", "B"]);
  });

  it("trims a label so 'A ' and 'A' offer one choice", () => {
    expect(wamGroupNames([{ group: "A " }, { group: " A" }, { group: "A" }])).toEqual(["A"]);
  });

  it("lists the names in the WAM group order (2 before 10)", () => {
    expect(wamGroupNames([{ group: "Gruppe 10" }, { group: "Gruppe 2" }, { group: "Gruppe 1" }])).toEqual([
      "Gruppe 1",
      "Gruppe 2",
      "Gruppe 10",
    ]);
  });

  it("offers the same order as the group tables for the same (trimmed) labels", () => {
    const rows = ["C", "10", "A", "2", "B"].map((group, i) => ({ id: `p${i}`, group }));
    expect(wamGroupNames(rows)).toEqual(groupWamPlayers(rows).map((g) => g.label));
  });
});
