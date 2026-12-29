/// <reference types="vitest/globals" />
import { calculatePrizes, type PrizeInput, type StandingEntry } from "../calculator";

describe("calculatePrizes", () => {
  const prizes: PrizeInput[] = [
    { place: 1, amount: 500 },
    { place: 2, amount: 300 },
    { place: 3, amount: 200 },
  ];

  test("no ties — each place gets its prize", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 3, score: 5 },
      { playerId: "d", rank: 4, score: 4 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 300 },
      { playerId: "c", place: 3, amount: 200 },
    ]);
  });

  test("HORT — tied players split pooled prizes equally", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 2, score: 6 },
      { playerId: "d", rank: 4, score: 4 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 250 },
      { playerId: "c", place: 2, amount: 250 },
    ]);
  });

  test("HORT — three-way tie for first", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 1, score: 7 },
      { playerId: "c", rank: 1, score: 7 },
      { playerId: "d", rank: 4, score: 4 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    // (500 + 300 + 200) / 3 = 333.33 1/3: the cent left over goes to the
    // first player, so the three shares add up to the 1000 of the prizes.
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 333.34 },
      { playerId: "b", place: 1, amount: 333.33 },
      { playerId: "c", place: 1, amount: 333.33 },
    ]);
  });

  test("NO_SPLIT — tied players get prize by standings order", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 2, score: 6 },
      { playerId: "d", rank: 4, score: 4 },
    ];
    const result = calculatePrizes(standings, prizes, "NO_SPLIT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 300 },
      { playerId: "c", place: 3, amount: 200 },
    ]);
  });

  test("EQUAL_SPLIT — a full tie: same as HORT", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 2, score: 6 },
    ];
    const result = calculatePrizes(standings, prizes, "EQUAL_SPLIT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 },
      { playerId: "b", place: 2, amount: 250 },
      { playerId: "c", place: 2, amount: 250 },
    ]);
  });

  test("no prizes configured — returns empty array", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
    ];
    const result = calculatePrizes(standings, [], "HORT");
    expect(result).toEqual([]);
  });

  test("more prizes than players — extra prizes ignored", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 },
    ]);
  });
});
