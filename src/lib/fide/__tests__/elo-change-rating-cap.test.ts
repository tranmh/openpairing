// RISK-017 (resolved) — computeEloChange applies the FIDE 400-point
// rating-difference cap.
//
// FIDE Rating Regulations (handbook.fide.com/chapter/B022024, fetched
// 2026-07-07), Art. 8.3.1: "A difference in rating of more than 400 points
// shall be counted for rating purposes as though it were a difference of 400
// points" (for players rated below 2650; uncapped for 2650+ since Oct 2025).
//
// The module now computes We per game from Table 8.1a with the difference
// clamped to ±400 (see `expectedScoreB02`), so a capped difference reads the
// dp 398–421 table row: 0.90 for the higher-rated side, 0.10 for the lower.
// The 2650+ exemption is keyed on the rating of the player being rated and is
// pinned in elo-change-b02-exact.test.ts.

import { describe, it, expect } from "vitest";
import { computeEloChange, type EloGame } from "../elo-change";

const g = (opponentRating: number, score: number): EloGame => ({
  opponentRating,
  score,
  isForfeit: false,
  isBye: false,
});

describe("computeEloChange — FIDE 400-point cap", () => {
  it("2300 beating five 1500s → +8 with the capped difference (Table 8.1.2: We = 0.92/game)", () => {
    const snap = computeEloChange({
      ratingOld: 2300,
      kFactor: 20,
      games: Array.from({ length: 5 }, () => g(1500, 1)),
    });
    // Capped dp = 400 → table row 392–411 → We = 0.92 per game.
    // ΔR = round(20 · 5 · (1 − 0.92)) = round(8.0) = 8.
    expect(snap.We).toBeCloseTo(4.6, 6);
    expect(snap.delta).toBe(8);
  });

  it("2000 losing to a 2800 → −2 with the capped difference", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2800, 0)],
    });
    // Capped dp = −400 → We = 1 − 0.92 = 0.08 → round(20 · (0 − 0.08)) = round(−1.6) = −2.
    expect(snap.We).toBeCloseTo(0.08, 6);
    expect(snap.delta).toBe(-2);
  });

  it("guard: differences within ±400 are unaffected by the cap", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2400, 1), g(1600, 0)],
    });
    // dp = ±400 (table row 398–421): We = 0.10 + 0.90 = 1.0 exactly.
    expect(snap.We).toBeCloseTo(1.0, 6);
    // W = 1 → ΔR = round(20 · 0) = 0.
    expect(snap.delta).toBe(0);
  });
});
