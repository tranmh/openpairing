import { describe, it, expect } from "vitest";
import { calculatePrizes, type PrizeInput, type StandingEntry } from "../calculator";

/**
 * RISK-013 (fixed) — the "HORT" split method implements the Hort system
 * (GM Vlastimil Hort; de.wikipedia.org/wiki/Hort-System, also the
 * Hort-Rechner in SwissChess, swiss-chess.de/manual_dt/html_htxhortrechner.html):
 *   1. Every player in the money ranks receives 50% of the prize assigned
 *      to the place their tiebreak ranking earned them.
 *   2. The remaining 50% of all prizes touched by a group of POINT-EQUAL
 *      ("punktgleich") players is pooled and split equally among them.
 *   A player who is point-equal with nobody thus receives 100% of their
 *   place's prize. Players tied on points AND every tiebreak (shared rank)
 *   share their place-halves too.
 */
describe("RISK-013: HORT pays 50% by place + 50% pooled among point-equal players", () => {
  const prizes: PrizeInput[] = [
    { place: 1, amount: 500 },
    { place: 2, amount: 300 },
    { place: 3, amount: 200 },
  ];

  it("two players tied on points sharing places 2+3 (Hort: 275/225, not 250/250)", () => {
    // b and c are point-equal; the tiebreak puts b ahead (rank 2 vs 3).
    // Hort: b gets 50% of the place-2 prize (150), c gets 50% of the
    // place-3 prize (100); the pot (300+200)/2 = 250 is split equally
    // (125 each) → b = 275, c = 225. Money is conserved: 500 total.
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 3, score: 6 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 500 }, // point-equal with nobody → 100%
      { playerId: "b", place: 2, amount: 275 },
      { playerId: "c", place: 3, amount: 225 },
    ]);
  });

  it("players tied on points and every tiebreak (shared rank) share equally", () => {
    // No tiebreak separates b and c: their place-halves (150 + 100) are
    // averaged too → 125 + 125 = 250 each.
    const standings: StandingEntry[] = [
      { playerId: "a", rank: 1, score: 7 },
      { playerId: "b", rank: 2, score: 6 },
      { playerId: "c", rank: 2, score: 6 },
    ];
    const result = calculatePrizes(standings, prizes, "HORT");
    expect(result.find((r) => r.playerId === "b")?.amount).toBe(250);
    expect(result.find((r) => r.playerId === "c")?.amount).toBe(250);
  });
});
