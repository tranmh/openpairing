// src/lib/fide/__tests__/title-norm.test.ts
import { describe, it, expect } from "vitest";
import {
  checkMinGames,
  checkMinOpponentRating,
  checkFederationDiversity,
  checkTitledOpponents,
  checkPerformanceThreshold,
  calculatePerformanceRating,
  calculateNormEligibility,
  collectNormGames,
  type NormOpponent,
} from "../title-norm";

describe("checkMinGames", () => {
  it("passes GM with 9 games", () => {
    expect(checkMinGames(9, "GM").passed).toBe(true);
  });
  it("fails GM with 8 games", () => {
    expect(checkMinGames(8, "GM").passed).toBe(false);
  });
  it("passes IM with 7 games", () => {
    expect(checkMinGames(7, "IM").passed).toBe(true);
  });
  it("fails IM with 6 games", () => {
    expect(checkMinGames(6, "IM").passed).toBe(false);
  });
  it("passes WGM with 7 games", () => {
    expect(checkMinGames(7, "WGM").passed).toBe(true);
  });
  it("passes WIM with 7 games", () => {
    expect(checkMinGames(7, "WIM").passed).toBe(true);
  });
});

describe("checkMinOpponentRating", () => {
  it("passes GM with avg 2380", () => {
    expect(checkMinOpponentRating(2380, "GM").passed).toBe(true);
  });
  it("fails GM with avg 2379", () => {
    expect(checkMinOpponentRating(2379, "GM").passed).toBe(false);
  });
  it("passes IM with avg 2230", () => {
    expect(checkMinOpponentRating(2230, "IM").passed).toBe(true);
  });
  it("passes WGM with avg 2180", () => {
    expect(checkMinOpponentRating(2180, "WGM").passed).toBe(true);
  });
  it("passes WIM with avg 2030", () => {
    expect(checkMinOpponentRating(2030, "WIM").passed).toBe(true);
  });
});

describe("checkFederationDiversity", () => {
  const makeOpps = (feds: string[]): NormOpponent[] =>
    feds.map((f) => ({ ratingInternational: 2400, title: "IM", federation: f }));

  it("passes with 3+ federations and no >60%", () => {
    const opps = makeOpps(["GER", "GER", "GER", "USA", "FRA", "GER", "NOR", "ESP", "ITA"]);
    expect(checkFederationDiversity(opps).passed).toBe(true);
  });
  it("fails with only 1 federation", () => {
    const opps = makeOpps(["GER", "GER", "GER", "GER", "GER", "GER", "GER", "GER", "GER"]);
    expect(checkFederationDiversity(opps).passed).toBe(false);
  });
  it("fails when one federation exceeds 60%", () => {
    // 7 out of 9 = 77%
    const opps = makeOpps(["GER", "GER", "GER", "GER", "GER", "GER", "GER", "USA", "FRA"]);
    expect(checkFederationDiversity(opps).passed).toBe(false);
  });
  it("passes with exactly 2 federations for <9 games", () => {
    const opps = makeOpps(["GER", "GER", "GER", "USA", "USA", "USA", "USA"]);
    expect(checkFederationDiversity(opps).passed).toBe(true);
  });
});

describe("checkTitledOpponents", () => {
  const makeOpps = (titles: (string | null)[]): NormOpponent[] =>
    titles.map((t) => ({ ratingInternational: 2400, title: t, federation: "GER" }));

  it("passes GM norm with 3 GMs and 50%+ titled", () => {
    const opps = makeOpps(["GM", "GM", "GM", "IM", "FM", null, null, null, null]);
    expect(checkTitledOpponents(opps, "GM").passed).toBe(true);
  });
  it("fails GM norm with only 2 GMs", () => {
    const opps = makeOpps(["GM", "GM", "IM", "IM", "FM", null, null, null, null]);
    expect(checkTitledOpponents(opps, "GM").passed).toBe(false);
  });
  it("passes IM norm with 3 IM+ titled and 50%+ titled", () => {
    const opps = makeOpps(["GM", "IM", "IM", "FM", null, null, null]);
    expect(checkTitledOpponents(opps, "IM").passed).toBe(true);
  });
  it("passes WGM norm with 3 titled opponents", () => {
    const opps = makeOpps(["IM", "WGM", "FM", null, null, null, null]);
    expect(checkTitledOpponents(opps, "WGM").passed).toBe(true);
  });
});

describe("checkPerformanceThreshold", () => {
  it("passes GM with 2600", () => {
    expect(checkPerformanceThreshold(2600, "GM").passed).toBe(true);
  });
  it("fails GM with 2599", () => {
    expect(checkPerformanceThreshold(2599, "GM").passed).toBe(false);
  });
  it("passes IM with 2450", () => {
    expect(checkPerformanceThreshold(2450, "IM").passed).toBe(true);
  });
  it("passes WGM with 2400", () => {
    expect(checkPerformanceThreshold(2400, "WGM").passed).toBe(true);
  });
  it("passes WIM with 2250", () => {
    expect(checkPerformanceThreshold(2250, "WIM").passed).toBe(true);
  });
});

describe("calculatePerformanceRating", () => {
  it("returns 0 for empty opponents", () => {
    expect(calculatePerformanceRating(0, [])).toBe(0);
  });

  it("returns average rating for 50% score (dp=0)", () => {
    const opponents = [2400, 2500, 2600];
    // 1.5 / 3 = 0.5 → dp = 0, so performance = average = 2500
    expect(calculatePerformanceRating(1.5, opponents)).toBe(2500);
  });

  it("returns higher than average for >50% score", () => {
    const opponents = [2400, 2500, 2600];
    const avg = 2500;
    // 2 / 3 ≈ 0.667 → dp > 0, so performance > average
    const perf = calculatePerformanceRating(2, opponents);
    expect(perf).toBeGreaterThan(avg);
  });
});

describe("calculateNormEligibility", () => {
  it("detects GM norm for a qualifying performance", () => {
    const player = { name: "Test GM", id: "p1", ratingInternational: 2550, sex: "m" };
    const opponents: NormOpponent[] = [
      { ratingInternational: 2600, title: "GM", federation: "USA" },
      { ratingInternational: 2580, title: "GM", federation: "FRA" },
      { ratingInternational: 2560, title: "GM", federation: "GER" },
      { ratingInternational: 2500, title: "IM", federation: "ESP" },
      { ratingInternational: 2480, title: "IM", federation: "NOR" },
      { ratingInternational: 2470, title: "FM", federation: "ITA" },
      { ratingInternational: 2450, title: "FM", federation: "NED" },
      { ratingInternational: 2440, title: "FM", federation: "SWE" },
      { ratingInternational: 2430, title: null, federation: "POL" },
    ];
    // Score 7/9 against avg ~2501 → performance ~2700+
    const result = calculateNormEligibility(player, opponents, 7);
    const gmNorm = result.norms.find((n) => n.normType === "GM");
    expect(gmNorm).toBeDefined();
    expect(gmNorm!.achieved).toBe(true);
  });

  it("checks WGM/WIM norms for female players", () => {
    const player = { name: "Test WGM", id: "p2", ratingInternational: 2200, sex: "w" };
    const opponents: NormOpponent[] = [
      { ratingInternational: 2400, title: "IM", federation: "USA" },
      { ratingInternational: 2350, title: "IM", federation: "FRA" },
      { ratingInternational: 2300, title: "FM", federation: "GER" },
      { ratingInternational: 2280, title: null, federation: "ESP" },
      { ratingInternational: 2260, title: null, federation: "NOR" },
      { ratingInternational: 2250, title: null, federation: "ITA" },
      { ratingInternational: 2240, title: null, federation: "NED" },
    ];
    const result = calculateNormEligibility(player, opponents, 5.5);
    // Female players get checked for GM, IM, WGM, WIM
    expect(result.norms.length).toBe(4);
  });

  it("only checks GM/IM for male players", () => {
    const player = { name: "Test IM", id: "p3", ratingInternational: 2300, sex: "m" };
    const opponents: NormOpponent[] = Array(7).fill(null).map((_, i) => ({
      ratingInternational: 2300,
      title: null,
      federation: ["USA", "FRA", "GER", "ESP", "NOR", "ITA", "NED"][i],
    }));
    const result = calculateNormEligibility(player, opponents, 3.5);
    expect(result.norms.length).toBe(2);
    expect(result.norms.map((n) => n.normType)).toEqual(["GM", "IM"]);
  });
});

describe("collectNormGames", () => {
  const playersById = new Map([
    ["hero", { ratingInternational: 2300, title: null, federation: "GER" }],
    ["a", { ratingInternational: 2400, title: "IM", federation: "USA" }],
    // Withdrew after round 2 — the game was played and is norm-relevant.
    ["w", { ratingInternational: 2450, title: "GM", federation: "FRA" }],
    ["b", { ratingInternational: 2350, title: null, federation: "ESP" }],
  ]);
  const rounds = [
    { pairings: [{ whitePlayerId: "hero", blackPlayerId: "a", result: "WHITE_WIN" }] },
    { pairings: [{ whitePlayerId: "w", blackPlayerId: "hero", result: "DRAW" }] },
    { pairings: [{ whitePlayerId: "hero", blackPlayerId: "b", result: "WHITE_WIN_FORFEIT" }] },
    { pairings: [{ whitePlayerId: "hero", blackPlayerId: null, result: "BYE" }] },
    { pairings: [{ whitePlayerId: "b", blackPlayerId: "hero", result: "NOT_PLAYED" }] },
  ];

  it("counts games against a withdrawn opponent", () => {
    const { opponents, score } = collectNormGames("hero", rounds, playersById);
    expect(opponents).toEqual([
      { ratingInternational: 2400, title: "IM", federation: "USA" },
      { ratingInternational: 2450, title: "GM", federation: "FRA" },
    ]);
    expect(score).toBe(1.5);
  });

  it("collects the withdrawn player's own games", () => {
    const { opponents, score } = collectNormGames("w", rounds, playersById);
    expect(opponents).toEqual([
      { ratingInternational: 2300, title: null, federation: "GER" },
    ]);
    expect(score).toBe(0.5);
  });

  it("skips forfeits, byes and unplayed games", () => {
    expect(collectNormGames("b", rounds, playersById)).toEqual({
      opponents: [],
      score: 0,
    });
  });

  it("skips a game whose opponent is not in the lookup", () => {
    const partial = new Map([...playersById].filter(([id]) => id !== "a"));
    expect(collectNormGames("hero", rounds.slice(0, 1), partial)).toEqual({
      opponents: [],
      score: 0,
    });
  });
});
