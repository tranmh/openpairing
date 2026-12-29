import { describe, expect, test } from "vitest";
import { compareWamGroupNames, groupWamPlayers } from "@/lib/wam/group-order";

/**
 * The one order of WAM group names (review finding 10 of the WAM knockout on
 * stages): the group tables, the WAM stage ranking (its `groupIndex`, which
 * decides the cross-group seeding), the stage standings, the generator and
 * the `.SWT` zip list the groups in this order. Numbers count as numbers
 * ("Gruppe 2" before "Gruppe 10"), and the result does not depend on the
 * server's locale.
 */
describe("compareWamGroupNames", () => {
  test("numbers inside a name count as numbers", () => {
    expect(["Gruppe 10", "Gruppe 2", "Gruppe 1"].sort(compareWamGroupNames)).toEqual(["Gruppe 1", "Gruppe 2", "Gruppe 10"]);
    expect(["B", "A10", "A2", "A"].sort(compareWamGroupNames)).toEqual(["A", "A2", "A10", "B"]);
  });

  test("a total order: names that collate alike are still ordered (by code unit)", () => {
    const names = ["a", "A", "Ä", "b"];
    const once = [...names].sort(compareWamGroupNames);
    expect([...names].reverse().sort(compareWamGroupNames)).toEqual(once);
    expect(compareWamGroupNames("a", "A")).not.toBe(0);
    expect(once.indexOf("b")).toBe(3);
  });
});

describe("groupWamPlayers (the one WAM group derivation)", () => {
  test("one group per label, in the WAM group order; players without a group in none", () => {
    const players = [
      { id: "p1", group: "Gruppe 10" },
      { id: "p2", group: "Gruppe 2" },
      { id: "p3", group: null },
      { id: "p4", group: "" },
      { id: "p5", group: "Gruppe 10" },
    ];
    expect(groupWamPlayers(players).map((g) => [g.label, g.members.map((p) => p.id)])).toEqual([
      ["Gruppe 2", ["p2"]],
      ["Gruppe 10", ["p1", "p5"]],
    ]);
  });
});
