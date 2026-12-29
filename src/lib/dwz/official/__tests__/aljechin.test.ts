// Port of portal64godwz `internal/utils/rating_test.go` — Aljechin vectors.

import { describe, expect, it } from "vitest";

import {
  aljechinCalculate,
  aljechinCalculateNewRatings,
  aljechinHandleIgnoredPlayers,
  aljechinMainIteration,
  aljechinPrepare,
  aljechinStage1,
  calculateAljechinDampening,
  createAljechinCalculator,
} from "../aljechin";
import { buildOfficialLookupTable } from "../lookup-table";
import { createOfficialPlayerGameData } from "../types";
import type { OfficialGameData } from "../types";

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

describe("createAljechinCalculator (TestNewAljechinCalculator_Defaults)", () => {
  it("uses 30 iterations, roundTo 2, debug off and keeps the table reference", () => {
    const table = buildOfficialLookupTable();
    const calculator = createAljechinCalculator(table);
    expect(calculator.maxIterations).toBe(30);
    expect(calculator.roundTo).toBe(2);
    expect(calculator.debugEnabled).toBe(false);
    expect(calculator.lookupTable).toBe(table);
  });
});

describe("aljechinPrepare (TestAljechin_Prepare_JCoefficientByAge)", () => {
  it("uses the 18/25 age brackets with 8/12/18", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const players = [
      createOfficialPlayerGameData({ id: 1, age: 12 }),
      createOfficialPlayerGameData({ id: 2, age: 18 }),
      createOfficialPlayerGameData({ id: 3, age: 22 }),
      createOfficialPlayerGameData({ id: 4, age: 25 }),
      createOfficialPlayerGameData({ id: 5, age: 50 }),
    ];
    aljechinPrepare(calculator, players);
    expect(players[0].jCoefficient).toBe(8);
    expect(players[1].jCoefficient).toBe(8);
    expect(players[2].jCoefficient).toBe(12);
    expect(players[3].jCoefficient).toBe(12);
    expect(players[4].jCoefficient).toBe(18);
  });
});

describe("aljechinStage1", () => {
  it("gives average + 600 on a perfect score (TestAljechinStage1_PerfectScore_AveragePlus600)", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      games: makeGames(5, 1500, 1.0),
    });
    aljechinStage1(calculator, [player]);
    expect(player.newRating).toBe(2100);
  });

  it("needs only 4 rated opponents (TestAljechinStage1_NeedsFourGames)", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const three = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      games: makeGames(3, 1500, 1.0),
    });
    aljechinStage1(calculator, [three]);
    expect(three.newRating).toBe(0);

    const four = createOfficialPlayerGameData({
      id: 2,
      oldRating: 0,
      games: makeGames(4, 1500, 1.0),
    });
    aljechinStage1(calculator, [four]);
    expect(four.newRating).not.toBe(0);
    expect(four.newRating).toBe(2100);
  });

  it("damps the PE contribution by 0.9 on a normal score", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    // 1 win + 3 losses vs 1500 → 25% → PE(0.25) = -190 → 1500 + (-190·0.9).
    const games: OfficialGameData[] = [
      { opponentId: 10, opponentRating: 1500, result: 1.0 },
      { opponentId: 11, opponentRating: 1500, result: 0.0 },
      { opponentId: 12, opponentRating: 1500, result: 0.0 },
      { opponentId: 13, opponentRating: 1500, result: 0.0 },
    ];
    const player = createOfficialPlayerGameData({ id: 1, oldRating: 0, games });
    aljechinStage1(calculator, [player]);
    expect(player.newRating).toBe(1329); // 1500 + round(-190 * 0.9) = 1500 - 171
    expect(player.gamesCount).toBe(4);
    expect(player.points).toBe(1);
  });

  it("skips rated players and zero-point scores", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const rated = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(5, 1500, 1.0),
    });
    const scoreless = createOfficialPlayerGameData({
      id: 2,
      oldRating: 0,
      games: makeGames(5, 1500, 0.0),
    });
    aljechinStage1(calculator, [rated, scoreless]);
    expect(rated.newRating).toBe(0);
    expect(scoreless.newRating).toBe(0);
  });
});

describe("aljechinMainIteration", () => {
  it("applies a single damped linear step and skips unrated opponents", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const games: OfficialGameData[] = [
      ...makeGames(4, 1500, 1.0),
      { opponentId: 200, opponentRating: 0, result: 1.0 }, // skipped
    ];
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1800,
      games,
    });
    aljechinMainIteration(calculator, [player]);
    // diff +300 → table probability 0.85 → expected 3.4, actual 4.0
    // scoreDiff = 0.6/4 = 0.15 → trunc(0.15 · 400 · 0.08) = trunc(4.8) = 4
    expect(player.gamesCount).toBe(4);
    expect(player.points).toBe(4);
    expect(player.expectedScore).toBe(3.4);
    expect(player.newRating).toBe(1804);
  });

  it("does nothing when nobody has a rating", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      games: makeGames(4, 1500, 1.0),
    });
    aljechinMainIteration(calculator, [player]);
    expect(player.newRating).toBe(0);
  });
});

describe("calculateAljechinDampening (TestAljechinDampening)", () => {
  const cases: [string, number, number, number][] = [
    ["new_player", 0, 5, 0.2],
    ["low_rated", 1400, 5, 0.12],
    ["experienced", 1800, 5, 0.08],
    ["new_player_many_games", 0, 9, 0.2 * 1.1],
    ["low_rated_many_games", 1400, 9, 0.12 * 1.1],
    ["experienced_many_games", 1800, 9, 0.08 * 1.1],
  ];

  it.each(cases)("%s", (_name, oldRating, gameCount, expected) => {
    expect(calculateAljechinDampening({ oldRating }, gameCount)).toBeCloseTo(
      expected,
      12,
    );
  });
});

describe("aljechinHandleIgnoredPlayers (TestAljechinHandleIgnored)", () => {
  it("ignores unrated players with fewer than 4 games", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      gamesCount: 2,
      oldRating: 0,
      newRating: 0,
    });
    aljechinHandleIgnoredPlayers(calculator, [player]);
    expect(player.isIgnored).toBe(true);
  });

  it("keeps a player with exactly 4 games", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({ id: 1, gamesCount: 4 });
    aljechinHandleIgnoredPlayers(calculator, [player]);
    expect(player.isIgnored).toBe(false);
  });
});

describe("aljechinCalculateNewRatings", () => {
  it("rebases new players below 750 (TestAljechinCalculateNewRatings_LowRebase)", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 0,
      newRating: 300,
    });
    aljechinCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(780); // 750 + 300/10
  });

  it("clamps rated players to 100 (TestAljechinCalculateNewRatings_MinClamp)", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      newRating: 50,
    });
    aljechinCalculateNewRatings(calculator, [player]);
    expect(player.newRating).toBe(100);
  });
});

describe("aljechinCalculate (TestAljechinCalculate_EmptySliceIsNoop)", () => {
  it("is a no-op on empty input", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    expect(() => aljechinCalculate(calculator, null)).not.toThrow();
    expect(() => aljechinCalculate(calculator, [])).not.toThrow();
  });

  it("runs the full pipeline for a rated player", () => {
    const calculator = createAljechinCalculator(buildOfficialLookupTable());
    const player = createOfficialPlayerGameData({
      id: 1,
      age: 30,
      oldRating: 1800,
      games: makeGames(4, 1500, 1.0),
    });
    aljechinCalculate(calculator, [player]);
    expect(player.jCoefficient).toBe(18);
    expect(player.isIgnored).toBe(false);
    expect(player.newRating).toBe(1804);
  });
});
