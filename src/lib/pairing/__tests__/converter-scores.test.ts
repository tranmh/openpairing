import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  gameResultToScore,
  gameResultToBlackScore,
  roundsToPastGames,
  getPlayerRating,
  teamsToPairingInput,
  playersToPairingInput,
} from "../converter";

// Value-pinning tests for the enum→score mappings that feed the pairing
// engines. Existing suites only exercise these indirectly (via
// roundsToPastGames for a handful of results); a swapped-case mutant like
// DRAW→1 or WHITE_WIN→0.5 in gameResultToScore would survive them.

describe("gameResultToScore — full enum table (white's perspective)", () => {
  const table: Array<[GameResult, number]> = [
    ["WHITE_WIN", 1],
    ["WHITE_WIN_FORFEIT", 1],
    ["BYE", 1],
    ["DRAW", 0.5],
    ["DRAW_FORFEIT", 0.5],
    ["HALF_POINT_BYE", 0.5],
    ["BLACK_WIN", 0],
    ["BLACK_WIN_FORFEIT", 0],
    ["DOUBLE_FORFEIT", 0],
    ["ZERO_POINT_BYE", 0],
    ["NOT_PLAYED", 0],
  ];

  it.each(table)("%s → %d", (result, expected) => {
    expect(gameResultToScore(result)).toBe(expected);
  });
});

describe("gameResultToBlackScore — full enum table (black's perspective)", () => {
  // NOT simply 1 - white score: DOUBLE_FORFEIT / NOT_PLAYED score 0 for both,
  // and bye-style results have no black player (0 by convention).
  const table: Array<[GameResult, number]> = [
    ["BLACK_WIN", 1],
    ["BLACK_WIN_FORFEIT", 1],
    ["DRAW", 0.5],
    ["DRAW_FORFEIT", 0.5],
    ["WHITE_WIN", 0],
    ["WHITE_WIN_FORFEIT", 0],
    ["DOUBLE_FORFEIT", 0],
    ["NOT_PLAYED", 0],
    ["BYE", 0],
    ["HALF_POINT_BYE", 0],
    ["ZERO_POINT_BYE", 0],
  ];

  it.each(table)("%s → %d", (result, expected) => {
    expect(gameResultToBlackScore(result)).toBe(expected);
  });
});

describe("roundsToPastGames — bye rows and empty rounds", () => {
  it("maps a bye pairing (blackPlayerId null) to black:'' with the bye's score", () => {
    const [games] = roundsToPastGames([
      {
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
          { whitePlayerId: "p2", blackPlayerId: null, result: "HALF_POINT_BYE" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "ZERO_POINT_BYE" },
        ],
      },
    ]);
    expect(games).toEqual([
      { white: "p1", black: "", result: 1, blackScore: 0 },
      { white: "p2", black: "", result: 0.5, blackScore: 0 },
      { white: "p3", black: "", result: 0, blackScore: 0 },
    ]);
  });

  it("preserves round order and produces one inner array per round", () => {
    const rounds = roundsToPastGames([
      { pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] },
      { pairings: [] }, // round exists but has no pairings yet
      { pairings: [{ whitePlayerId: "b", blackPlayerId: "a", result: "DRAW" }] },
    ]);
    expect(rounds).toHaveLength(3);
    expect(rounds[0]).toEqual([{ white: "a", black: "b", result: 1, blackScore: 0 }]);
    expect(rounds[1]).toEqual([]);
    expect(rounds[2]).toEqual([{ white: "b", black: "a", result: 0.5, blackScore: 0.5 }]);
  });

  it("returns [] for zero rounds", () => {
    expect(roundsToPastGames([])).toEqual([]);
  });

  it("maps forfeit results to their point values and marks them unplayed (RISK-004)", () => {
    const [games] = roundsToPastGames([
      {
        pairings: [
          { whitePlayerId: "w1", blackPlayerId: "b1", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "w2", blackPlayerId: "b2", result: "BLACK_WIN_FORFEIT" },
        ],
      },
    ]);
    expect(games[0]).toEqual({ white: "w1", black: "b1", result: 1, blackScore: 0, unplayed: true });
    expect(games[1]).toEqual({ white: "w2", black: "b2", result: 0, blackScore: 1, unplayed: true });
  });
});

describe("getPlayerRating — remaining sortingDisplay branches", () => {
  it("NATIONAL_RATING and NATIONAL_RATING_ONLY return the national rating", () => {
    expect(getPlayerRating(1800, 2200, "NATIONAL_RATING")).toBe(1800);
    expect(getPlayerRating(1800, 2200, "NATIONAL_RATING_ONLY")).toBe(1800);
    // even when 0 — no silent fallback to the other rating
    expect(getPlayerRating(0, 2200, "NATIONAL_RATING")).toBe(0);
  });

  it("INTERNATIONAL_RATING and INTERNATIONAL_RATING_ONLY return the international rating", () => {
    expect(getPlayerRating(1800, 2200, "INTERNATIONAL_RATING")).toBe(2200);
    expect(getPlayerRating(1800, 2200, "INTERNATIONAL_RATING_ONLY")).toBe(2200);
    expect(getPlayerRating(1800, 0, "INTERNATIONAL_RATING")).toBe(0);
  });

  it("RATING_MAX takes the max, including when one side is 0", () => {
    expect(getPlayerRating(0, 2100, "RATING_MAX")).toBe(2100);
    expect(getPlayerRating(1900, 0, "RATING_MAX")).toBe(1900);
    expect(getPlayerRating(0, 0, "RATING_MAX")).toBe(0);
  });
});

describe("playersToPairingInput — degenerate inputs", () => {
  it("returns [] for an empty player list", () => {
    expect(playersToPairingInput([], "NATIONAL_RATING")).toEqual([]);
  });

  it("preserves input order (pairing numbers derive from array position)", () => {
    const out = playersToPairingInput(
      [
        { id: "low", ratingNational: 1000, ratingInternational: 0 },
        { id: "high", ratingNational: 2400, ratingInternational: 0 },
      ],
      "NATIONAL_RATING",
    );
    expect(out.map((p) => p.id)).toEqual(["low", "high"]);
  });
});

describe("teamsToPairingInput — board-cap filtering and averaging edges", () => {
  const member = (boardNumber: number, ratingNational: number) => ({
    boardNumber,
    player: { ratingNational, ratingInternational: 0 },
  });

  it("excludes members above boardCount from the average", () => {
    const out = teamsToPairingInput(
      [{ id: "t1", members: [member(1, 2000), member(2, 1800), member(3, 1000)] }],
      2,
      "NATIONAL_RATING",
    );
    // (2000 + 1800) / 2 — board 3 reserve is ignored
    expect(out[0].rating).toBe(1900);
  });

  it("members numbered above the cap move up when the boards above them are empty (the lineup seats them)", () => {
    const out = teamsToPairingInput(
      [{ id: "t1", members: [member(3, 2000), member(4, 1900)] }],
      2,
      "NATIONAL_RATING",
    );
    expect(out[0].rating).toBe(1950);
  });

  it("team with zero members gets rating 0 (no division by zero)", () => {
    const out = teamsToPairingInput([{ id: "t1", members: [] }], 4, "NATIONAL_RATING");
    expect(out[0].rating).toBe(0);
  });

  it("rounds the average to the nearest integer (Math.round)", () => {
    const out = teamsToPairingInput(
      [{ id: "t1", members: [member(1, 2001), member(2, 2000)] }],
      2,
      "NATIONAL_RATING",
    );
    // 4001 / 2 = 2000.5 → 2001
    expect(out[0].rating).toBe(2001);
  });
});
