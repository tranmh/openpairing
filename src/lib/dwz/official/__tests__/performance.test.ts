// Port of portal64godwz `internal/utils/rating_test.go` — CalculatePerformanceRating.

import { describe, expect, it } from "vitest";

import { buildOfficialLookupTable } from "../lookup-table";
import {
  calculateOfficialPerformanceRating,
  OfficialPerformanceRatingError,
} from "../performance";
import type { OfficialGameData } from "../types";

describe("calculateOfficialPerformanceRating", () => {
  it("rejects an empty game list (TestCalculatePerformanceRating_EmptyError)", () => {
    const table = buildOfficialLookupTable();
    expect(() => calculateOfficialPerformanceRating(null, table)).toThrow(
      /no games/,
    );
    expect(() => calculateOfficialPerformanceRating([], table)).toThrow(
      OfficialPerformanceRatingError,
    );
  });

  it("rejects games without rated opponents (TestCalculatePerformanceRating_NoValidGamesError)", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 0, result: 1.0 },
      { opponentId: 11, opponentRating: 0, result: 0.5 },
    ];
    expect(() => calculateOfficialPerformanceRating(games, table)).toThrow(
      /no valid games/,
    );
  });

  it("gives average + 400 on a perfect score (TestCalculatePerformanceRating_PerfectScore_AvgPlus400)", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1800, result: 1.0 },
      { opponentId: 11, opponentRating: 1800, result: 1.0 },
    ];
    expect(calculateOfficialPerformanceRating(games, table)).toBe(2200);
  });

  it("gives average - 400 on a zero score (TestCalculatePerformanceRating_ZeroScore_AvgMinus400)", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1800, result: 0.0 },
      { opponentId: 11, opponentRating: 1800, result: 0.0 },
    ];
    expect(calculateOfficialPerformanceRating(games, table)).toBe(1400);
  });

  it("lands near the average at 50% (TestCalculatePerformanceRating_HalfScore_NearAvg)", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1800, result: 1.0 },
      { opponentId: 11, opponentRating: 1800, result: 0.0 },
    ];
    const got = calculateOfficialPerformanceRating(games, table);
    expect(Math.abs(got - 1800)).toBeLessThanOrEqual(10);
  });

  it("skips unrated opponents (TestCalculatePerformanceRating_MixedRatingsSkipUnrated)", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 1, opponentRating: 1600, result: 1.0 },
      { opponentId: 2, opponentRating: 1600, result: 0.5 },
      { opponentId: 3, opponentRating: 0, result: 1.0 }, // unrated — skipped
    ];
    // Only the 2 rated games count → 0.75 → PE > 0 → above 1600.
    expect(calculateOfficialPerformanceRating(games, table)).toBeGreaterThan(
      1600,
    );
  });

  it("uses the table's PE bucket, not a continuous inverse", () => {
    const table = buildOfficialLookupTable();
    const games: OfficialGameData[] = [
      { opponentId: 1, opponentRating: 1600, result: 1.0 },
      { opponentId: 2, opponentRating: 1600, result: 1.0 },
      { opponentId: 3, opponentRating: 1600, result: 1.0 },
      { opponentId: 4, opponentRating: 1600, result: 0.0 },
    ];
    // 0.75 → PE("0.75") = trunc(400·log10(3)) = 190 → 1790.
    expect(calculateOfficialPerformanceRating(games, table)).toBe(1790);
  });
});
