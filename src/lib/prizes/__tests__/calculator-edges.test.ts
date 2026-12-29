import { describe, test, expect } from "vitest";
import { calculatePrizes, type PrizeInput, type StandingEntry } from "../calculator";

// Edge coverage for calculatePrizes. All tie groups here are tied on BOTH
// rank and score; pooling pins use EQUAL_SPLIT.
describe("calculatePrizes — edges", () => {
  const prizes: PrizeInput[] = [
    { place: 1, amount: 500 },
    { place: 2, amount: 300 },
    { place: 3, amount: 200 },
  ];

  test("empty standings returns empty array", () => {
    expect(calculatePrizes([], prizes, "HORT")).toEqual([]);
    expect(calculatePrizes([], prizes, "NO_SPLIT")).toEqual([]);
  });

  test("prizes given out of order are sorted by place before assignment", () => {
    const shuffled: PrizeInput[] = [
      { place: 3, amount: 200 },
      { place: 1, amount: 500 },
      { place: 2, amount: 300 },
    ];
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 3, score: 5 },
    ];
    expect(calculatePrizes(standings, shuffled, "NO_SPLIT")).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 300 },
      { playerId: "c", place: 3, amount: 200 },
    ]);
    // Split path sorts too: no ties → identical outcome.
    expect(calculatePrizes(standings, shuffled, "EQUAL_SPLIT")).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 300 },
      { playerId: "c", place: 3, amount: 200 },
    ]);
  });

  test("NO_SPLIT with fewer players than prizes pays only the players present", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
    ];
    expect(calculatePrizes(standings, prizes, "NO_SPLIT")).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 300 },
    ]);
  });

  test("two consecutive tie groups pool independently (place reported as the shared rank)", () => {
    // Group 1: a+b tied for 1st (pool 500+300 = 800 → 400 each).
    // Group 2: c+d tied for 3rd — only ONE prize (place 3) remains, so the
    // pool is 200 → 100 each. Both entries report place 3 (their rank).
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 1, score: 7 },
      { playerId: "c", rank: 3, score: 5 },
      { playerId: "d", rank: 3, score: 5 },
    ];
    expect(calculatePrizes(standings, prizes, "EQUAL_SPLIT")).toEqual([
      { playerId: "a", place: 1, amount: 400 },
      { playerId: "b", place: 1, amount: 400 },
      { playerId: "c", place: 3, amount: 100 },
      { playerId: "d", place: 3, amount: 100 },
    ]);
  });

  test("tie group larger than the remaining prizes splits what is left among all tied players", () => {
    const onePrize: PrizeInput[] = [{ place: 1, amount: 500 }];
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 1, score: 7 },
      { playerId: "c", rank: 1, score: 7 },
    ];
    const result = calculatePrizes(standings, onePrize, "EQUAL_SPLIT");
    expect(result.map((r) => r.amount)).toEqual([166.67, 166.67, 166.66]);
  });

  // The shares are rounded down to the cent and the cents left over go one
  // each to the higher-placed players first: the sum paid equals the pool.
  describe("rounding conserves the pool", () => {
    test("1000 / 3 → 333.34, 333.33, 333.33: 1000.00 paid", () => {
      const standings: StandingEntry[] = [
        { playerId: "a", rank: 1, score: 7 },
        { playerId: "b", rank: 1, score: 7 },
        { playerId: "c", rank: 1, score: 7 },
      ];
      const twoPrizes: PrizeInput[] = [
        { place: 1, amount: 500 },
        { place: 2, amount: 500 },
      ];
      const result = calculatePrizes(standings, twoPrizes, "EQUAL_SPLIT");
      expect(result.map((r) => r.amount)).toEqual([333.34, 333.33, 333.33]);
      const paid = result.reduce((s, r) => s + r.amount, 0);
      expect(Math.round(paid * 100)).toBe(100000);
    });

    test("500 / 3 → 166.67, 166.67, 166.66: 500.00 paid", () => {
      const standings: StandingEntry[] = [
        { playerId: "a", rank: 1, score: 7 },
        { playerId: "b", rank: 1, score: 7 },
        { playerId: "c", rank: 1, score: 7 },
      ];
      const result = calculatePrizes(
        standings,
        [{ place: 1, amount: 500 }],
        "EQUAL_SPLIT",
      );
      const paid = result.reduce((s, r) => s + r.amount, 0);
      expect(Math.round(paid * 100)).toBe(50000);
    });
  });
});
