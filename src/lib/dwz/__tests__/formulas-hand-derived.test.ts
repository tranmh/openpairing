// Hand-derived full DWZ computations per DSB Wertungsordnung §3.5/§3.4 +
// Anhang 1.2, pinning exact end-to-end values (audit batch 07, H3/H4).
// Every constant below was derived by hand before running the code:
//
// Scenario A (youth, E floor + acceleration interplay):
//   R0=1200, age 15, index 4, 7 games vs 1200, W = 6 → We = 3.5.
//   E0 = 1.2^4 + 5 = 7.0736; fB = 1200/2000 = 0.6 → raw = 4.2442 → round 4
//   → floor E = 5 (the 5×index cap of 20 never binds). ΔR = 800·2.5/12 =
//   166.67 → Rn = round(1366.67) = 1367.
//
// Scenario B (braking):
//   R0=1000, age 40, index 30, 5 losses vs 1300. We = 5/(1+10^(300/400)) =
//   0.754899. E0 = 1^4 + 15 = 16; SBr = e^((1300−1000)/150) − 1 = e² − 1 =
//   6.38906 → raw = 22.389 → E = 22 (< 150 cap). ΔR = 800·(−0.754899)/27 =
//   −22.367 → Rn = round(977.633) = 978.
//
// performanceRating (§3.4 floor, exact values):
//   0/5 vs 1500: no interior solution → Ri = 1500 − 800 = 700 ≤ 800 →
//   Rn = 700 + 700/8 = 787.5 → 788.
//   5/5 vs 1500: Ri = 1500 + 800 = 2300 (> 800, no floor) → 2300.
//   0/5 vs 900:  Ri = 100 → Rn = 700 + 12.5 = 712.5 → 713.

import { describe, expect, it } from "vitest";
import { computeDwzSnapshot } from "../calculator";
import { performanceRating } from "../formulas";

describe("hand-derived §3.5 scenarios (exact end-to-end pins)", () => {
  it("scenario A: youth E-floor — 1200, age 15, idx 4, 6/7 vs 1200 → E=5, 1367", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1200,
      indexOld: 4,
      age: 15,
      games: [
        { opponentRating: 1200, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
        { opponentRating: 1200, score: 1, isForfeit: false, isBye: false, roundNumber: 2 },
        { opponentRating: 1200, score: 1, isForfeit: false, isBye: false, roundNumber: 3 },
        { opponentRating: 1200, score: 1, isForfeit: false, isBye: false, roundNumber: 4 },
        { opponentRating: 1200, score: 1, isForfeit: false, isBye: false, roundNumber: 5 },
        { opponentRating: 1200, score: 0.5, isForfeit: false, isBye: false, roundNumber: 6 },
        { opponentRating: 1200, score: 0.5, isForfeit: false, isBye: false, roundNumber: 7 },
      ],
    });
    expect(snap.E).toBe(5); // floor E >= 5 binds AFTER acceleration shrinks E0·fB to 4
    expect(snap.W).toBeCloseTo(6, 9);
    expect(snap.We).toBeCloseTo(3.5, 9);
    expect(snap.ratingNew).toBe(1367);
    expect(snap.delta).toBe(167);
    expect(snap.gamesCounted).toBe(7);
    expect(snap.indexNew).toBe(5); // 4 + 1 evaluation (the index counts tournaments, not games)
    expect(snap.isFirstDwz).toBe(false);
    expect(snap.insufficient).toBe(false);
  });

  it("scenario B: braking — 1000, age 40, idx 30, 0/5 vs 1300 → E=22, 978", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1000,
      indexOld: 30,
      age: 40,
      games: Array.from({ length: 5 }, (_, i) => ({
        opponentRating: 1300,
        score: 0,
        isForfeit: false,
        isBye: false,
        roundNumber: i + 1,
      })),
    });
    expect(snap.E).toBe(22); // 16 + (e² − 1) = 22.389 → 22, braking cap 150 unbound
    expect(snap.We).toBeCloseTo(0.754899, 5);
    expect(snap.ratingNew).toBe(978);
    expect(snap.delta).toBe(-22);
  });
});

describe("performanceRating — exact §3.4 pins (mutation probes on the ±800 and floor arithmetic)", () => {
  const games = (n: number, opponentRating: number, score: number) =>
    Array.from({ length: n }, () => ({ opponentRating, score }));

  it("0/5 vs 1500 → Ri pinned at avg−800=700, floored to 700+700/8 = 788", () => {
    expect(performanceRating(games(5, 1500, 0))).toBe(788);
  });

  it("5/5 vs 1500 → Ri pinned at avg+800=2300, no floor → 2300", () => {
    expect(performanceRating(games(5, 1500, 1))).toBe(2300);
  });

  it("0/5 vs 900 → Ri=100 → 700+12.5 = 712.5 → 713", () => {
    expect(performanceRating(games(5, 900, 0))).toBe(713);
  });

  it("mixed opponents: pins the average, not the first opponent", () => {
    // avg(1400, 1600) = 1500; all losses → same as 0/n vs 1500 → 788.
    const rp = performanceRating([
      { opponentRating: 1400, score: 0 },
      { opponentRating: 1600, score: 0 },
    ]);
    expect(rp).toBe(788);
  });
});
