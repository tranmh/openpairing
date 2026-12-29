import { describe, it, expect } from "vitest";
import { calculatePrizes, type PrizeInput, type StandingEntry } from "../calculator";

/**
 * RISK-014 (fixed) — EQUAL_SPLIT pools the prizes of POINT-EQUAL players
 * ("Preisgelder werden bei Punktgleichheit geteilt"), not only of players
 * sharing a rank (which the standings feed gives only on full tiebreak
 * equality — EQUAL_SPLIT would otherwise degrade to NO_SPLIT).
 */
describe("RISK-014: EQUAL_SPLIT pools prizes of point-equal players", () => {
  const prizes: PrizeInput[] = [
    { place: 1, amount: 500 },
    { place: 2, amount: 300 },
    { place: 3, amount: 200 },
  ];

  it("players on equal points but distinct tiebreak ranks share their prizes", () => {
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 }, // 6 points, better Buchholz
      { playerId: "c", rank: 3, score: 6 }, // 6 points, worse Buchholz
    ];
    const result = calculatePrizes(standings, prizes, "EQUAL_SPLIT");
    // Pool places 2+3 (300 + 200 = 500), split equally → 250 each.
    expect(result.find((r) => r.playerId === "b")?.amount).toBe(250);
    expect(result.find((r) => r.playerId === "c")?.amount).toBe(250);
  });
});
