import type { TiebreakType } from "@/generated/prisma/client";
import {
  compareStandingsBy,
  groupByCurrentValuesBy,
  tiedOnCurrentValuesBy,
} from "../standings-compare";
import { tiebreakRegistry } from "../registry";
import {
  RATING_BASED_TIEBREAKS,
  TIER1_TIEBREAK_TYPES,
  TIEBREAK_ABBREVIATIONS,
  recommendedTiebreaksFor,
} from "../types";

interface Row {
  id: string;
  score: number;
  startingRank: number;
  tiebreaks: { type: TiebreakType; value: number }[];
}

const row = (id: string, score: number, startingRank: number, ...values: number[]): Row => ({
  id,
  score,
  startingRank,
  tiebreaks: values.map((value) => ({ type: "BUCHHOLZ" as TiebreakType, value })),
});

const compare = compareStandingsBy<Row>((r) => r.score);
const tied = tiedOnCurrentValuesBy<Row>((r) => r.score);
const groups = groupByCurrentValuesBy<Row>((r) => r.score);
const order = (rows: Row[]) => [...rows].sort(compare).map((r) => r.id);

describe("compareStandingsBy — the table order", () => {
  it("more points first, whatever the tiebreaks and seeds", () => {
    expect(order([row("a", 1, 1, 99), row("b", 1.5, 9, 0)])).toEqual(["b", "a"]);
  });

  it("equal points: the first tiebreak that differs decides", () => {
    expect(order([row("a", 2, 1, 5, 1), row("b", 2, 2, 5, 3)])).toEqual(["b", "a"]);
  });

  it("an earlier tiebreak outranks a later one", () => {
    expect(order([row("a", 2, 1, 6, 0), row("b", 2, 2, 5, 9)])).toEqual(["a", "b"]);
  });

  it("everything equal: the better starting rank first", () => {
    expect(order([row("a", 2, 7, 5), row("b", 2, 3, 5)])).toEqual(["b", "a"]);
  });

  it("negative values (points deducted, negative correction) sort below zero", () => {
    expect(order([row("a", -0.5, 1), row("b", 0, 2)])).toEqual(["b", "a"]);
    expect(order([row("a", 1, 1, -1), row("b", 1, 2, 0)])).toEqual(["b", "a"]);
  });

  it("fractional tiebreaks (Buchholz in halves, SB in quarters) compare exactly", () => {
    expect(order([row("a", 1, 1, 2.25), row("b", 1, 2, 2.5)])).toEqual(["b", "a"]);
  });

  it("rows with fewer tiebreaks compare on the common ones only", () => {
    expect(compare(row("a", 1, 1, 3), row("b", 1, 2, 3, 9))).toBeLessThan(0);
  });

  it("is a consistent total order over a shuffled table", () => {
    const rows = [
      row("e", 0, 5),
      row("c", 1, 3, 2, 1),
      row("a", 2, 1),
      row("d", 1, 4, 2, 1),
      row("b", 1, 2, 3, 0),
    ];
    expect(order(rows)).toEqual(["a", "b", "c", "d", "e"]);
    expect(order([...rows].reverse())).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("tiedOnCurrentValuesBy — a shared rank", () => {
  it("same points and tiebreaks are tied though the seeds differ", () => {
    expect(tied(row("a", 2, 1, 5, 1), row("b", 2, 9, 5, 1))).toBe(true);
  });

  it.each([
    [row("a", 2, 1, 5), row("b", 2.5, 2, 5)],
    [row("a", 2, 1, 5, 1), row("b", 2, 2, 5, 2)],
    [row("a", 2, 1, 5), row("b", 2, 2, 4.5)],
  ])("any difference in points or a tiebreak is no tie (%#)", (a, b) => {
    expect(tied(a, b)).toBe(false);
  });

  it("no tiebreaks configured: equal points are a tie", () => {
    expect(tied(row("a", 3, 1), row("b", 3, 2))).toBe(true);
  });
});

describe("groupByCurrentValuesBy — the tie groups direct encounter works on", () => {
  it("splits a sorted table into runs of equal values", () => {
    const sorted = [row("a", 3, 1), row("b", 2, 2, 1), row("c", 2, 3, 1), row("d", 2, 4, 0), row("e", 1, 5)];
    expect(groups(sorted).map((g) => g.map((r) => r.id))).toEqual([["a"], ["b", "c"], ["d"], ["e"]]);
  });

  it("everybody tied is one group; nobody tied gives singletons", () => {
    expect(groups([row("a", 1, 1), row("b", 1, 2), row("c", 1, 3)])).toHaveLength(1);
    expect(groups([row("a", 3, 1), row("b", 2, 2), row("c", 1, 3)])).toHaveLength(3);
  });

  it("an empty table gives no group", () => {
    expect(groups([])).toEqual([]);
  });
});

describe("the tiebreak catalogue", () => {
  it("every tiebreak offered in the selector has a calculation", () => {
    for (const t of TIER1_TIEBREAK_TYPES) {
      expect(typeof tiebreakRegistry[t as TiebreakType]).toBe("function");
      expect(TIEBREAK_ABBREVIATIONS[t]).toBeTruthy();
    }
  });

  it("every rating-based tiebreak is in the registry (so it can be dropped, not silently missing)", () => {
    for (const t of RATING_BASED_TIEBREAKS) expect(tiebreakRegistry[t]).toBeDefined();
  });

  it("score-only tiebreaks are not treated as rating-based", () => {
    for (const t of ["BUCHHOLZ", "SONNEBORN_BERGER", "SUM_BUCHHOLZ_VARIABLE", "KOYA"] as TiebreakType[]) {
      expect(RATING_BASED_TIEBREAKS).not.toContain(t);
    }
  });

  it.each([
    ["SWISS", ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]],
    ["WAM", ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]],
    ["ROUND_ROBIN", ["POINTS", "DIRECT_ENCOUNTER", "SONNEBORN_BERGER", "GREATER_NUMBER_OF_VICTORIES"]],
    ["KNOCKOUT", ["POINTS"]],
    ["SWISS_TEAM", ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_BUCHHOLZ"]],
    ["RR_TEAM", ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER", "TEAM_SONNEBORN_BERGER"]],
    ["KNOCKOUT_TEAM", ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS"]],
  ])("recommended for %s", (type, expected) => {
    expect(recommendedTiebreaksFor(type)).toEqual(expected);
  });

  it("a round robin is not recommended Buchholz (it degenerates to total − own score)", () => {
    expect(recommendedTiebreaksFor("ROUND_ROBIN")).not.toContain("BUCHHOLZ");
  });

  it.each(["", "BLITZ", "constructor", "__proto__", "toString"])("an unknown type %j falls back to points only", (type) => {
    expect(recommendedTiebreaksFor(type)).toEqual(["POINTS"]);
  });
});
