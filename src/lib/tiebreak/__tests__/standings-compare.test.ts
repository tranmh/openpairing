import { describe, it, expect } from "vitest";
import {
  compareStandingsBy,
  groupByCurrentValuesBy,
  tiedOnCurrentValuesBy,
} from "../standings-compare";
import type { TiebreakType } from "@/generated/prisma/client";

/**
 * Direct unit tests for the generic standings comparison helpers extracted
 * from `calculator.ts` / `team-calculator.ts` / `wam/standings.ts`
 * (compareStandings / tiedOnCurrentValues / groupByCurrentValues). These
 * three call sites all instantiate the same generic here — bit-identical
 * behavior is the point of the refactor, so coverage lives once, centrally.
 */

interface Entry {
  id: string;
  score: number;
  startingRank: number;
  tiebreaks: { type: TiebreakType; value: number }[];
}

function entry(
  id: string,
  score: number,
  startingRank: number,
  tiebreakValues: number[] = [],
): Entry {
  return {
    id,
    score,
    startingRank,
    tiebreaks: tiebreakValues.map((value) => ({
      type: "BUCHHOLZ" as TiebreakType,
      value,
    })),
  };
}

const byScore = (r: Entry) => r.score;

describe("compareStandingsBy", () => {
  const compare = compareStandingsBy<Entry>(byScore);

  it("orders by score descending first", () => {
    const a = entry("a", 5, 1);
    const b = entry("b", 3, 2);
    expect(compare(a, b)).toBeLessThan(0);
    expect(compare(b, a)).toBeGreaterThan(0);
  });

  it("falls through to tiebreak values (higher first) in priority order when scores are equal", () => {
    const a = entry("a", 5, 1, [4, 9]);
    const b = entry("b", 5, 2, [4, 7]);
    // First tiebreak equal (4 == 4), second decides (9 > 7) -> a before b.
    expect(compare(a, b)).toBeLessThan(0);
    expect(compare(b, a)).toBeGreaterThan(0);
  });

  it("falls back to lower starting rank (higher seed) when score and all tiebreaks match", () => {
    const a = entry("a", 5, 3, [4, 4]);
    const b = entry("b", 5, 1, [4, 4]);
    // b has the lower (better) starting rank -> b before a.
    expect(compare(b, a)).toBeLessThan(0);
    expect(compare(a, b)).toBeGreaterThan(0);
  });

  it("compares only the shorter tiebreaks array's length when lengths differ", () => {
    const a = entry("a", 5, 1, [4]);
    const b = entry("b", 5, 2, [4, 99]);
    // Only index 0 is compared (min length = 1); both are 4 -> tie -> seed fallback.
    expect(compare(a, b)).toBeLessThan(0); // a has the lower starting rank
  });
});

describe("tiedOnCurrentValuesBy", () => {
  const tied = tiedOnCurrentValuesBy<Entry>(byScore);

  it("is true for equal score and equal tiebreak values regardless of starting rank", () => {
    const a = entry("a", 5, 1, [4, 9]);
    const b = entry("b", 5, 99, [4, 9]);
    expect(tied(a, b)).toBe(true);
  });

  it("is false when scores differ", () => {
    const a = entry("a", 5, 1, [4]);
    const b = entry("b", 4.5, 1, [4]);
    expect(tied(a, b)).toBe(false);
  });

  it("is false when any compared tiebreak value differs", () => {
    const a = entry("a", 5, 1, [4, 9]);
    const b = entry("b", 5, 1, [4, 8]);
    expect(tied(a, b)).toBe(false);
  });

  it("is true for two rows equal on score and every current tiebreak value (full-tie case)", () => {
    const a = entry("a", 3, 1, [2, 2, 2]);
    const b = entry("b", 3, 2, [2, 2, 2]);
    expect(tied(a, b)).toBe(true);
  });
});

describe("groupByCurrentValuesBy", () => {
  const groupBy = groupByCurrentValuesBy<Entry>(byScore);

  it("forms a single group when every row is tied on score + tiebreaks", () => {
    const rows = [
      entry("a", 3, 1, [2]),
      entry("b", 3, 2, [2]),
      entry("c", 3, 3, [2]),
    ];
    const groups = groupBy(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("produces singleton groups when every row has a distinct score", () => {
    const rows = [entry("a", 5, 1), entry("b", 4, 2), entry("c", 3, 3)];
    const groups = groupBy(rows);
    expect(groups).toEqual([[rows[0]], [rows[1]], [rows[2]]]);
  });

  it("splits into consecutive tie-groups following the input order (input assumed pre-sorted)", () => {
    const rows = [
      entry("a", 5, 1, [1]),
      entry("b", 5, 2, [1]),
      entry("c", 3, 3, [1]),
      entry("d", 3, 4, [2]), // same score as c, different tiebreak -> own group
    ];
    const groups = groupBy(rows);
    expect(groups.map((g) => g.map((r) => r.id))).toEqual([
      ["a", "b"],
      ["c"],
      ["d"],
    ]);
  });

  it("returns an empty array for an empty input", () => {
    expect(groupBy([])).toEqual([]);
  });
});
