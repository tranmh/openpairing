// Arbiter cases for the DWZ preview (src/lib/dwz/formulas.ts + calculator.ts).
// Every expected number is worked out by hand from the DSB Wertungsordnung:
//   We  = 1 / (1 + 10^((Rc - Ro) / 400))            (logistic approximation)
//   E0  = (Ro/1000)^4 + J, J = 5 (≤20), 10 (21-25), 15 (≥26 / unknown)
//   fB  = Ro/2000 in [0.5, 1] for youths (< 20) with W > We, else 1
//   SBr = e^((1300 - Ro)/150) - 1 for Ro < 1300 with W < We, else 0
//   E   = round(E0·fB + SBr), 5 ≤ E ≤ 30 (≤ 5·i for index 1..5), ≤ 150 with SBr
//   Rn  = Ro + 800·(W - We)/(E + n), rounded
//   first DWZ (Wertungsordnung 3.4): ≥ 5 games against rated opponents and ≥ 0.5
//   points in them; 100 % adds a fictitious draw against the opponents' average;
//   iteration value Ri, corrected (Anhang 1.2.2, r = 0.08): Ri ≥ 2000 → Ri,
//   1100 ≤ Ri < 2000 → Ri + r·(2000 − Ri), Ri ≤ 1100 → 1100 + 9·r·Ri/11
// The index counts evaluations (tournaments), not games.
import { describe, expect, it } from "vitest";
import {
  accelerationFactor,
  ageBracketJ,
  baseE0,
  brakingValue,
  deltaR,
  developmentCoefficient,
  expectedScore,
  performanceRating,
  correctFirstDwz,
  firstDwzRating,
} from "../formulas";
import {
  computeDwzHistory,
  computeDwzSnapshot,
  firstDwzNeedsPoints,
  needsMoreFirstDwzGames,
} from "../calculator";
import type { OpponentGame } from "../types";

function g(
  opponentRating: number,
  score: number,
  roundNumber: number,
  extra: Partial<OpponentGame> = {},
): OpponentGame {
  return { opponentRating, score, roundNumber, isForfeit: false, isBye: false, ...extra };
}

describe("expectedScore — logistic We by hand", () => {
  it.each([
    [1500, 1500, 0.5],
    [1600, 1400, 1 / (1 + Math.pow(10, -0.5))], // 0.759747
    [1400, 1600, 1 / (1 + Math.pow(10, 0.5))], // 0.240253
    [2000, 1600, 1 / 1.1], // 400 points: 0.909091
    [1600, 2000, 0.1 / 1.1], // 0.090909
    [2400, 1600, 1 / 1.01], // 800 points: 0.990099
    [1000, 1100, 1 / (1 + Math.pow(10, 0.25))], // 0.359935
  ])("Ro %i vs Rc %i → We %f", (ro, rc, we) => {
    expect(expectedScore(ro, rc)).toBeCloseTo(we, 6);
  });

  it("is symmetric: both players' expectations sum to one game", () => {
    for (const [a, b] of [
      [1234, 1876],
      [800, 2600],
      [1500, 1501],
      [0, 1500],
    ]) {
      expect(expectedScore(a, b) + expectedScore(b, a)).toBeCloseTo(1, 12);
    }
  });

  it("grows strictly with the player's own rating", () => {
    let prev = -1;
    for (let r = 800; r <= 2800; r += 100) {
      const we = expectedScore(r, 1800);
      expect(we).toBeGreaterThan(prev);
      prev = we;
    }
  });

  it("has no cap at 400 points (the DWZ, unlike FIDE B.02, has no 400-point rule)", () => {
    expect(expectedScore(2400, 1600)).toBeGreaterThan(expectedScore(2000, 1600));
  });
});

describe("ageBracketJ — the J of E0 by age", () => {
  it.each([
    [null, 15],
    [6, 5],
    [19, 5],
    [20, 5],
    [21, 10],
    [25, 10],
    [26, 15],
    [70, 15],
    [0, 5],
  ])("age %s → J %i", (age, j) => {
    expect(ageBracketJ(age)).toBe(j);
  });
});

describe("baseE0 = (R/1000)^4 + J", () => {
  it.each([
    [1000, 30, 16],
    [2000, 30, 31],
    [2000, 22, 26],
    [2000, 15, 21],
    [1500, 40, 5.0625 + 15],
    [1800, 19, 10.4976 + 5],
    [0, 30, 15],
  ])("R %i, age %i → E0 %f", (r, age, e0) => {
    expect(baseE0(r, age)).toBeCloseTo(e0, 9);
  });
});

describe("accelerationFactor fB (youths gaining)", () => {
  it.each([
    // age, rating, W, We, fB
    [15, 1200, 3, 2, 0.6],
    [19, 1800, 3, 2, 0.9],
    [10, 800, 3, 2, 0.5], // 0.4 clamped up
    [10, 600, 3, 2, 0.5],
    [17, 2400, 3, 2, 1.0], // 1.2 clamped down
    [19, 2000, 3, 2, 1.0],
    [20, 1200, 3, 2, 1], // not a youth (< 20 only)
    [null, 1200, 3, 2, 1], // unknown age = adult
    [15, 1200, 2, 2, 1], // W = We: no acceleration
    [15, 1200, 1, 2, 1], // losing youth: no acceleration
  ])("age %s, R %i, W %f vs We %f → fB %f", (age, rating, W, We, fb) => {
    expect(accelerationFactor({ age, rating, W, We })).toBeCloseTo(fb, 12);
  });
});

describe("brakingValue SBr (weak players losing)", () => {
  it.each([
    [1200, 0, 1, Math.exp(100 / 150) - 1], // 0.947734
    [1100, 0, 1, Math.exp(200 / 150) - 1], // 2.793668
    [1000, 0, 1, Math.exp(2) - 1], // 6.389056
    [1299, 0, 1, Math.exp(1 / 150) - 1],
    [1300, 0, 1, 0], // boundary: R ≥ 1300 → none
    [1500, 0, 1, 0],
    [1000, 1, 1, 0], // W = We → none
    [1000, 2, 1, 0], // gaining → none
  ])("R %i, W %f, We %f → SBr %f", (rating, W, We, sbr) => {
    expect(brakingValue({ rating, W, We })).toBeCloseTo(sbr, 9);
  });
});

describe("developmentCoefficient E", () => {
  const adult = 40;
  it.each([
    // label, rating, age, index, W, We, E
    ["adult 1600, established", 1600, adult, 20, 1, 1, 22], // 6.5536+15 = 21.55 → 22
    ["adult 1800", 1800, adult, 20, 1, 1, 25], // 25.4976 → 25
    ["adult 2000 hits the 30 cap", 2000, adult, 20, 1, 1, 30], // 31 → 30
    ["adult 2400 hits the 30 cap", 2400, adult, 20, 1, 1, 30],
    ["age 21 (J=10), 2000", 2000, 21, 20, 1, 1, 26],
    ["age 25 (J=10), 1800", 1800, 25, 20, 1, 1, 20], // 20.4976 → 20
    ["age 26 (J=15), 1800", 1800, 26, 20, 1, 1, 25],
    ["age 20 (J=5, no fB), 1800 gaining", 1800, 20, 20, 3, 2, 15], // 15.4976 → 15
    ["age 19 gaining: fB 0.9", 1800, 19, 20, 3, 2, 14], // 15.4976·0.9 = 13.95 → 14
    ["age 19 losing: no fB", 1800, 19, 20, 1, 2, 15],
    ["youth 1200 gaining: floor 5 binds", 1200, 15, 20, 3, 2, 5], // 7.0736·0.6 = 4.24 → 4 → 5
    ["youth 2400 gaining: fB clamped to 1, cap 30", 2400, 17, 20, 3, 2, 30],
    ["adult 1200 losing: braking", 1200, adult, 20, 0, 1, 18], // 17.0736 + 0.9477 = 18.02
    ["adult 1100 losing: braking", 1100, adult, 20, 0, 1, 19], // 16.4641 + 2.7937 = 19.26
    ["adult 1299 losing: tiny braking", 1299, adult, 20, 0, 1, 18], // 17.847 + 0.0067
    ["youth 500 losing: braking capped at 150", 500, 10, 20, 0, 1, 150], // 5.06 + 206.1
    ["adult 1200 gaining: no braking", 1200, adult, 20, 1, 0.5, 17],
  ])("%s → E %i", (_label, rating, age, indexOld, W, We, E) => {
    expect(developmentCoefficient({ rating, age, indexOld, W, We })).toBe(E);
  });

  it.each([
    // index, cap → E for an adult 1800 (E0 25.4976 → 25)
    [1, 5],
    [2, 10],
    [3, 15],
    [4, 20],
    [5, 25],
    [6, 25],
    [0, 25], // index unknown on a rated player = established
    [-1, 25],
  ])("index %i limits E to %i (no braking)", (indexOld, E) => {
    expect(
      developmentCoefficient({ rating: 1800, age: 40, indexOld, W: 1, We: 1 }),
    ).toBe(E);
  });

  it("with braking the cap is 150, not 5·index (index 2, R 1100 losing)", () => {
    expect(
      developmentCoefficient({ rating: 1100, age: 40, indexOld: 2, W: 0, We: 1 }),
    ).toBe(19);
  });

  it("never falls below 5, whatever the inputs", () => {
    for (const rating of [100, 600, 900, 1300]) {
      for (const age of [6, 12, 19]) {
        expect(
          developmentCoefficient({ rating, age, indexOld: 1, W: 5, We: 1 }),
        ).toBeGreaterThanOrEqual(5);
      }
    }
  });
});

describe("deltaR = 800·(W - We)/(E + n)", () => {
  it.each([
    [22, 5, 3.5, 2.5, 800 / 27],
    [25, 4, 2, 0.961012, (800 * 1.038988) / 29],
    [19, 3, 0, 1.5, (-800 * 1.5) / 22],
    [30, 9, 4.5, 4.5, 0],
    [5, 1, 1, 0, 800 / 6],
  ])("E %i, n %i, W %f, We %f", (E, n, W, We, dr) => {
    expect(deltaR({ E, n, W, We })).toBeCloseTo(dr, 5);
  });
});

describe("computeDwzSnapshot — rated players, worked tournaments", () => {
  it("1600 adult, 3.5/5 against five 1600s → E 22, +29.6 → 1630", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [1, 0.5, 1, 0.5, 0.5].map((sc, i) => g(1600, sc, i + 1)),
    });
    expect(s.E).toBe(22);
    expect(s.W).toBe(3.5);
    expect(s.We).toBeCloseTo(2.5, 12);
    expect(s.ratingNew).toBe(1630);
    expect(s.delta).toBe(30);
    expect(s.gamesCounted).toBe(5);
  });

  it("1800 adult, 2/4 against four 2000s → We 0.961, +28.66 → 1829", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1800,
      indexOld: 50,
      age: 44,
      games: [1, 0, 1, 0].map((sc, i) => g(2000, sc, i + 1)),
    });
    expect(s.E).toBe(25);
    expect(s.We).toBeCloseTo(4 * 0.240253, 5);
    expect(s.ratingNew).toBe(1829);
  });

  it("1100 adult loses three games to 1100s → braking E 19, -54.5 → 1045", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1100,
      indexOld: 10,
      age: 50,
      games: [0, 0, 0].map((sc, i) => g(1100, sc, i + 1)),
    });
    expect(s.E).toBe(19);
    expect(s.ratingNew).toBe(1045);
    expect(s.delta).toBe(-55);
  });

  it("youth 1200 (age 12) wins 4/4 against 1400s → E 5, +270 → 1470", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1200,
      indexOld: 10,
      age: 12,
      games: [1, 1, 1, 1].map((sc, i) => g(1400, sc, i + 1)),
    });
    expect(s.E).toBe(5);
    expect(s.ratingNew).toBe(1470);
  });

  it("all draws against equal opponents leave the DWZ unchanged", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1750,
      indexOld: 30,
      age: null,
      games: Array.from({ length: 9 }, (_, i) => g(1750, 0.5, i + 1)),
    });
    expect(s.delta).toBe(0);
    expect(s.ratingNew).toBe(1750);
  });

  it("forfeit wins, a double forfeit and byes count for nothing (W, We, n)", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [
        g(1600, 1, 1),
        g(2200, 1, 2, { isForfeit: true }),
        g(0, 1, 3, { isBye: true }),
        g(1400, 0, 4, { isForfeit: true }),
        g(0, 0.5, 5, { isBye: true }),
      ],
    });
    expect(s.gamesCounted).toBe(1);
    expect(s.W).toBe(1);
    expect(s.We).toBeCloseTo(0.5, 12);
    // E 22, ΔR = 800·0.5/23 = 17.39 → 1617
    expect(s.ratingNew).toBe(1617);
  });

  it("a rated player whose games are all forfeits / byes keeps the DWZ and is insufficient", () => {
    const s = computeDwzSnapshot({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [g(1600, 1, 1, { isForfeit: true }), g(0, 1, 2, { isBye: true })],
    });
    expect(s.insufficient).toBe(true);
    expect(s.ratingNew).toBe(1600);
    expect(s.indexNew).toBe(20);
  });

  it("zero games: insufficient, unchanged", () => {
    const s = computeDwzSnapshot({ ratingOld: 1600, indexOld: 3, age: 35, games: [] });
    expect(s).toMatchObject({ insufficient: true, ratingNew: 1600, delta: 0, gamesCounted: 0, indexNew: 3 });
  });

  it("a rated player against an unrated opponent: the game counts with Rc 0 (DWZ preview rule)", () => {
    const s = computeDwzSnapshot({ ratingOld: 1500, indexOld: 20, age: 40, games: [g(0, 1, 1)] });
    expect(s.gamesCounted).toBe(1);
    expect(s.We).toBeCloseTo(expectedScore(1500, 0), 12);
  });

  it("the game order does not change the result", () => {
    const games = [g(1700, 1, 3), g(1500, 0, 1), g(1900, 0.5, 2)];
    const a = computeDwzSnapshot({ ratingOld: 1650, indexOld: 9, age: 30, games });
    const b = computeDwzSnapshot({ ratingOld: 1650, indexOld: 9, age: 30, games: [...games].reverse() });
    expect(a.ratingNew).toBe(b.ratingNew);
  });

  it("winning never lowers and losing never raises the DWZ", () => {
    for (const ro of [900, 1300, 1800, 2300]) {
      const win = computeDwzSnapshot({ ratingOld: ro, indexOld: 10, age: 30, games: [g(ro + 200, 1, 1)] });
      const loss = computeDwzSnapshot({ ratingOld: ro, indexOld: 10, age: 30, games: [g(ro - 200, 0, 1)] });
      expect(win.delta).toBeGreaterThan(0);
      expect(loss.delta).toBeLessThan(0);
    }
  });

  describe("the index counts evaluations, not games", () => {
    it("a 9-round tournament raises the index by one", () => {
      const s = computeDwzSnapshot({
        ratingOld: 1600,
        indexOld: 12,
        age: 35,
        games: Array.from({ length: 9 }, (_, i) => g(1600, 0.5, i + 1)),
      });
      expect(s.indexNew).toBe(13);
    });

    it("an index of 0 (not imported) becomes 1 after the tournament", () => {
      const s = computeDwzSnapshot({ ratingOld: 1600, indexOld: 0, age: 35, games: [g(1600, 1, 1), g(1600, 1, 2)] });
      expect(s.indexNew).toBe(1);
    });
  });
});

describe("computeDwzSnapshot — first DWZ (unrated players)", () => {
  const five = (rating: number, scores: number[]) => scores.map((sc, i) => g(rating, sc, i + 1));

  it("2.5/5 against five 1500s → Ri 1500 → 1500 + 0.08·500 = 1540, index 1", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 0, 0.5, 1, 0]) });
    expect(s.isFirstDwz).toBe(true);
    expect(s.ratingNew).toBe(1540);
    expect(s.delta).toBe(1540);
    expect(s.indexNew).toBe(1);
    expect(s.insufficient).toBe(false);
  });

  it("4/5 against 1500s → Ri 1500 + 400·log10(4) = 1740.82 → + 0.08·259.18 = 1762", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 1, 1, 1, 0]) });
    expect(s.ratingNew).toBe(1762);
  });

  it("3/5 against 1500s → Ri 1500 + 400·log10(1.5) = 1570.44 → + 0.08·429.56 = 1605", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 1, 1, 0, 0]) });
    expect(s.ratingNew).toBe(1605);
  });

  it("1/5 against 1500s → Ri 1259.18 → + 0.08·740.82 = 1318", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 0, 0, 0, 0]) });
    expect(s.ratingNew).toBe(1318);
  });

  it("5/5 against 1500s: a fictitious draw vs 1500 is added (3.4.1.3) → 5.5/6 → Ri 1916.55 → 1923", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 1, 1, 1, 1]) });
    expect(s.ratingNew).toBe(1923);
    expect(s.W).toBe(5);
    expect(s.gamesCounted).toBe(5);
  });

  it("a performance below 1100 is lifted: 1/5 against 900s → Ri 659.18 → 1100 + 9·0.08·659.18/11 = 1143", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 10, games: five(900, [1, 0, 0, 0, 0]) });
    expect(s.ratingNew).toBe(1143);
  });

  it("four rated games are not enough (needs five)", () => {
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games: five(1500, [1, 1, 0, 0]) });
    expect(s.insufficient).toBe(true);
    expect(s.isFirstDwz).toBe(false);
    expect(s.ratingNew).toBe(0);
  });

  it("games against unrated opponents do not count toward the five", () => {
    const games = [...five(1500, [1, 1, 0, 0]), g(0, 1, 5)];
    expect(computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games }).insufficient).toBe(true);
  });

  it("forfeits do not count toward the five", () => {
    const games = [...five(1500, [1, 1, 0, 0]), g(1500, 1, 5, { isForfeit: true })];
    expect(computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games }).insufficient).toBe(true);
  });

  it("five rated games plus forfeits and byes: only the five are rated", () => {
    const games = [
      ...five(1500, [1, 0, 0.5, 1, 0]),
      g(2500, 1, 6, { isForfeit: true }),
      g(0, 1, 7, { isBye: true }),
    ];
    const s = computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games });
    expect(s.gamesCounted).toBe(5);
    expect(s.ratingNew).toBe(1540);
  });

  it("a negative stored rating is treated as unrated", () => {
    const s = computeDwzSnapshot({ ratingOld: -5, indexOld: 0, age: 30, games: five(1500, [1, 0, 0.5, 1, 0]) });
    expect(s.isFirstDwz).toBe(true);
  });
});

describe("performanceRating", () => {
  it("empty → 0", () => {
    expect(performanceRating([])).toBe(0);
  });

  it("0 points against 2000s → avg − 800 = 1200", () => {
    expect(performanceRating([2000, 2000, 2000].map((r) => ({ opponentRating: r, score: 0 })))).toBe(1200);
  });

  it("0 points against 1000s → Ri 200 → 700 + 25 = 725", () => {
    expect(performanceRating([1000, 1000].map((r) => ({ opponentRating: r, score: 0 })))).toBe(725);
  });

  it("50 % against mixed opponents lands between them and solves Σ We = W", () => {
    const games = [
      { opponentRating: 1400, score: 1 },
      { opponentRating: 1800, score: 0 },
    ];
    const rp = performanceRating(games);
    expect(rp).toBe(1600); // symmetric around 1600
  });

  it("never negative, even against very weak opponents", () => {
    expect(performanceRating([{ opponentRating: 0, score: 0 }])).toBeGreaterThanOrEqual(0);
  });
});

describe("computeDwzHistory — round by round", () => {
  it("one row per round, cumulative, sorted even when games come unsorted", () => {
    const rows = computeDwzHistory({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [g(1600, 1, 3), g(1600, 1, 1), g(1600, 0, 2)],
    });
    expect(rows.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.snapshot?.gamesCounted)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.snapshot?.W)).toEqual([1, 1, 2]);
    // The last row equals the final snapshot.
    const final = computeDwzSnapshot({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [g(1600, 1, 3), g(1600, 1, 1), g(1600, 0, 2)],
    });
    expect(rows[2]!.snapshot).toEqual(final);
  });

  it("a bye in round 1 gives a row with no data point", () => {
    const rows = computeDwzHistory({
      ratingOld: 1600,
      indexOld: 20,
      age: 35,
      games: [g(0, 1, 1, { isBye: true }), g(1600, 1, 2)],
    });
    expect(rows[0]!.snapshot).toBeNull();
    expect(rows[1]!.snapshot?.gamesCounted).toBe(1);
  });

  it("an unrated player: insufficient marker until the fifth rated game, then a first DWZ", () => {
    const games = [1, 0, 0.5, 1, 0].map((sc, i) => g(1500, sc, i + 1));
    const rows = computeDwzHistory({ ratingOld: 0, indexOld: 0, age: 30, games });
    expect(rows.slice(0, 4).every((r) => r.snapshot?.insufficient === true)).toBe(true);
    expect(rows[4]!.snapshot?.isFirstDwz).toBe(true);
    expect(rows[4]!.snapshot?.ratingNew).toBe(1540);
  });

  it("an unrated player whose first round is a forfeit has no data point in that round", () => {
    const rows = computeDwzHistory({
      ratingOld: 0,
      indexOld: 0,
      age: 30,
      games: [g(1500, 1, 1, { isForfeit: true }), g(1500, 1, 2)],
    });
    expect(rows[0]!.snapshot).toBeNull();
    expect(rows[1]!.snapshot?.insufficient).toBe(true);
  });

  it("no games → no rows", () => {
    expect(computeDwzHistory({ ratingOld: 1500, indexOld: 1, age: 30, games: [] })).toEqual([]);
  });
});

describe("needsMoreFirstDwzGames — the '≥5 games' notice", () => {
  it.each([
    ["no snapshot", undefined, 0, false],
    ["rated player", { insufficient: true, isFirstDwz: false, gamesCounted: 0 }, 1500, false],
    ["unrated, insufficient", { insufficient: true, isFirstDwz: false, gamesCounted: 0 }, 0, true],
    ["unrated, first DWZ reached", { insufficient: false, isFirstDwz: true, gamesCounted: 5 }, 0, false],
  ] as const)("%s → %s", (_l, snap, ro, expected) => {
    expect(needsMoreFirstDwzGames(snap, ro)).toBe(expected);
  });
});

describe("first DWZ conditions of Wertungsordnung 3.4 (0 points, 100 %, correction)", () => {
  const five = (rating: number, scores: number[]) => scores.map((sc, i) => g(rating, sc, i + 1));
  const unrated = (games: OpponentGame[]) => computeDwzSnapshot({ ratingOld: 0, indexOld: 0, age: 30, games });

  it("0/5 against 1500s: no first DWZ (3.4.1.1 asks for at least 0.5 points)", () => {
    const s = unrated(five(1500, [0, 0, 0, 0, 0]));
    expect(s.isFirstDwz).toBe(false);
    expect(s.insufficient).toBe(true);
    expect(s.ratingNew).toBe(0);
    expect(s.delta).toBe(0);
    expect(s.indexNew).toBe(0);
    expect(s.gamesCounted).toBe(5);
  });

  it("0/9 against 2000s: still no first DWZ, however many games", () => {
    expect(unrated(Array.from({ length: 9 }, (_, i) => g(2000, 0, i + 1))).isFirstDwz).toBe(false);
  });

  it("0/5 does not show the 'needs five games' notice (the games are there, the points are not)", () => {
    expect(needsMoreFirstDwzGames(unrated(five(1500, [0, 0, 0, 0, 0])), 0)).toBe(false);
  });

  it("0/4 still shows the notice: games are missing", () => {
    expect(needsMoreFirstDwzGames(unrated(five(1500, [0, 0, 0, 0])), 0)).toBe(true);
  });

  it("0/5 shows the 'needs half a point' notice instead; 0/4, 0.5/5 and a rated player do not", () => {
    expect(firstDwzNeedsPoints(unrated(five(1500, [0, 0, 0, 0, 0])), 0)).toBe(true);
    expect(firstDwzNeedsPoints(unrated(five(1500, [0, 0, 0, 0])), 0)).toBe(false);
    expect(firstDwzNeedsPoints(unrated(five(1500, [0.5, 0, 0, 0, 0])), 0)).toBe(false);
    expect(firstDwzNeedsPoints(unrated(five(1500, [0, 0, 0, 0, 0])), 1600)).toBe(false);
  });

  it("0.5/5 against 1500s is enough: Ri 1118.30 → 1118.30 + 0.08·881.70 = 1189", () => {
    const s = unrated(five(1500, [0.5, 0, 0, 0, 0]));
    expect(s.isFirstDwz).toBe(true);
    expect(s.ratingNew).toBe(1189);
    expect(s.indexNew).toBe(1);
  });

  it("0.5/5 against 1000s: Ri 618.30 → 1100 + 9·0.08·618.30/11 = 1140", () => {
    expect(unrated(five(1000, [0.5, 0, 0, 0, 0])).ratingNew).toBe(1140);
  });

  it("the 0.5 points must come from games against rated opponents", () => {
    const games = [...five(1500, [0, 0, 0, 0, 0]), g(0, 1, 6)];
    expect(unrated(games).isFirstDwz).toBe(false);
  });

  it("a forfeit win does not count as the half point", () => {
    const games = [...five(1500, [0, 0, 0, 0, 0]), g(1500, 1, 6, { isForfeit: true })];
    expect(unrated(games).isFirstDwz).toBe(false);
  });

  it("100 %: 5/5 against 1600s + fictitious draw → 5.5/6 → Ri 2016.55 ≥ 2000, no correction → 2017", () => {
    expect(unrated(five(1600, [1, 1, 1, 1, 1])).ratingNew).toBe(2017);
  });

  it("100 % against mixed opponents: the fictitious draw is against their average", () => {
    // Average 1500: the fictitious draw is against 1500, Ri lands below 2000
    // (5.5/6 against a 1400–1600 field), so the correction applies.
    const games = [1400, 1600, 1400, 1600, 1500].map((r) => ({ opponentRating: r, score: 1 }));
    const r1 = firstDwzRating(games)!;
    expect(r1).toBeGreaterThan(1900);
    expect(r1).toBeLessThan(2000);
    // The fictitious draw is not a real game: W and n stay the real ones.
    const s = unrated(games.map((x, i) => g(x.opponentRating, 1, i + 1)));
    expect(s.W).toBe(5);
    expect(s.gamesCounted).toBe(5);
    expect(s.ratingNew).toBe(r1);
  });

  it("firstDwzRating: fewer than five games → null", () => {
    expect(firstDwzRating([{ opponentRating: 1500, score: 1 }])).toBeNull();
  });

  it.each([
    [2400, 2400],
    [2000, 2000],
    [1999, 1999 + 0.08],
    [1500, 1540],
    [1100, 1172],
    [550, 1136],
    [0, 1100],
    [-300, 1100],
  ])("correctFirstDwz(%d) = %d (Anhang 1.2.2, r = 0.08)", (ri, r1) => {
    expect(correctFirstDwz(ri)).toBeCloseTo(r1, 6);
  });

  it("the correction is continuous at 1100 and at 2000", () => {
    expect(correctFirstDwz(1100 - 1e-9)).toBeCloseTo(correctFirstDwz(1100), 6);
    expect(correctFirstDwz(2000 - 1e-9)).toBeCloseTo(2000, 6);
  });

  it("the lowest first DWZ is 1100", () => {
    for (const rating of [100, 500, 800, 1000]) {
      const r = unrated(five(rating, [0.5, 0, 0, 0, 0])).ratingNew;
      expect(r).toBeGreaterThanOrEqual(1100);
    }
  });

  it("performanceRating (the player report's performance) keeps its own floor: 0/5 vs 1500 → 788", () => {
    expect(performanceRating([1500, 1500, 1500, 1500, 1500].map((r) => ({ opponentRating: r, score: 0 })))).toBe(788);
  });
});
