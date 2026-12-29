// Cap-behavior matrix for developmentCoefficient().
//
// The development-coefficient ceiling depends on the player's DWZ index and
// whether the braking term (SBr) is active:
//
//   SBr === 0 (no braking):
//     established player (rating>0) + index 0/null  → E ≤ 30  (FIX)
//     index 1..5 provided                            → E ≤ 5×index (new player)
//     index > 5                                      → E ≤ 30
//   SBr  >  0 (braking, rating<1300 & W<We):          → E ≤ 150
//
// The first row is the bug fix: a rated player whose index wasn't imported is
// experienced, not brand-new, and must NOT be throttled to E≤5.

import { describe, expect, it } from "vitest";
import { developmentCoefficient } from "../formulas";

describe("developmentCoefficient cap matrix", () => {
  describe("SBr=0, established player (rating>0) with unknown index", () => {
    it("indexOld=0 → experienced cap E≤30 (not 5)", () => {
      const E = developmentCoefficient({
        rating: 2000,
        age: 30,
        indexOld: 0,
        W: 5,
        We: 5,
      });
      // E0 = 2^4 + 15 = 31 → capped to 30, NOT 5.
      expect(E).toBe(30);
    });

    it("indexOld=-1 (treated as unknown) → E≤30", () => {
      const E = developmentCoefficient({
        rating: 2000,
        age: 30,
        indexOld: -1,
        W: 5,
        We: 5,
      });
      expect(E).toBe(30);
    });

    it("high-rated player with unknown index is still capped at 30", () => {
      // 2700 → E0 = 2.7^4 + 15 = 68.14; unknown index ⇒ experienced cap 30.
      const E = developmentCoefficient({
        rating: 2700,
        age: 40,
        indexOld: 0,
        W: 5,
        We: 5,
      });
      expect(E).toBe(30);
    });

    it("low-E0 player with unknown index is unaffected (cap doesn't lower E)", () => {
      // 1400, age 30 → E0 = 1.4^4 + 15 = 18.84 → 19; cap 30 doesn't bind.
      const E = developmentCoefficient({
        rating: 1400,
        age: 30,
        indexOld: 0,
        W: 4,
        We: 3,
      });
      expect(E).toBe(19);
    });
  });

  describe("SBr=0, genuine new player with a real small index 1..5 (unchanged)", () => {
    it.each([
      [1, 5],
      [2, 10],
      [3, 15],
      [4, 20],
      [5, 25],
    ])("index=%d → E ≤ 5×index = %d", (idx, expected) => {
      // 2700 → E0 ≈ 68 so the 5×index cap always binds for these.
      const E = developmentCoefficient({
        rating: 2700,
        age: 40,
        indexOld: idx,
        W: 5,
        We: 5,
      });
      expect(E).toBe(expected);
    });
  });

  describe("SBr=0, index>5 → E≤30 (unchanged)", () => {
    it("index=100 high rating → 30", () => {
      const E = developmentCoefficient({
        rating: 2700,
        age: 40,
        indexOld: 100,
        W: 5,
        We: 5,
      });
      expect(E).toBe(30);
    });
  });

  describe("SBr>0 braking branch → E≤150 (unchanged)", () => {
    it("rating<1300, W<We, unknown index still gets braking cap 150", () => {
      // 800 → E0 = 0.8^4 + 15 = 15.41; SBr = e^(500/150)-1 ≈ 27.11 → E ≈ 43.
      // Cap is 150 (not 30, not 5) regardless of index.
      const E = developmentCoefficient({
        rating: 800,
        age: 30,
        indexOld: 0,
        W: 0,
        We: 5,
      });
      expect(E).toBeGreaterThan(30);
      expect(E).toBeLessThanOrEqual(150);
    });

    it("braking cap binds at 150 for an extreme low rating", () => {
      // 400 → SBr = e^(900/150)-1 = e^6-1 ≈ 402 → E clamps to 150.
      const E = developmentCoefficient({
        rating: 400,
        age: 30,
        indexOld: 50,
        W: 0,
        We: 5,
      });
      expect(E).toBe(150);
    });
  });

  describe("boundary: index 5 vs 6", () => {
    it("index=5 → E ≤ 25 (5×index)", () => {
      const E = developmentCoefficient({
        rating: 2700,
        age: 40,
        indexOld: 5,
        W: 5,
        We: 5,
      });
      expect(E).toBe(25);
    });

    it("index=6 → E ≤ 30 (experienced)", () => {
      const E = developmentCoefficient({
        rating: 2700,
        age: 40,
        indexOld: 6,
        W: 5,
        We: 5,
      });
      expect(E).toBe(30);
    });
  });

  describe("floor E≥5 preserved across all branches", () => {
    it("tiny E0 still floors at 5 even with unknown index", () => {
      const E = developmentCoefficient({
        rating: 500,
        age: 10,
        indexOld: 0,
        W: 0,
        We: 0,
      });
      expect(E).toBe(5);
    });
  });
});

describe("computeDwzSnapshot: established player, unknown index, bounded delta", () => {
  it("produces a bounded delta over n games when index is missing", async () => {
    const { computeDwzSnapshot } = await import("../calculator");
    const games = Array.from({ length: 7 }, (_, i) => ({
      roundNumber: i + 1,
      opponentRating: 2100,
      score: 1, // sweep 7 games vs equal-ish opponents
      isForfeit: false,
      isBye: false,
    }));
    const snap = computeDwzSnapshot({
      ratingOld: 2056,
      age: null,
      indexOld: 0,
      games,
    });
    // 7 wins is a strong result, but E=30 keeps the per-tournament swing sane.
    expect(snap.E).toBe(30);
    expect(snap.delta).toBeGreaterThan(0);
    expect(snap.delta).toBeLessThan(150);
  });
});
