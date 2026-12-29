import { describe, test, expect } from "vitest";
import { filterStandingsByCategory } from "../filter";
import type { StandingsRow } from "@/lib/tiebreak/types";

function makeRow(playerId: string, rank: number, score = 5): StandingsRow {
  return {
    playerId,
    rank,
    score,
    tiebreaks: [],
    name: playerId,
    startingRank: rank,
  } as unknown as StandingsRow;
}

describe("filterStandingsByCategory — edges", () => {
  test("a row whose player is missing from the info map is excluded (fail closed)", () => {
    const rows = [makeRow("p1", 1), makeRow("ghost", 2), makeRow("p3", 3)];
    const players = new Map([
      ["p1", { birthDate: null, rating: 1200 }],
      // "ghost" deliberately absent (e.g. withdrawn player pruned from the select)
      ["p3", { birthDate: null, rating: 1300 }],
    ]);
    const result = filterStandingsByCategory(
      rows,
      { type: "RATING", maxValue: 1600 },
      players,
    );
    expect(result.map((r) => r.playerId)).toEqual(["p1", "p3"]);
    expect(result.map((r) => r.rank)).toEqual([1, 2]);
  });

  test("empty standings input returns empty output", () => {
    expect(
      filterStandingsByCategory([], { type: "RATING", maxValue: 1600 }, new Map()),
    ).toEqual([]);
  });

  test("no matching player yields an empty list (not a throw)", () => {
    const rows = [makeRow("p1", 1)];
    const players = new Map([["p1", { birthDate: null, rating: 2000 }]]);
    expect(
      filterStandingsByCategory(rows, { type: "RATING", maxValue: 1600 }, players),
    ).toEqual([]);
  });

  // F-B6: a shared rank stays shared inside the category (it used to collapse
  // to a plain 1..n renumber, which broke a knockout's bracket ranks — the two
  // losing semi-finalists share third place — and a full tie of a score table).
  test("shared ranks in the source standings stay shared in the category", () => {
    const rows = [makeRow("a", 1, 6), makeRow("b", 1, 6), makeRow("c", 3, 5)];
    const players = new Map([
      ["a", { birthDate: null, rating: 1500 }],
      ["b", { birthDate: null, rating: 1500 }],
      ["c", { birthDate: null, rating: 1500 }],
    ]);
    const result = filterStandingsByCategory(
      rows,
      { type: "RATING", maxValue: 1600 },
      players,
    );
    expect(result.map((r) => [r.playerId, r.rank])).toEqual([
      ["a", 1],
      ["b", 1], // tied for 1st in the full standings
      ["c", 3],
    ]);
  });

  test("a knockout's bracket ranks: the category's places, ties kept (F-B6)", () => {
    // Bracket ranks: champion 1, runner-up 2, semi-finalists 3, quarter-finalists 5.
    const rows = [
      makeRow("champion", 1, 3),
      makeRow("runnerUp", 2, 4),
      makeRow("semiA", 3, 2),
      makeRow("semiB", 3, 1),
      makeRow("quarterA", 5, 1),
      makeRow("quarterB", 5, 0),
    ];
    const youth = { birthDate: null, rating: 1400 };
    const adult = { birthDate: null, rating: 2000 };
    const players = new Map([
      ["champion", adult],
      ["runnerUp", youth],
      ["semiA", youth],
      ["semiB", youth],
      ["quarterA", youth],
      ["quarterB", youth],
    ]);
    const result = filterStandingsByCategory(rows, { type: "RATING", maxValue: 1600 }, players);
    expect(result.map((r) => [r.playerId, r.rank])).toEqual([
      ["runnerUp", 1],
      ["semiA", 2],
      ["semiB", 2],
      ["quarterA", 4],
      ["quarterB", 4],
    ]);
  });

  test("does not mutate the input rows (returns copies)", () => {
    const rows = [makeRow("a", 7)];
    const players = new Map([["a", { birthDate: null, rating: 1200 }]]);
    const result = filterStandingsByCategory(
      rows,
      { type: "RATING", maxValue: 1600 },
      players,
    );
    expect(result[0].rank).toBe(1);
    expect(rows[0].rank).toBe(7);
  });
});
