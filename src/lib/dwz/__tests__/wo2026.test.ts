/**
 * The published example of the Wertungsordnung 2026, Anhang 3.1: the players
 * A to R, their games and the results printed there (tables 3.1.4, 3.1.7 to
 * 3.1.11).
 */
import { correctFirstDwz, developmentFactor, estimateDwz, expected, expectedPoints, performance, type RatedGame } from "../wo2026";

const games = (text: string): RatedGame[] => text.split(" ").map((g) => g.split(":").map(Number)).map(([opponent, score]) => ({ opponent, score }));

// G counts with the performance 1961 for the opponents (3.6.3), J to N with their first DWZ.
const EXAMPLE = {
  A: { dwz: 2220, index: 31, age: 40, games: "2100:1 2000:1 1950:1 1800:1 1700:1 1961:1 1476:1", we: 5.99, k: 25, after: 2245 },
  B: { dwz: 2100, index: 55, age: 22, games: "2220:0 1800:0.5 1961:1 1179:1 2329:0", we: 3.088, k: 32, after: 2081 },
  C: { dwz: 2000, index: 25, age: 55, games: "2220:0 1950:0 2329:0 1494:1", we: 1.873, k: 25, after: 1978 },
  D: { dwz: 1950, index: 15, age: 16, games: "2220:0 2000:1 1800:1 1961:0.5 1300:1 1476:1 2329:0", we: 3.818, k: 33.7, after: 1973 },
  E: { dwz: 1800, index: 6, age: 20, games: "2220:0 2100:0.5 1950:0 1700:0 1961:0 1300:1 1476:0.5 2329:0 1494:1", we: 4.16, k: 42, after: 1751 },
  F: { dwz: 1700, index: 8, age: 43, games: "2220:0 1800:1 1961:0 1300:1 1179:0.5 2329:0 1494:0.5", we: 3.241, k: 34, after: 1692 },
  G: { dwz: 1640, index: 3, age: 24, games: "2220:0 2100:0 1950:0.5 1800:1 1700:1 1476:1", we: 1.63, k: 48, after: 1730 },
  H: { dwz: 1300, index: 77, age: 66, games: "1950:0 1800:0 1700:0 1476:0 1179:0.5 1494:0.5", we: 1.308, k: 24.5, after: 1292 },
};

describe("Wertungsordnung 2026, Anhang 3.1", () => {
  it.each(Object.entries(EXAMPLE))("player %s: expected points, development factor and new DWZ", (_name, p) => {
    const result = estimateDwz(p, games(p.games));
    if (result.kind !== "changed") throw new Error("a rated player");
    expect(Math.abs(result.expected - p.we)).toBeLessThanOrEqual(0.0025);
    expect(result.factor.k).toBe(p.k);
    expect(result.after).toBe(p.after);
  });

  it("D: the parts of K (Anhang 3.1.9)", () => {
    const f = developmentFactor(1950, 15, 16, 4.5, 3.818);
    expect([f.base, Math.round(f.bonus * 1000) / 1000, f.brake]).toEqual([32, 1.667, 1]);
    expect(developmentFactor(1300, 77, 66, 1, 1.308).brake).toBe(0.875);
  });

  it("performances (3.1.6, 3.1.7)", () => {
    expect(performance(games("2100:1 2000:1 1950:1 1800:1 1700:1 1640:1 1476:1"))).toBe(2331);
    expect(performance(games("2220:0 2100:0 1950:0.5 1800:1 1700:1 1476:1"))).toBe(1961);
    expect(performance(games("2000:1 1800:1 1700:1 1600:1"))).toBeNull();
    expect(performance(games("2000:0 1800:0 1700:0 1600:0 1500:0"))).toBeNull();
  });

  // The end of the iteration for J to N, their unrated opponents at their own end values.
  it.each([
    ["J", "1500:0 2220:0 1950:0 1800:0.5 1640:0 1300:1 1387:0.5", 1430],
    ["K", "1300:0.5 1250:0 1400:0 1300:0 2100:0 1700:0.5 1300:0.5 1387:0 1450:0", 1108],
    ["M", "1300:1 1500:0 1600:0 1300:0.5 1430:0.5 1108:1 1450:0.5", 1387],
    ["N", "2000:0 1800:0 1700:0.5 1300:0.5 1108:1 2329:0 1387:0.5", 1450],
  ])("%s: end of the iteration", (_name, text, value) => expect(Math.abs((performance(games(text)) ?? 0) - value)).toBeLessThanOrEqual(1));

  it("the correction of the first DWZ (3.1.4)", () => expect([1430, 1108, 2329, 1387, 1450].map(correctFirstDwz)).toEqual([1476, 1179, 2329, 1436, 1494]));

  it("single expectations (3.1.8, 3.2)", () => {
    for (const [d, p] of [[120, 0.664], [-120, 0.336], [300, 0.856], [921, 0.999], [-229, 0.209], [-650, 0.011], [0, 0.5]]) expect(Math.abs(expected(d) - p)).toBeLessThan(0.0006);
    expect(Math.abs(expectedPoints(2100, games("2220:0 1800:0.5 1961:1 1179:1 2329:0")) - 3.088)).toBeLessThan(0.001);
  });
});

describe("players and opponents without a DWZ", () => {
  it("such an opponent does not count", () => {
    const p = { dwz: 1700, index: 8, age: 43 };
    expect(estimateDwz(p, [{ opponent: 0, score: 0 }])).toMatchObject({ after: 1700, change: 0, games: 0 });
    expect(estimateDwz(p, [...games("1800:1"), { opponent: 0, score: 0 }])).toEqual(estimateDwz(p, games("1800:1")));
  });
  it("a first DWZ needs five games and a point", () => {
    const p = { dwz: 0, index: 0, age: 30 };
    expect(estimateDwz(p, games("1500:1 1500:1 1500:0 1500:0"))).toEqual({ kind: "none", games: 4, points: 2 });
    expect(estimateDwz(p, games("1500:0 1500:0 1500:0 1500:0 1500:0"))).toMatchObject({ kind: "none" });
    expect(estimateDwz(p, games("1500:0.5 1500:0.5 1500:0.5 1500:0.5 1500:0.5"))).toMatchObject({ kind: "first", after: correctFirstDwz(1500) });
    // 100 %: a drawn game against the average is added.
    const all = estimateDwz(p, games("1500:1 1500:1 1500:1 1500:1 1500:1"));
    expect(all.kind === "first" && all.after > 1800 && all.after < 2000).toBe(true);
  });
  it("never below 1100, never more than K = 80", () => {
    expect(estimateDwz({ dwz: 1105, index: 1, age: 40 }, games("1100:0 1100:0 1100:0"))).toMatchObject({ after: 1100 });
    expect(developmentFactor(1100, 1, 10, 3, 1).k).toBe(80);
  });
});
