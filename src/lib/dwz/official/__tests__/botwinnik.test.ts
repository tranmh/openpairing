// Port of portal64godwz `internal/utils/rating_test.go` — Botwinnik vectors.

import { describe, expect, it } from "vitest";

import {
  botwinnikCalculate,
  botwinnikCalculateNewRatings,
  botwinnikHandleIgnoredPlayers,
  botwinnikMainIteration,
  botwinnikPrepare,
  botwinnikStage1,
  createBotwinnikCalculator,
} from "../botwinnik";
import { buildOfficialLookupTable } from "../lookup-table";
import { createOfficialPlayerGameData } from "../types";
import type { OfficialGameData } from "../types";

/** Port of the Go test helper `makeGames`. */
function makeGames(
  n: number,
  opponentRating: number,
  result: number,
): OfficialGameData[] {
  return Array.from({ length: n }, (_, i) => ({
    opponentId: 100 + i,
    opponentRating,
    result,
  }));
}

describe("createBotwinnikCalculator (TestNewBotwinnikCalculator_Defaults)", () => {
  it("uses 50 iterations, roundTo 2, debug off and keeps the table reference", () => {
    const table = buildOfficialLookupTable();
    const calculator = createBotwinnikCalculator(table);
    expect(calculator.maxIterations).toBe(50);
    expect(calculator.roundTo).toBe(2);
    expect(calculator.debugEnabled).toBe(false);
    expect(calculator.lookupTable).toBe(table);
  });
});

describe("botwinnikPrepare (TestBotwinnik_Prepare_JCoefficientByAge)", () => {
  it("assigns J by age bracket and resets per-run state", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const players = [
      createOfficialPlayerGameData({ id: 1, age: 15, oldRating: 1500 }),
      createOfficialPlayerGameData({ id: 2, age: 20, oldRating: 1500 }),
      createOfficialPlayerGameData({ id: 3, age: 22, oldRating: 1500 }),
      createOfficialPlayerGameData({ id: 4, age: 25, oldRating: 1500 }),
      createOfficialPlayerGameData({ id: 5, age: 40, oldRating: 1500 }),
    ];
    botwinnikPrepare(calculator, players);

    expect(players[0].jCoefficient).toBe(5); // age ≤ 20 → 5
    expect(players[1].jCoefficient).toBe(5); // age == 20 → 5
    expect(players[2].jCoefficient).toBe(10); // age 21-25 → 10
    expect(players[3].jCoefficient).toBe(10); // age == 25 → 10
    expect(players[4].jCoefficient).toBe(15); // age > 25 → 15

    for (const player of players) {
      expect(player.newRating).toBe(0);
      expect(player.isIgnored).toBe(false);
    }
  });
});

describe("botwinnikStage1", () => {
  it("skips already-rated players (TestBotwinnikStage1_SkipsRatedPlayer)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(6, 1500, 1.0),
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(0);
  });

  it("needs 5 rated opponents (TestBotwinnikStage1_NotEnoughRatedOpponents)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      games: makeGames(4, 1500, 1.0),
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(0);
  });

  it("skips a zero-point score (TestBotwinnikStage1_NoPoints)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      games: makeGames(6, 1500, 0.0),
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(0);
  });

  it("gives average + 677 on a perfect score (TestBotwinnikStage1_PerfectScore_AveragePlus677)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      games: makeGames(6, 1500, 1.0),
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(2177);
    expect(player.gamesCount).toBe(6);
    expect(player.points).toBe(6.0);
  });

  it("lands near the opponent average at 50% (TestBotwinnikStage1_NormalScore)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1500, result: 1.0 },
      { opponentId: 11, opponentRating: 1500, result: 1.0 },
      { opponentId: 12, opponentRating: 1500, result: 1.0 },
      { opponentId: 13, opponentRating: 1500, result: 0.0 },
      { opponentId: 14, opponentRating: 1500, result: 0.0 },
      { opponentId: 15, opponentRating: 1500, result: 0.0 },
    ];
    const player = createOfficialPlayerGameData({ id: 1, oldRating: 0, games });
    botwinnikStage1(calculator, [player]);
    expect(Math.abs(player.newRating - 1500)).toBeLessThanOrEqual(10);
  });
});

describe("botwinnikCalculate", () => {
  it("is a no-op on empty input (TestBotwinnikCalculate_EmptySliceIsNoop)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    expect(() => botwinnikCalculate(calculator, null)).not.toThrow();
    expect(() => botwinnikCalculate(calculator, [])).not.toThrow();
  });

  it("never drops a rating below 100 (TestBotwinnikCalculate_MinRatingClamp)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 150,
      games: makeGames(6, 1500, 0.0),
    });
    botwinnikCalculate(calculator, [player]);
    expect(player.newRating).toBeGreaterThanOrEqual(100);
  });

  it("rebases low new-player ratings onto 700 + R/8 (TestBotwinnikCalculate_NewPlayerLowRatingAdjustment)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1100, result: 0.5 },
      { opponentId: 11, opponentRating: 1100, result: 0.0 },
      { opponentId: 12, opponentRating: 1100, result: 0.0 },
      { opponentId: 13, opponentRating: 1100, result: 0.0 },
      { opponentId: 14, opponentRating: 1100, result: 0.0 },
    ];
    const player = createOfficialPlayerGameData({ id: 1, oldRating: 0, games });
    botwinnikCalculate(calculator, [player]);
    expect(player.newRating).toBeGreaterThanOrEqual(100);
    expect(player.newRating).toBeGreaterThanOrEqual(700);
    expect(player.newRating).toBeLessThan(800);
  });
});

describe("botwinnikHandleIgnoredPlayers (TestBotwinnikHandleIgnored)", () => {
  it("ignores unrated players with fewer than 5 games", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      gamesCount: 3,
      oldRating: 0,
      newRating: 0,
    });
    botwinnikHandleIgnoredPlayers(calculator, [player]);
    expect(player.isIgnored).toBe(true);
  });

  it("leaves rated or sufficiently-played players alone", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const rated = createOfficialPlayerGameData({
      id: 1,
      gamesCount: 3,
      oldRating: 1500,
    });
    const played = createOfficialPlayerGameData({ id: 2, gamesCount: 5 });
    botwinnikHandleIgnoredPlayers(calculator, [rated, played]);
    expect(rated.isIgnored).toBe(false);
    expect(played.isIgnored).toBe(false);
  });
});

describe("botwinnikCalculateNewRatings", () => {
  it("clamps to 100 for rated players", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      newRating: 50,
    });
    botwinnikCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(100);
  });

  it("rebases unrated players below 800 (clamp runs first: 100 → 713)", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      newRating: 50,
    });
    botwinnikCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(713); // 700 + round(100/8)
  });

  it("uses Go rounding for 700 + R/8", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      newRating: 500,
    });
    botwinnikCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(763); // 700 + round(62.5) = 700 + 63
  });

  it("skips ignored players entirely", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      isIgnored: true,
      newRating: 0,
    });
    botwinnikCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(0);
  });
});

describe("botwinnikMainIteration", () => {
  it("does nothing when nobody has a rating", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      games: makeGames(3, 0, 1.0),
    });
    botwinnikMainIteration(calculator, [player]);
    expect(player.newRating).toBe(0);
    expect(player.gamesCount).toBe(0);
  });

  it("raises a rating after overperforming and lowers it after underperforming", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const over = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(6, 1500, 1.0),
    });
    const under = createOfficialPlayerGameData({
      id: 2,
      oldRating: 1500,
      games: makeGames(6, 1500, 0.0),
    });
    botwinnikMainIteration(calculator, [over, under]);
    expect(over.newRating).toBeGreaterThan(1500);
    expect(under.newRating).toBeLessThan(1500);
    expect(over.gamesCount).toBe(6);
    expect(over.points).toBe(6);
    // expectedScore reflects the LAST pass, not the first: by then the rating
    // has climbed past the ±900 clamp, so We = 6 × 0.99.
    expect(over.expectedScore).toBeCloseTo(5.94, 6);
  });

  it("records the first pass's expected score when it converges immediately", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    const drawer = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(6, 1500, 0.5),
    });
    botwinnikMainIteration(calculator, [drawer]);
    expect(drawer.expectedScore).toBeCloseTo(3, 6);
    expect(drawer.newRating).toBe(1500); // W == We → PE("0.50") == 0
  });

  it("resolves unrated opponents from the shared rating map", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    // Player 2 is unrated but participates (rating 0 in the games of player 1).
    const rated = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: [{ opponentId: 2, opponentRating: 0, result: 1.0 }],
    });
    const unratedButSeeded = createOfficialPlayerGameData({
      id: 2,
      oldRating: 0,
      newRating: 1400, // came out of stage1
      games: [{ opponentId: 1, opponentRating: 1500, result: 0.0 }],
    });
    botwinnikMainIteration(calculator, [rated, unratedButSeeded]);
    expect(rated.gamesCount).toBe(1); // the unrated opponent was resolved
    expect(unratedButSeeded.gamesCount).toBe(1);
  });

  it("terminates under the iteration cap even without convergence", () => {
    const calculator = createBotwinnikCalculator(buildOfficialLookupTable());
    calculator.maxIterations = 3;
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(9, 1200, 1.0),
    });
    expect(() => botwinnikMainIteration(calculator, [player])).not.toThrow();
    expect(player.newRating).toBeGreaterThan(0);
  });
});
