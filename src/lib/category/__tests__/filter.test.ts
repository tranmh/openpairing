import { describe, test, expect } from "vitest";
import { filterStandingsByCategory } from "../filter";
import type { StandingsRow } from "@/lib/tiebreak/types";

function makeRow(playerId: string, rank: number): StandingsRow {
  return {
    playerId,
    rank,
    score: 5,
    tiebreaks: [],
    name: playerId,
    startingRank: rank,
  } as unknown as StandingsRow;
}

describe("filterStandingsByCategory", () => {
  const rows = [makeRow("p1", 1), makeRow("p2", 2), makeRow("p3", 3)];

  test("AGE — filters players born in cutoff year or later (youth)", () => {
    const players = new Map([
      ["p1", { birthDate: new Date("2010-06-15"), rating: 1500 }],
      ["p2", { birthDate: new Date("2008-03-01"), rating: 1600 }],
      ["p3", { birthDate: new Date("2005-12-01"), rating: 1700 }],
    ]);
    const result = filterStandingsByCategory(rows, { type: "AGE", maxValue: 2010 }, players);
    expect(result.map((r) => r.playerId)).toEqual(["p1"]);
    expect(result[0].rank).toBe(1);
  });

  test("AGE_MIN — filters players born in cutoff year or earlier (senior)", () => {
    const players = new Map([
      ["p1", { birthDate: new Date("1970-06-15"), rating: 2200 }],
      ["p2", { birthDate: new Date("1980-03-01"), rating: 2100 }],
      ["p3", { birthDate: new Date("1960-12-01"), rating: 2000 }],
    ]);
    const result = filterStandingsByCategory(rows, { type: "AGE_MIN", maxValue: 1976 }, players);
    expect(result.map((r) => r.playerId)).toEqual(["p1", "p3"]);
    expect(result[0].rank).toBe(1);
    expect(result[1].rank).toBe(2);
  });

  test("AGE_MIN — excludes players without birthDate", () => {
    const players = new Map([
      ["p1", { birthDate: null, rating: 2200 }],
      ["p2", { birthDate: new Date("1970-03-01"), rating: 2100 }],
      ["p3", { birthDate: new Date("1960-12-01"), rating: 2000 }],
    ]);
    const result = filterStandingsByCategory(rows, { type: "AGE_MIN", maxValue: 1976 }, players);
    expect(result.map((r) => r.playerId)).toEqual(["p2", "p3"]);
  });

  test("RATING — unchanged behavior", () => {
    const players = new Map([
      ["p1", { birthDate: null, rating: 1100 }],
      ["p2", { birthDate: null, rating: 1500 }],
      ["p3", { birthDate: null, rating: 1900 }],
    ]);
    const result = filterStandingsByCategory(rows, { type: "RATING", maxValue: 1600 }, players);
    expect(result.map((r) => r.playerId)).toEqual(["p1", "p2"]);
  });
});
