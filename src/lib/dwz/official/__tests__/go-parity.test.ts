// Cross-validation against the ACTUAL Go implementation.
//
// Every expected value below was produced by compiling portal64godwz's
// `internal/utils/rating.go` verbatim (package renamed to `main`, no other
// edits) and printing the results with `go run`. If a refactor of this port
// ever changes one of these numbers, the port has diverged from the engine it
// is supposed to reproduce — fix the port, not the expectation.

import { describe, expect, it } from "vitest";

import {
  botwinnikCalculate,
  botwinnikCalculateNewRatings,
  botwinnikMainIteration,
  botwinnikStage1,
  createBotwinnikCalculator,
} from "../botwinnik";
import {
  aljechinCalculate,
  aljechinMainIteration,
  aljechinStage1,
  createAljechinCalculator,
} from "../aljechin";
import { goFormatFixed } from "../go-numerics";
import {
  buildOfficialLookupTable,
  getOfficialPERating,
  getOfficialProbability,
} from "../lookup-table";
import { calculateOfficialPerformanceRating } from "../performance";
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

const table = buildOfficialLookupTable();

describe("Go parity — lookup table", () => {
  it("matches map sizes and the missing 1.00 key", () => {
    expect(table.probabilityMap.size).toBe(1801);
    expect(table.peRatingMap.size).toBe(100);
    expect(table.peRatingMap.has("1.00")).toBe(false);
  });

  it("matches PE values", () => {
    expect(getOfficialPERating(table, 0.0)).toBe(-677);
    expect(getOfficialPERating(table, 1.0)).toBe(677);
    expect(getOfficialPERating(table, 0.5)).toBe(0);
    expect(getOfficialPERating(table, 0.25)).toBe(-190);
    expect(getOfficialPERating(table, 0.75)).toBe(190);
    expect(getOfficialPERating(table, 0.12)).toBe(-346);
    expect(getOfficialPERating(table, 0.13)).toBe(-330);
    expect(getOfficialPERating(table, 0.125)).toBe(-346); // half-to-even tie
    expect(getOfficialPERating(table, 0.1)).toBe(-381);
    expect(getOfficialPERating(table, 0.86)).toBe(315);
    expect(getOfficialPERating(table, 0.52)).toBe(13);
  });

  it("matches probabilities", () => {
    expect(getOfficialProbability(table, 0)).toBe(0.5);
    expect(getOfficialProbability(table, 300)).toBe(0.85);
    expect(getOfficialProbability(table, 900)).toBe(0.99);
    expect(getOfficialProbability(table, -381)).toBe(0.1);
  });
});

describe("Go parity — fmt.Sprintf", () => {
  it("matches Go's formatter on the tie cases", () => {
    // go: fmt.Sprintf("%.2f|%.2f|%.2f|%.2f|%.0f|%.0f|%.2f|%.2f", …)
    //  → "0.12|0.62|0.38|0.01|2|4|-0.00|0.01"
    const actual = [
      goFormatFixed(0.125, 2),
      goFormatFixed(0.625, 2),
      goFormatFixed(0.375, 2),
      goFormatFixed(0.015, 2),
      goFormatFixed(2.5, 0),
      goFormatFixed(3.5, 0),
      goFormatFixed(-0.001, 2),
      goFormatFixed(0.005, 2),
    ].join("|");
    expect(actual).toBe("0.12|0.62|0.38|0.01|2|4|-0.00|0.01");
  });
});

describe("Go parity — Botwinnik", () => {
  it("stage1 perfect score → 2177", () => {
    const calculator = createBotwinnikCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      games: makeGames(6, 1500, 1.0),
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(2177);
  });

  it("stage1 50% score → 1500", () => {
    const calculator = createBotwinnikCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      games: [
        { opponentId: 10, opponentRating: 1500, result: 1.0 },
        { opponentId: 11, opponentRating: 1500, result: 1.0 },
        { opponentId: 12, opponentRating: 1500, result: 1.0 },
        { opponentId: 13, opponentRating: 1500, result: 0.0 },
        { opponentId: 14, opponentRating: 1500, result: 0.0 },
        { opponentId: 15, opponentRating: 1500, result: 0.0 },
      ],
    });
    botwinnikStage1(calculator, [player]);
    expect(player.newRating).toBe(1500);
  });

  it("full pipeline, unrated newcomer → 790", () => {
    const calculator = createBotwinnikCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      games: [
        { opponentId: 10, opponentRating: 1100, result: 0.5 },
        { opponentId: 11, opponentRating: 1100, result: 0.0 },
        { opponentId: 12, opponentRating: 1100, result: 0.0 },
        { opponentId: 13, opponentRating: 1100, result: 0.0 },
        { opponentId: 14, opponentRating: 1100, result: 0.0 },
      ],
    });
    botwinnikCalculate(calculator, [player]);
    expect(player.newRating).toBe(790);
  });

  it("full pipeline, rating floor → 100", () => {
    const calculator = createBotwinnikCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 150,
      games: makeGames(6, 1500, 0.0),
    });
    botwinnikCalculate(calculator, [player]);
    expect(player.newRating).toBe(100);
  });

  it("mainIteration runs the full 50-pass drift → 2499 / 501", () => {
    // Neither player converges (the ±900 clamp leaves a permanent ±6 drift),
    // so both ride the iteration cap. Exact values pin the cap semantics.
    const calculator = createBotwinnikCalculator(table);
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
    expect(over.newRating).toBe(2499);
    expect(under.newRating).toBe(501);
    expect(over.expectedScore).toBe(5.94);
  });

  it("mainIteration converges immediately on an all-draw card", () => {
    const calculator = createBotwinnikCalculator(table);
    const drawer = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1500,
      games: makeGames(6, 1500, 0.5),
    });
    botwinnikMainIteration(calculator, [drawer]);
    expect(drawer.newRating).toBe(1500);
    expect(drawer.expectedScore).toBe(3);
  });

  it("calculateNewRatings rebases 50 → 713 and 500 → 763", () => {
    const calculator = createBotwinnikCalculator(table);
    const low = createOfficialPlayerGameData({ id: 1, newRating: 50 });
    const mid = createOfficialPlayerGameData({ id: 2, newRating: 500 });
    botwinnikCalculateNewRatings(calculator, [low, mid]);
    expect(low.newRating).toBe(713);
    expect(mid.newRating).toBe(763);
  });
});

describe("Go parity — Aljechin", () => {
  it("stage1 perfect score → 2100", () => {
    const calculator = createAljechinCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      games: makeGames(5, 1500, 1.0),
    });
    aljechinStage1(calculator, [player]);
    expect(player.newRating).toBe(2100);
  });

  it("stage1 damped 25% score → 1329", () => {
    const calculator = createAljechinCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      games: [
        { opponentId: 10, opponentRating: 1500, result: 1.0 },
        { opponentId: 11, opponentRating: 1500, result: 0.0 },
        { opponentId: 12, opponentRating: 1500, result: 0.0 },
        { opponentId: 13, opponentRating: 1500, result: 0.0 },
      ],
    });
    aljechinStage1(calculator, [player]);
    expect(player.newRating).toBe(1329);
  });

  it("mainIteration skips the unrated opponent → 1804", () => {
    const calculator = createAljechinCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      oldRating: 1800,
      games: [
        ...makeGames(4, 1500, 1.0),
        { opponentId: 200, opponentRating: 0, result: 1.0 },
      ],
    });
    aljechinMainIteration(calculator, [player]);
    expect(player.newRating).toBe(1804);
    expect(player.gamesCount).toBe(4);
    expect(player.expectedScore).toBe(3.4);
  });

  it("full pipeline → 1804 with J=18", () => {
    const calculator = createAljechinCalculator(table);
    const player = createOfficialPlayerGameData({
      id: 1,
      age: 30,
      oldRating: 1800,
      games: makeGames(4, 1500, 1.0),
    });
    aljechinCalculate(calculator, [player]);
    expect(player.newRating).toBe(1804);
    expect(player.jCoefficient).toBe(18);
  });
});

describe("Go parity — CalculatePerformanceRating", () => {
  it("matches 2200 / 1800 / 1790", () => {
    expect(
      calculateOfficialPerformanceRating(
        [
          { opponentId: 1, opponentRating: 1800, result: 1.0 },
          { opponentId: 2, opponentRating: 1800, result: 1.0 },
        ],
        table,
      ),
    ).toBe(2200);
    expect(
      calculateOfficialPerformanceRating(
        [
          { opponentId: 1, opponentRating: 1800, result: 1.0 },
          { opponentId: 2, opponentRating: 1800, result: 0.0 },
        ],
        table,
      ),
    ).toBe(1800);
    expect(
      calculateOfficialPerformanceRating(
        [
          { opponentId: 1, opponentRating: 1600, result: 1.0 },
          { opponentId: 2, opponentRating: 1600, result: 1.0 },
          { opponentId: 3, opponentRating: 1600, result: 1.0 },
          { opponentId: 4, opponentRating: 1600, result: 0.0 },
        ],
        table,
      ),
    ).toBe(1790);
  });
});
