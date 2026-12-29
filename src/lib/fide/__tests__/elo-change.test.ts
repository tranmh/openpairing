import { describe, it, expect } from "vitest";
import {
  computeEloChange,
  computeEloHistory,
  DEFAULT_K,
  type EloGame,
} from "../elo-change";

// FIDE Elo rating change per B.02: ΔR = round(K · Σ(W − We)), We per game
// from Table 8.1a, W/We on the normalized 1/0.5/0 chess scale, over
// FIDE-rated opponents only. Exact-calculation pins (400-point rule, table
// values, deriveKFactor) live in elo-change-b02-exact.test.ts.

const g = (opponentRating: number, score: number): EloGame => ({
  opponentRating,
  score,
  isForfeit: false,
  isBye: false,
});

describe("computeEloChange", () => {
  it("2.5/4 vs 2000-rated field → +K·0.5 (K=20 → +10)", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2000, 1), g(2000, 1), g(2000, 0.5), g(2000, 0)],
    });
    expect(snap.W).toBe(2.5);
    expect(snap.We).toBeCloseTo(2.0, 6);
    expect(snap.K).toBe(20);
    expect(snap.delta).toBe(10);
    expect(snap.ratingNew).toBe(2010);
    expect(snap.gamesCounted).toBe(4);
    expect(snap.insufficient).toBe(false);
  });

  it("respects the player's K-factor (10 / 40)", () => {
    const games = [g(2000, 1), g(2000, 1), g(2000, 0.5), g(2000, 0)];
    expect(computeEloChange({ ratingOld: 2000, kFactor: 10, games }).delta).toBe(5);
    expect(computeEloChange({ ratingOld: 2000, kFactor: 40, games }).delta).toBe(20);
  });

  it("falls back to DEFAULT_K when kFactor is null or 0", () => {
    const games = [g(2000, 1), g(2000, 0)];
    expect(computeEloChange({ ratingOld: 2000, kFactor: null, games }).K).toBe(DEFAULT_K);
    expect(computeEloChange({ ratingOld: 2000, kFactor: 0, games }).K).toBe(DEFAULT_K);
  });

  it("excludes FIDE-unrated opponents (rating <= 0)", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2000, 1), g(0, 1), g(2000, 0)],
    });
    expect(snap.gamesCounted).toBe(2);
    expect(snap.W).toBe(1);
    expect(snap.We).toBeCloseTo(1.0, 6);
    expect(snap.delta).toBe(0);
  });

  it("excludes forfeits and byes", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [
        g(2000, 1),
        { ...g(2000, 1), isForfeit: true },
        { ...g(2000, 1), isBye: true },
      ],
    });
    expect(snap.gamesCounted).toBe(1);
  });

  it("100% score: ΔR = K·(n − We), no cap", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2200, 1), g(2200, 1)],
    });
    // We for two games vs 2200 from 2000 = 2 · 0.24 (Table 8.1a, dp 198–207
    // → 0.76 for the higher-rated side) = 0.48; W = 2 → ΔR = round(30.4) = 30.
    expect(snap.W).toBe(2);
    expect(snap.We).toBeCloseTo(0.48, 6);
    expect(snap.delta).toBe(Math.round(20 * (2 - snap.We)));
    expect(snap.delta).toBeGreaterThan(0);
  });

  it("0% score: negative ΔR, no cap", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(1800, 0), g(1800, 0)],
    });
    expect(snap.W).toBe(0);
    expect(snap.delta).toBeLessThan(0);
  });

  it("zero evaluable games → insufficient, no change", () => {
    const snap = computeEloChange({ ratingOld: 2000, kFactor: 20, games: [] });
    expect(snap.insufficient).toBe(true);
    expect(snap.ratingNew).toBe(2000);
    expect(snap.delta).toBe(0);
  });

  it("player without a FIDE Elo (ratingOld <= 0) → insufficient", () => {
    const snap = computeEloChange({
      ratingOld: 0,
      kFactor: 20,
      games: [g(2000, 1), g(2000, 1)],
    });
    expect(snap.insufficient).toBe(true);
  });
});

describe("computeEloHistory", () => {
  const gr = (opponentRating: number, score: number, roundNumber: number): EloGame => ({
    opponentRating,
    score,
    isForfeit: false,
    isBye: false,
    roundNumber,
  });

  it("produces one cumulative row per round", () => {
    const rows = computeEloHistory({
      ratingOld: 2000,
      kFactor: 20,
      games: [gr(2000, 1, 1), gr(2000, 0, 2), gr(2000, 0.5, 3)],
    });
    expect(rows.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    // Round 1: W=1, We=0.5 → +10 → 2010.
    expect(rows[0].snapshot?.ratingNew).toBe(2010);
    // Round 2 cumulative: W=1, We=1.0 → 0 → 2000.
    expect(rows[1].snapshot?.ratingNew).toBe(2000);
    // Round 3 cumulative: W=1.5, We=1.5 → 0 → 2000.
    expect(rows[2].snapshot?.ratingNew).toBe(2000);
  });

  it("FIDE-unrated player → all snapshots null", () => {
    const rows = computeEloHistory({
      ratingOld: 0,
      kFactor: 20,
      games: [gr(2000, 1, 1), gr(2000, 1, 2)],
    });
    expect(rows.every((r) => r.snapshot === null)).toBe(true);
  });
});
