import { describe, expect, it } from "vitest";
import {
  ageBracketJ,
  baseE0,
  accelerationFactor,
  brakingValue,
  developmentCoefficient,
  deltaR,
  expectedScore,
  performanceRating,
} from "../formulas";

describe("expectedScore", () => {
  it("returns 0.5 for equal ratings", () => {
    expect(expectedScore(1500, 1500)).toBeCloseTo(0.5, 6);
  });

  it("uses divisor 400 (logistic, matches FIDE/DSB approximation)", () => {
    // +400 advantage → ~0.909
    expect(expectedScore(1900, 1500)).toBeCloseTo(0.9091, 3);
    // -400 → ~0.0909
    expect(expectedScore(1500, 1900)).toBeCloseTo(0.0909, 3);
  });

  it("is symmetric around 0.5", () => {
    expect(expectedScore(1700, 1500) + expectedScore(1500, 1700)).toBeCloseTo(
      1.0,
      6,
    );
  });

  it("clamps to (0, 1) for extreme rating gaps", () => {
    expect(expectedScore(3000, 500)).toBeGreaterThan(0.999);
    expect(expectedScore(500, 3000)).toBeLessThan(0.001);
  });
});

describe("ageBracketJ", () => {
  it.each([
    [0, 5],
    [10, 5],
    [18, 5],
    [20, 5],
    [21, 10],
    [25, 10],
    [26, 15],
    [40, 15],
    [99, 15],
  ])("age %d → J = %d", (age, expected) => {
    expect(ageBracketJ(age)).toBe(expected);
  });

  it("treats unknown age (null) as adult bracket J=15", () => {
    expect(ageBracketJ(null)).toBe(15);
  });
});

describe("baseE0", () => {
  it("E0 = (R/1000)^4 + J", () => {
    // 1500, age 30 → (1.5)^4 + 15 = 5.0625 + 15 = 20.0625
    expect(baseE0(1500, 30)).toBeCloseTo(20.0625, 6);
    // 2000, age 30 → 16 + 15 = 31
    expect(baseE0(2000, 30)).toBeCloseTo(31, 6);
    // 1500, age 18 → 5.0625 + 5 = 10.0625
    expect(baseE0(1500, 18)).toBeCloseTo(10.0625, 6);
  });
});

describe("accelerationFactor (fB)", () => {
  it("returns 1 for adult players (age ≥ 20)", () => {
    expect(accelerationFactor({ age: 20, rating: 1500, W: 5, We: 2 })).toBe(1);
    expect(accelerationFactor({ age: 30, rating: 1500, W: 5, We: 2 })).toBe(1);
  });

  it("returns 1 when W ≤ We (no acceleration on poor or expected results)", () => {
    expect(accelerationFactor({ age: 18, rating: 1500, W: 2, We: 5 })).toBe(1);
    expect(accelerationFactor({ age: 18, rating: 1500, W: 3, We: 3 })).toBe(1);
  });

  it("for youth with W > We: fB = clamp(R/2000, 0.5, 1.0)", () => {
    // 1500/2000 = 0.75
    expect(accelerationFactor({ age: 18, rating: 1500, W: 5, We: 2 })).toBeCloseTo(
      0.75,
      6,
    );
    // 1000/2000 = 0.5 (boundary)
    expect(accelerationFactor({ age: 18, rating: 1000, W: 5, We: 2 })).toBeCloseTo(
      0.5,
      6,
    );
    // 600/2000 = 0.3 → clamped to 0.5
    expect(accelerationFactor({ age: 18, rating: 600, W: 5, We: 2 })).toBe(0.5);
    // 2200/2000 = 1.1 → clamped to 1.0
    expect(accelerationFactor({ age: 18, rating: 2200, W: 5, We: 2 })).toBe(1);
  });

  it("treats null age as adult (no acceleration)", () => {
    expect(accelerationFactor({ age: null, rating: 1500, W: 5, We: 2 })).toBe(1);
  });

  // Schachbund.de says fB only applies when "der Spieler unter 20 Jahre alt ist"
  // — strictly under 20. age=20 → adult path, no acceleration.
  it("no acceleration at age boundary (age=20 disables fB)", () => {
    expect(accelerationFactor({ age: 20, rating: 1500, W: 5, We: 2 })).toBe(1);
    expect(accelerationFactor({ age: 19, rating: 1500, W: 5, We: 2 })).toBeCloseTo(
      0.75,
      6,
    );
  });
});

describe("brakingValue (SBr)", () => {
  it("returns 0 when rating ≥ 1300", () => {
    expect(brakingValue({ rating: 1300, W: 0, We: 5 })).toBe(0);
    expect(brakingValue({ rating: 2000, W: 0, We: 5 })).toBe(0);
  });

  it("returns 0 when W ≥ We", () => {
    expect(brakingValue({ rating: 1000, W: 5, We: 2 })).toBe(0);
    expect(brakingValue({ rating: 1000, W: 3, We: 3 })).toBe(0);
  });

  it("for R<1300 and W<We: SBr = e^((1300-R)/150) - 1", () => {
    // R=1200 → e^(100/150) - 1 ≈ e^0.6667 - 1 ≈ 0.9477
    expect(brakingValue({ rating: 1200, W: 0, We: 5 })).toBeCloseTo(0.9477, 3);
    // R=1000 → e^(300/150) - 1 = e^2 - 1 ≈ 6.389
    expect(brakingValue({ rating: 1000, W: 0, We: 5 })).toBeCloseTo(6.389, 2);
    // R=1299 (just under): e^(1/150) - 1 ≈ 0.00669
    expect(brakingValue({ rating: 1299, W: 0, We: 5 })).toBeCloseTo(0.00669, 4);
  });
});

describe("developmentCoefficient (E)", () => {
  it("rounds to integer", () => {
    const E = developmentCoefficient({
      rating: 1500,
      age: 30,
      indexOld: 20,
      W: 4,
      We: 2,
    });
    // E0 = 20.0625, fB=1, SBr=0, E = round(20.0625) = 20
    expect(E).toBe(20);
  });

  it("clamps to E ≥ 5 floor", () => {
    // very low rating + young age = tiny E0
    const E = developmentCoefficient({
      rating: 500,
      age: 10,
      indexOld: 2,
      W: 0,
      We: 0,
    });
    expect(E).toBe(5);
  });

  it("when SBr=0 and index>5: E ≤ 30", () => {
    // 2700, age 40, idx 100 → E0 = 2.7^4 + 15 = 68.144; SBr=0, fB=1; cap = min(30, 500) = 30
    const E = developmentCoefficient({
      rating: 2700,
      age: 40,
      indexOld: 100,
      W: 5,
      We: 5,
    });
    expect(E).toBe(30);
  });

  it("when SBr=0 and index ≤ 5: E ≤ 5*index", () => {
    // 2000, age 30, idx 3 → E0 = 31; cap = min(30, 15) = 15
    const E = developmentCoefficient({
      rating: 2000,
      age: 30,
      indexOld: 3,
      W: 5,
      We: 5,
    });
    expect(E).toBe(15);
  });

  it("when SBr=0 and index = 0 (unknown, established rated player): E ≤ 30", () => {
    // A rated player whose DWZ index wasn't imported is experienced, not
    // brand-new — it gets the experienced cap (30), not the new-player cap (5).
    // See formulas.regression-276.test.ts for the "+276" bug this fixes.
    const E = developmentCoefficient({
      rating: 2000,
      age: 30,
      indexOld: 0,
      W: 5,
      We: 5,
    });
    // E0 = 2^4 + 15 = 31 → capped to 30.
    expect(E).toBe(30);
  });

  it("when SBr>0: E ≤ 150", () => {
    // very low rating, big braking term, no index cap
    const E = developmentCoefficient({
      rating: 800,
      age: 30,
      indexOld: 50,
      W: 0,
      We: 5,
    });
    // E0 = 0.8^4 + 15 = 15.41; SBr = e^(500/150)-1 ≈ 27.11; sum ≈ 42.5 → 43
    // 43 < 150, so passes ceiling. But the cap is now 150, not 30.
    expect(E).toBeGreaterThan(30);
    expect(E).toBeLessThanOrEqual(150);
  });

  it("youth acceleration reduces E for young high-scoring players", () => {
    // 1500, age 14, idx 8, W>We → fB = 0.75
    // E0 = 5.0625 + 5 = 10.0625; E = 10.0625 * 0.75 = 7.547 → round = 8
    const E = developmentCoefficient({
      rating: 1500,
      age: 14,
      indexOld: 8,
      W: 5,
      We: 2,
    });
    expect(E).toBe(8);
  });

  it("senior braking increases E for low-rated players underperforming", () => {
    // 1100, age 40, idx 20, W<We
    // E0 = 1.1^4 + 15 = 1.4641 + 15 = 16.4641
    // SBr = e^(200/150) - 1 ≈ 2.793
    // E = 16.4641 + 2.793 = 19.257 → round = 19
    const E = developmentCoefficient({
      rating: 1100,
      age: 40,
      indexOld: 20,
      W: 0,
      We: 4,
    });
    expect(E).toBe(19);
  });
});

describe("deltaR", () => {
  it("returns 0 when W = We", () => {
    expect(deltaR({ E: 20, n: 7, W: 3.5, We: 3.5 })).toBe(0);
  });

  it("ΔR = 800 × (W - We) / (E + n)", () => {
    // E=20, n=5, W=5, We=2.5 → 800/25 × 2.5 = 80
    expect(deltaR({ E: 20, n: 5, W: 5, We: 2.5 })).toBeCloseTo(80, 6);
    // E=10, n=4, W=0, We=2 → 800/14 × -2 ≈ -114.29
    expect(deltaR({ E: 10, n: 4, W: 0, We: 2 })).toBeCloseTo(-114.286, 2);
  });
});

describe("performanceRating (unrated bootstrap)", () => {
  it("returns 0 for zero games", () => {
    expect(performanceRating([])).toBe(0);
  });

  it("returns the opponents' rating when score = 50%", () => {
    const games = Array(5).fill({ opponentRating: 1500, score: 0.5 });
    expect(performanceRating(games)).toBeCloseTo(1500, 0);
  });

  it("scales upward with positive results", () => {
    const games = Array(5).fill({ opponentRating: 1500, score: 1 });
    // perfect score against avg 1500 → very high R such that ΣWe ≈ 5
    const rp = performanceRating(games);
    expect(rp).toBeGreaterThan(2000);
  });

  it("scales downward with negative results (floored to ≥0 per §3.4)", () => {
    const games = Array(5).fill({ opponentRating: 1500, score: 0 });
    const rp = performanceRating(games);
    expect(rp).toBeLessThan(800);
    expect(rp).toBeGreaterThanOrEqual(0);
  });

  it("consistent across same average opponent rating", () => {
    // 4 wins + 1 loss vs 1500 avg, score = 4 → R such that 5 × We(R, 1500) = 4
    // We(R, 1500) = 0.8 → 1/(1+10^((1500-R)/400)) = 0.8 → R-1500 = 400*log10(4) ≈ 240.8
    const games = Array(5).fill({ opponentRating: 1500, score: 0.8 });
    expect(performanceRating(games)).toBeCloseTo(1741, -1);
  });

  // DSB Wertungsordnung §3.4 floor: when the iteration produces Ri ≤ 800 the
  // assigned first DWZ is Rn = 700 + Ri/8. Without the floor, all-loss results
  // collapse to 0 because the binary search bottoms out — wrong: a player who
  // lost every game should still get a non-zero floor.
  it("applies the §3.4 floor for very low iterated ratings", () => {
    // 5 losses vs 1500 → iterated Ri very low; should be floored, not 0.
    const games = Array(5).fill({ opponentRating: 1500, score: 0 });
    const rp = performanceRating(games);
    expect(rp).toBeGreaterThan(500);
    expect(rp).toBeLessThan(800);
  });

  it("smooth transition through Ri=800 boundary", () => {
    // Score that yields Ri ≈ 800 should produce Rn ≈ 800.
    // Score that yields Ri ≈ 0 should produce Rn ≈ 700.
    // Score between should fall between.
    const lowScore = Array(5).fill({ opponentRating: 1500, score: 0.05 });
    const midScore = Array(5).fill({ opponentRating: 1500, score: 0.2 });
    const rpLow = performanceRating(lowScore);
    const rpMid = performanceRating(midScore);
    expect(rpLow).toBeLessThan(rpMid);
    expect(rpLow).toBeGreaterThan(0);
  });
});

describe("integration: known DWZ scenarios", () => {
  it("adult 1500, even score vs equal opponents → no rating change", () => {
    // 5 draws vs 1500 each
    // E0 = 20.0625, fB=1, SBr=0; idx=20 → cap 30; E=20; n=5; W=2.5, We=2.5
    // ΔR = 0
    const E = developmentCoefficient({
      rating: 1500,
      age: 30,
      indexOld: 20,
      W: 2.5,
      We: 2.5,
    });
    const dr = deltaR({ E, n: 5, W: 2.5, We: 2.5 });
    expect(Math.round(dr)).toBe(0);
  });

  it("adult 1500, +0.5 above expectation vs 1500 opponents → +16 ΔR", () => {
    // E=20, n=5, W=3, We=2.5 → 800/25 × 0.5 = 16
    const E = developmentCoefficient({
      rating: 1500,
      age: 30,
      indexOld: 20,
      W: 3,
      We: 2.5,
    });
    const dr = deltaR({ E, n: 5, W: 3, We: 2.5 });
    expect(Math.round(dr)).toBe(16);
  });
});
