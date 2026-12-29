import { describe, it, expect } from "vitest";
import {
  MIN_PERF_GAMES,
  PERF_WINDOW_MONTHS,
  linearPerformanceRating,
  perfGap,
  type PerfInput,
} from "../perf-gap";

/** Ten rated games (= MIN_PERF_GAMES) against opponents averaging `avg`. */
function tenGamesAt(avg: number, w: number, d: number, l: number): PerfInput {
  return { sumOpponentRating: avg * (w + d + l), wins: w, draws: d, losses: l };
}

describe("constants", () => {
  it("MIN_PERF_GAMES is 10, window is 12 months", () => {
    expect(MIN_PERF_GAMES).toBe(10);
    expect(PERF_WINDOW_MONTHS).toBe(12);
  });
});

describe("linearPerformanceRating", () => {
  it("all wins → avg + 400 (the ±400 identity cap)", () => {
    // 10 wins vs avg 1500 → 1500 + 400·10/10 = 1900
    expect(linearPerformanceRating(tenGamesAt(1500, 10, 0, 0))).toBe(1900);
  });

  it("all losses → avg − 400", () => {
    // 10 losses vs avg 1500 → 1500 + 400·(−10)/10 = 1100
    expect(linearPerformanceRating(tenGamesAt(1500, 0, 0, 10))).toBe(1100);
  });

  it("all draws → exactly avg (W − L = 0)", () => {
    expect(linearPerformanceRating(tenGamesAt(1500, 0, 10, 0))).toBe(1500);
  });

  it("mixed W/D/L pins exact rounded integer", () => {
    // 12 games: 7W 3D 2L, opponents averaging 1543.
    // avg = 1543, wl = 5, n = 12 → 1543 + 400·5/12 = 1543 + 166.666… = 1709.666…
    // → round = 1710
    const input: PerfInput = {
      sumOpponentRating: 1543 * 12,
      wins: 7,
      draws: 3,
      losses: 2,
    };
    expect(linearPerformanceRating(input)).toBe(1710);
  });

  it("uses the true opponent-rating sum, not the average (mixed ratings)", () => {
    // 10 games: sum 15050 (avg 1505), 6W 0D 4L → wl = 2
    // 1505 + 400·2/10 = 1505 + 80 = 1585
    expect(
      linearPerformanceRating({
        sumOpponentRating: 15050,
        wins: 6,
        draws: 0,
        losses: 4,
      }),
    ).toBe(1585);
  });

  it("null just below the minimum (n = MIN_PERF_GAMES − 1)", () => {
    expect(
      linearPerformanceRating({
        sumOpponentRating: 1500 * (MIN_PERF_GAMES - 1),
        wins: MIN_PERF_GAMES - 1,
        draws: 0,
        losses: 0,
      }),
    ).toBeNull();
  });

  it("value exactly at the minimum (boundary, n = MIN_PERF_GAMES)", () => {
    expect(linearPerformanceRating(tenGamesAt(1500, 5, 0, 5))).toBe(1500);
  });

  it("zero games → null", () => {
    expect(
      linearPerformanceRating({ sumOpponentRating: 0, wins: 0, draws: 0, losses: 0 }),
    ).toBeNull();
  });

  it("a single game → null (well below the minimum)", () => {
    expect(
      linearPerformanceRating({ sumOpponentRating: 1600, wins: 1, draws: 0, losses: 0 }),
    ).toBeNull();
  });
});

describe("perfGap", () => {
  it("Tperf − publishedDwz (positive gap: results outrun the rating)", () => {
    // Tperf 1900 (10 wins vs 1500) − DWZ 1760 = +140
    expect(perfGap(tenGamesAt(1500, 10, 0, 0), 1760)).toBe(140);
  });

  it("negative gap is preserved, not clamped", () => {
    // Tperf 1100 (10 losses vs 1500) − DWZ 1180 = −80
    expect(perfGap(tenGamesAt(1500, 0, 0, 10), 1180)).toBe(-80);
  });

  it("draws-only gap = avg − dwz", () => {
    expect(perfGap(tenGamesAt(1500, 0, 10, 0), 1450)).toBe(50);
  });

  it("null when publishedDwz is null", () => {
    expect(perfGap(tenGamesAt(1500, 10, 0, 0), null)).toBeNull();
    expect(perfGap(tenGamesAt(1500, 10, 0, 0), undefined)).toBeNull();
  });

  it("null when there are too few games, even with a published DWZ", () => {
    expect(
      perfGap(
        { sumOpponentRating: 1500 * 5, wins: 5, draws: 0, losses: 0 },
        1400,
      ),
    ).toBeNull();
  });
});
