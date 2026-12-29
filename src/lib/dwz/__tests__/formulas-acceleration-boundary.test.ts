// RISK-010 — Beschleunigungsfaktor (fB) boundary conditions vs the official
// DSB Wertungsordnung Anhang 1.2 (fetched 2026-07-07 from
// https://www.schachbund.de/wertungsordnung-anhang-1-besondere-berechnungsverfahren/articles/wertungsordnung-anhang-12-die-ermittlung-des-entwicklungskoeffizienten-e.html):
//
//   "fB = Ro / 2000 mit 0,5 ≤ fB ≤ 1,0 nur für Jugendliche bis 20 Jahre
//    bei W ≥ We, sonst fB = 1"
//
// and the age brackets on the same page:
//
//   "Jugendliche bis 20 Jahre: J = 5" / "Junioren von 21 bis 25 Jahren: J = 10"
//
// Two boundary deviations in accelerationFactor():
//   1. AGE: "bis 20 Jahre" includes age 20 — the identical phrase defines the
//      J=5 bracket, which ageBracketJ() correctly implements as age <= 20.
//      accelerationFactor() instead disables fB at age >= 20, so an exactly-
//      20-year-old overperformer gets J=5 but no acceleration (internally
//      inconsistent with the same spec sentence).
//   2. SCORE: the condition is "bei W ≥ We" — at exact expectation (W = We)
//      fB should still be Ro/2000. The code applies it only for W > We.
//      (At W = We the final ΔR is 0 either way; only the displayed E differs.)
//
// The age deviation changes visible DWZ preview deltas for realistic inputs
// (any 20-year-old beating expectation), hence RISKY, not fixed here. The
// existing formulas.test.ts pin "no acceleration at age boundary (age=20
// disables fB)" codifies the deviation citing "unter 20 Jahre" — wording that
// does not appear in the official Anhang 1.2 text quoted above.

import { describe, expect, it } from "vitest";
import { computeDwzSnapshot } from "../calculator";
import { accelerationFactor, developmentCoefficient } from "../formulas";

describe("RISK-010: fB age boundary (Anhang 1.2: 'Jugendliche bis 20 Jahre')", () => {
  it.fails("age exactly 20 with W > We gets fB = R/2000 (currently disabled)", () => {
    // Same bracket as J=5: ageBracketJ(20) === 5, so fB must apply too.
    expect(accelerationFactor({ age: 20, rating: 1500, W: 5, We: 2 })).toBeCloseTo(
      0.75,
      6,
    );
  });

  it.fails("age 19 (or younger) with W = We gets fB = R/2000 ('bei W ≥ We')", () => {
    expect(accelerationFactor({ age: 19, rating: 1500, W: 3, We: 3 })).toBeCloseTo(
      0.75,
      6,
    );
  });

  it.fails(
    "end-to-end: 20-year-old 1500, 5/5 vs 1500 → E=8, delta +154 per Anhang 1.2",
    () => {
      // Hand-derived: J=5 (age 20) → E0 = 1.5^4 + 5 = 10.0625; fB = 1500/2000
      // = 0.75 → E = round(7.5469) = 8 (idx 10 > 5 → cap 30 doesn't bind).
      // ΔR = 800·(5 − 2.5)/(8 + 5) = 153.85 → 1654, delta +154.
      // Current code: fB = 1 → E = 10 → ΔR = 133.33 → delta +133.
      const snap = computeDwzSnapshot({
        ratingOld: 1500,
        indexOld: 10,
        age: 20,
        games: Array.from({ length: 5 }, (_, i) => ({
          opponentRating: 1500,
          score: 1,
          isForfeit: false,
          isBye: false,
          roundNumber: i + 1,
        })),
      });
      expect(snap.E).toBe(8);
      expect(snap.delta).toBe(154);
    },
  );
});

describe("guards a RISK-010 fix must not disturb", () => {
  it("age 21 never accelerates, even on a perfect score (Junioren bracket)", () => {
    expect(accelerationFactor({ age: 21, rating: 1500, W: 5, We: 2 })).toBe(1);
    // J flips to 10 at 21: E0 = 5.0625 + 10 = 15.0625 → E = 15.
    expect(
      developmentCoefficient({ rating: 1500, age: 21, indexOld: 10, W: 5, We: 2.5 }),
    ).toBe(15);
  });

  it("age 19 with W > We accelerates (E = round(10.0625 × 0.75) = 8)", () => {
    expect(
      developmentCoefficient({ rating: 1500, age: 19, indexOld: 10, W: 5, We: 2.5 }),
    ).toBe(8);
  });

  it("underperforming youth (W < We) never accelerates at any age", () => {
    expect(accelerationFactor({ age: 19, rating: 1500, W: 1, We: 2.5 })).toBe(1);
    expect(accelerationFactor({ age: 20, rating: 1500, W: 1, We: 2.5 })).toBe(1);
  });

  it("unknown age (null) never accelerates", () => {
    expect(accelerationFactor({ age: null, rating: 1500, W: 5, We: 2 })).toBe(1);
  });
});
