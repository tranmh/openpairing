import { describe, expect, it } from "vitest";
import { splitScheveningenGroups, type ScheveningenPlayer } from "../scheveningen-groups";

const p = (id: string, ratingNational: number, ratingInternational = 0): ScheveningenPlayer => ({
  id,
  ratingNational,
  ratingInternational,
});

describe("splitScheveningenGroups", () => {
  it.each([
    { name: "no players", players: [], groups: {}, groupA: 0, groupB: 0 },
    { name: "one player goes to B", players: [p("a", 2000)], groups: { a: "B" }, groupA: 0, groupB: 1 },
    {
      name: "even field: upper half A",
      players: [p("a", 1500), p("b", 2100), p("c", 1800), p("d", 1900)],
      groups: { b: "A", d: "A", c: "B", a: "B" },
      groupA: 2,
      groupB: 2,
    },
    {
      name: "odd field: the middle player goes to B",
      players: [p("a", 1500), p("b", 2100), p("c", 1800)],
      groups: { b: "A", c: "B", a: "B" },
      groupA: 1,
      groupB: 2,
    },
  ])("$name", ({ players, groups, groupA, groupB }) => {
    const split = splitScheveningenGroups(players, "NATIONAL_RATING");
    expect(Object.fromEntries(split.assignments.map((a) => [a.id, a.group]))).toEqual(groups);
    expect(split.groupA).toBe(groupA);
    expect(split.groupB).toBe(groupB);
  });

  it("lists the assignments highest rating first and keeps the read order on equal ratings", () => {
    const split = splitScheveningenGroups([p("a", 1500), p("b", 1500), p("c", 1900), p("d", 1500)], "NATIONAL_RATING");
    expect(split.assignments).toEqual([
      { id: "c", group: "A" },
      { id: "a", group: "A" },
      { id: "b", group: "B" },
      { id: "d", group: "B" },
    ]);
  });

  it("sorts by the rating sortingDisplay selects", () => {
    const players = [p("a", 2000, 1000), p("b", 1000, 2000)];
    expect(splitScheveningenGroups(players, "NATIONAL_RATING").assignments[0]).toEqual({ id: "a", group: "A" });
    expect(splitScheveningenGroups(players, "INTERNATIONAL_RATING").assignments[0]).toEqual({ id: "b", group: "A" });
  });

  it("does not reorder its input", () => {
    const players = [p("a", 1500), p("b", 2100)];
    splitScheveningenGroups(players, "NATIONAL_RATING");
    expect(players.map((x) => x.id)).toEqual(["a", "b"]);
  });
});
