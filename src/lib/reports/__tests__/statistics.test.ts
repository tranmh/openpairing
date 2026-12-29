// src/lib/reports/__tests__/statistics.test.ts
import { describe, it, expect } from "vitest";
import { buildStatistics } from "../statistics";
import type { StatisticsPlayer } from "../statistics";

const players: StatisticsPlayer[] = [
  { title: "GM", ratingInternational: 2830, ratingNational: 2850, federation: "NOR", sex: "m", active: true },
  { title: "GM", ratingInternational: 2796, ratingNational: 0, federation: "USA", sex: "m", active: true },
  { title: "WGM", ratingInternational: 2450, ratingNational: 2400, federation: "GEO", sex: "w", active: true },
  { title: null, ratingInternational: 0, ratingNational: 1800, federation: "GER", sex: "m", active: true },
  { title: "FM", ratingInternational: 2300, ratingNational: 2280, federation: "GER", sex: "m", active: false },
];

describe("buildStatistics", () => {
  const stats = buildStatistics(players);

  it("counts players correctly", () => {
    expect(stats.playerCounts.total).toBe(5);
    expect(stats.playerCounts.active).toBe(4);
    // One population for every figure: the withdrawn FM counts too.
    expect(stats.playerCounts.titled).toBe(4);
    expect(stats.playerCounts.ratedFide).toBe(4);
    expect(stats.playerCounts.ratedNational).toBe(4);
    expect(stats.playerCounts.unrated).toBe(0);
    expect(stats.playerCounts.male).toBe(4);
    expect(stats.playerCounts.female).toBe(1);
  });

  it("computes FIDE rating stats", () => {
    expect(stats.ratingStats.fide).not.toBeNull();
    expect(stats.ratingStats.fide!.min).toBe(2300);
    expect(stats.ratingStats.fide!.max).toBe(2830);
    expect(stats.ratingStats.fide!.average).toBeCloseTo(2594, 0);
  });

  it("computes national rating stats", () => {
    expect(stats.ratingStats.national).not.toBeNull();
    expect(stats.ratingStats.national!.min).toBe(1800);
    expect(stats.ratingStats.national!.max).toBe(2850);
  });

  it("produces rating distribution buckets", () => {
    expect(stats.ratingDistribution.length).toBeGreaterThan(0);
    const bucket2800 = stats.ratingDistribution.find((b) => b.bucket === "2800+");
    expect(bucket2800?.count).toBe(1);
  });

  it("produces federation breakdown", () => {
    const ger = stats.federationBreakdown.find((f) => f.federation === "GER");
    expect(ger?.count).toBe(2);
  });

  it("produces title distribution", () => {
    const gm = stats.titleDistribution.find((t) => t.title === "GM");
    expect(gm?.count).toBe(2);
    const untitled = stats.titleDistribution.find((t) => t.title === "Untitled");
    expect(untitled?.count).toBe(1);
  });

  it("returns null FIDE stats when no players have FIDE rating", () => {
    const noFide: StatisticsPlayer[] = [
      { title: null, ratingInternational: 0, ratingNational: 1500, federation: "GER", sex: "m", active: true },
    ];
    const s = buildStatistics(noFide);
    expect(s.ratingStats.fide).toBeNull();
  });

  // The median branch (even vs. odd count) had no assertion anywhere in this
  // file — a mutant swapping `mid`/`mid - 1`, or one that always took the
  // odd-count branch, would have survived every existing test.
  it("computes the FIDE median as the average of the two middle values for an EVEN count", () => {
    // fideRatings (ratingInternational > 0, all players): 2830, 2796, 2450, 2300 -> 4 values.
    // sorted: 2300, 2450, 2796, 2830 -> median = (2450 + 2796) / 2 = 2623
    expect(stats.ratingStats.fide!.median).toBe(2623);
  });

  it("computes the median as the exact middle value for an ODD count", () => {
    const odd: StatisticsPlayer[] = [
      { title: null, ratingInternational: 2000, ratingNational: 0, federation: null, sex: null, active: true },
      { title: null, ratingInternational: 2200, ratingNational: 0, federation: null, sex: null, active: true },
      { title: null, ratingInternational: 1800, ratingNational: 0, federation: null, sex: null, active: true },
    ];
    const s = buildStatistics(odd);
    // sorted: 1800, 2000, 2200 -> middle element is 2000, not an average.
    expect(s.ratingStats.fide!.median).toBe(2000);
  });

  it("returns an all-zero/empty-shaped result for zero players (no crash)", () => {
    const s = buildStatistics([]);
    expect(s.playerCounts).toEqual({
      total: 0,
      active: 0,
      titled: 0,
      ratedFide: 0,
      ratedNational: 0,
      unrated: 0,
      male: 0,
      female: 0,
    });
    expect(s.ratingStats.fide).toBeNull();
    expect(s.ratingStats.national).toBeNull();
    expect(s.ratingDistribution).toEqual([]);
    expect(s.federationBreakdown).toEqual([]);
    expect(s.titleDistribution).toEqual([]);
  });

  it("counts a player as unrated only when BOTH international and national ratings are 0", () => {
    const mixed: StatisticsPlayer[] = [
      // Has a national rating -> not unrated, even with no FIDE rating.
      { title: null, ratingInternational: 0, ratingNational: 1500, federation: null, sex: null, active: true },
      // Has neither -> unrated.
      { title: null, ratingInternational: 0, ratingNational: 0, federation: null, sex: null, active: true },
    ];
    const s = buildStatistics(mixed);
    expect(s.playerCounts.unrated).toBe(1);
  });

  it("buckets a rating exactly at a boundary into the lower bucket (inclusive max)", () => {
    const boundary: StatisticsPlayer[] = [
      { title: null, ratingInternational: 1199, ratingNational: 0, federation: null, sex: null, active: true },
      { title: null, ratingInternational: 1200, ratingNational: 0, federation: null, sex: null, active: true },
    ];
    const s = buildStatistics(boundary);
    expect(s.ratingDistribution.find((b) => b.bucket === "<1200")?.count).toBe(1);
    expect(s.ratingDistribution.find((b) => b.bucket === "1200-1399")?.count).toBe(1);
  });
});
