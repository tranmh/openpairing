// Exact B.02 calculation pins (docs/plans/fide-endorsement.md, Workstream C).
//
// Every expected value below is hand-worked strictly from the Table 8.1a
// transcription in src/lib/fide/fide-tables.ts (itself conformance-tested
// against the FIDE handbook), the 400-point rule (Art. 8.3.1, 2650+ exempt),
// and the sum-then-round-once rule (Art. 8.5).
//
// Real fixtures from the FIDE online rating calculator live in
// fixtures/real/fide-calculator/ and are exercised by
// fide-calculator-fixtures.test.ts (downloaded 2026-07-29). This file pins
// the arithmetic only — note some pins below sit inside the known
// FIDE_TABLE transcription drift (RISK-016, fide-tables-conformance.test.ts)
// and re-derive with the triaged table fix.

import { describe, it, expect } from "vitest";
import {
  computeEloChange,
  deriveKFactor,
  expectedScoreB02,
  DEFAULT_K,
  type EloGame,
} from "../elo-change";

const g = (
  opponentRating: number,
  score: number,
  extra: Partial<EloGame> = {},
): EloGame => ({
  opponentRating,
  score,
  isForfeit: false,
  isBye: false,
  ...extra,
});

describe("expectedScoreB02 — Table 8.1a with the 400-point rule", () => {
  it("equal ratings → 0.50 (table row 0–3)", () => {
    expect(expectedScoreB02(2000, 2000)).toBe(0.5);
  });

  it("reads the discrete table, not the logistic curve (dp 100 → 0.64, not 0.6401…)", () => {
    // Table 8.1a row 99–106 → 0.64 exactly.
    expect(expectedScoreB02(2100, 2000)).toBe(0.64);
    expect(expectedScoreB02(2000, 2100)).toBe(0.36);
  });

  it("dp > 400 is capped at 400 for players below 2650 (row 392–411 → 0.92)", () => {
    expect(expectedScoreB02(2300, 1500)).toBe(0.92);
    expect(expectedScoreB02(1500, 2300)).toBeCloseTo(0.08, 10);
  });

  it("no cap for players rated 2650+ (Art. 8.3.1, since Oct 2025)", () => {
    // dp = 700 uncapped → table row 620–735 → 0.99.
    expect(expectedScoreB02(2700, 2000)).toBe(0.99);
    // The exemption keys on the player being rated: a 2000 facing the 2700
    // still caps at −400 → 0.08.
    expect(expectedScoreB02(2000, 2700)).toBeCloseTo(0.08, 10);
  });
});

describe("computeEloChange — exact B.02 hand-worked examples", () => {
  it("a draw at equal ratings changes nothing (We = 0.50)", () => {
    const snap = computeEloChange({
      ratingOld: 1800,
      kFactor: 20,
      games: [g(1800, 0.5)],
    });
    expect(snap.We).toBe(0.5);
    expect(snap.deltaRaw).toBe(0);
    expect(snap.delta).toBe(0);
    expect(snap.ratingNew).toBe(1800);
  });

  it("K scales the same table sum: K=10 / 20 / 40 on one win vs +84 (We = 0.38)", () => {
    // Player 2000 vs 2084: dp = −84 (row 84–91) → We = 1 − 0.62 = 0.38.
    // Σ(W − We) = 0.62 → ΔR = K · 0.62.
    const games = [g(2084, 1)];
    const k10 = computeEloChange({ ratingOld: 2000, kFactor: 10, games });
    const k20 = computeEloChange({ ratingOld: 2000, kFactor: 20, games });
    const k40 = computeEloChange({ ratingOld: 2000, kFactor: 40, games });
    expect(k10.deltaRaw).toBeCloseTo(6.2, 6);
    expect(k10.delta).toBe(6);
    expect(k20.deltaRaw).toBeCloseTo(12.4, 6);
    expect(k20.delta).toBe(12);
    expect(k40.deltaRaw).toBeCloseTo(24.8, 6);
    expect(k40.delta).toBe(25);
  });

  it("sums fractions across games and rounds ONCE (per-game rounding would differ)", () => {
    // Two wins vs +50 (dp −50, row 47–53 → We = 0.43): per game K·(W−We) =
    // 20 · 0.57 = 11.4. Per-game rounding would give 11 + 11 = 22; B.02 sums
    // first: round(22.8) = 23.
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2050, 1), g(2050, 1)],
    });
    expect(snap.deltaRaw).toBeCloseTo(22.8, 6);
    expect(snap.delta).toBe(23);
  });

  it("byes and forfeits never enter W/We", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [
        g(2000, 0.5),
        g(2100, 1, { isForfeit: true }),
        g(0, 1, { isBye: true }),
        g(0, 0.5, { isBye: true }),
      ],
    });
    expect(snap.gamesCounted).toBe(1);
    expect(snap.W).toBe(0.5);
    expect(snap.We).toBe(0.5);
    expect(snap.delta).toBe(0);
  });

  it("full small tournament: 2.5/4 for a 1985 (K=20) → +2 (ΔR raw 1.8)", () => {
    // Hand-worked from Table 8.1a (player 1985):
    //  R1 vs 2100, draw: dp −115 (row 114–121 → 0.66) → We = 0.34
    //  R2 vs 1850, win:  dp  135 (row 130–137)        → We = 0.68
    //  R3 vs 2000, loss: dp  −15 (row 11–17 → 0.52)   → We = 0.48
    //  R4 vs 1600, win:  dp  385 (row 375–391)        → We = 0.91
    // W = 2.5, ΣWe = 2.41 → ΔR = 20 · 0.09 = 1.8 → round → +2.
    const snap = computeEloChange({
      ratingOld: 1985,
      kFactor: 20,
      games: [
        g(2100, 0.5, { roundNumber: 1 }),
        g(1850, 1, { roundNumber: 2 }),
        g(2000, 0, { roundNumber: 3 }),
        g(1600, 1, { roundNumber: 4 }),
      ],
    });
    expect(snap.gamesCounted).toBe(4);
    expect(snap.W).toBe(2.5);
    expect(snap.We).toBeCloseTo(2.41, 6);
    expect(snap.deltaRaw).toBeCloseTo(1.8, 6);
    expect(snap.delta).toBe(2);
    expect(snap.ratingNew).toBe(1987);
  });

  it("2650+ player: uncapped We on a huge difference (2700, K=10, beats a 2000 → ±0)", () => {
    const snap = computeEloChange({
      ratingOld: 2700,
      kFactor: 10,
      games: [g(2000, 1)],
    });
    // Uncapped dp 700 → We = 0.99 → ΔR = round(10 · 0.01) = 0.
    // (A capped calculation would give We = 0.92 → +1.)
    expect(snap.We).toBe(0.99);
    expect(snap.delta).toBe(0);
  });
});

describe("deriveKFactor — B.02 Art. 8.4 (opt-in)", () => {
  const asOf = new Date("2026-07-29");

  it("K=10 once a published rating ≥ 2400 was ever reached (sticky)", () => {
    expect(
      deriveKFactor({ currentRating: 2350, everReached2400: true }),
    ).toBe(10);
    expect(deriveKFactor({ currentRating: 2450 })).toBe(10);
  });

  it("K=10 beats the junior and new-player rules (a 2400+ junior is K=10)", () => {
    expect(
      deriveKFactor({
        currentRating: 2405,
        birthDate: new Date("2010-01-01"),
        gamesPlayed: 25,
        asOf,
      }),
    ).toBe(10);
  });

  it("K=40 for a new player (fewer than 30 rated games)", () => {
    expect(deriveKFactor({ currentRating: 2000, gamesPlayed: 12 })).toBe(40);
    expect(deriveKFactor({ currentRating: 2000, gamesPlayed: 30 })).toBe(20);
  });

  it("K=40 for juniors under 18 while rated below 2300", () => {
    const birthDate = new Date("2010-01-01"); // 16 as of 2026-07-29
    expect(deriveKFactor({ currentRating: 2200, birthDate, asOf })).toBe(40);
    // At 2300 the junior rule stops applying.
    expect(deriveKFactor({ currentRating: 2300, birthDate, asOf })).toBe(20);
    // 18th birthday reached → default K.
    expect(
      deriveKFactor({
        currentRating: 2200,
        birthDate: new Date("2008-07-29"),
        asOf,
      }),
    ).toBe(20);
    // Day before the 18th birthday → still a junior.
    expect(
      deriveKFactor({
        currentRating: 2200,
        birthDate: new Date("2008-07-30"),
        asOf,
      }),
    ).toBe(40);
  });

  it("K=20 by default (unknown history)", () => {
    expect(deriveKFactor({ currentRating: 2000 })).toBe(DEFAULT_K);
  });
});
