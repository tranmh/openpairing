// Edge/mutation pins for computeEloChange / computeEloHistory that no
// existing test covered (audit batch 11):
//   - negative kFactor falls back to DEFAULT_K (the `kFactor > 0` guard)
//   - negative opponent ratings are excluded like 0 (the `> 0` filter)
//   - rounding of K·(W−We) is Math.round, pinned on a non-integer product
//   - history groups games missing roundNumber under round 0
//   - history with several games in one round (team events feed BoardPairing
//     rows) yields ONE row whose snapshot accumulates all of them and whose
//     `game` is the first game of that round

import { describe, it, expect } from "vitest";
import {
  computeEloChange,
  computeEloHistory,
  DEFAULT_K,
  type EloGame,
} from "../elo-change";

const g = (
  opponentRating: number,
  score: number,
  roundNumber?: number,
): EloGame => ({ opponentRating, score, isForfeit: false, isBye: false, roundNumber });

describe("computeEloChange — guard boundaries", () => {
  it("negative kFactor falls back to DEFAULT_K", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: -10,
      games: [g(2000, 1)],
    });
    expect(snap.K).toBe(DEFAULT_K);
    expect(snap.delta).toBe(10); // 20 · (1 − 0.5)
  });

  it("negative opponent ratings are excluded like unrated (0)", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(-5, 1), g(2000, 0.5)],
    });
    expect(snap.gamesCounted).toBe(1);
    expect(snap.delta).toBe(0);
  });

  it("negative ratingOld → insufficient (same branch as 0)", () => {
    const snap = computeEloChange({
      ratingOld: -1,
      kFactor: 20,
      games: [g(2000, 1)],
    });
    expect(snap.insufficient).toBe(true);
    expect(snap.ratingNew).toBe(-1);
  });

  it("pins Math.round on a fractional K·(W−We): 20·0.38 = 7.6 → 8, not 7", () => {
    const snap = computeEloChange({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(1916, 1)],
    });
    // Table 8.1a, dp 84–91 → 0.62 → ΔR = round(20 · 0.38) = round(7.6) = 8.
    expect(snap.We).toBeCloseTo(0.62, 6);
    expect(snap.deltaRaw).toBeCloseTo(7.6, 6);
    expect(snap.delta).toBe(8);
    expect(snap.ratingNew).toBe(2008);
  });
});

describe("computeEloHistory — round grouping", () => {
  it("games without a roundNumber group under round 0, before round 1", () => {
    const rows = computeEloHistory({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2000, 1, 1), g(2000, 1)],
    });
    expect(rows.map((r) => r.roundNumber)).toEqual([0, 1]);
    // Round 0 row sees only the round-less game: +10.
    expect(rows[0].snapshot?.delta).toBe(10);
    // Round 1 row is cumulative over both: W=2, We=1 → +20.
    expect(rows[1].snapshot?.delta).toBe(20);
  });

  it("several games in one round yield ONE cumulative row; `game` is the first of that round", () => {
    const rows = computeEloHistory({
      ratingOld: 2000,
      kFactor: 20,
      games: [g(2100, 1, 1), g(1900, 1, 1), g(2000, 0.5, 2)],
    });
    expect(rows.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(rows[0].snapshot?.gamesCounted).toBe(2);
    expect(rows[0].game?.opponentRating).toBe(2100);
    expect(rows[1].snapshot?.gamesCounted).toBe(3);
  });

  it("byes/forfeit-only rounds produce a row with the excluded game attached and an unchanged snapshot", () => {
    const rows = computeEloHistory({
      ratingOld: 2000,
      kFactor: 20,
      games: [
        g(2000, 1, 1),
        { ...g(0, 1, 2), isBye: true },
      ],
    });
    expect(rows).toHaveLength(2);
    // Round 2 snapshot is cumulative over evaluable games only → same as round 1.
    expect(rows[1].snapshot?.gamesCounted).toBe(1);
    expect(rows[1].snapshot?.delta).toBe(rows[0].snapshot?.delta);
    // The bye game is still surfaced for the tooltip.
    expect(rows[1].game?.isBye).toBe(true);
  });
});
