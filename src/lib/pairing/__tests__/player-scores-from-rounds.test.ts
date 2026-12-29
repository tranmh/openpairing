import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { playerScoresFromRounds } from "../player-scores-from-rounds";

// Shared cumulative-score helper behind club-protection thresholds in both
// Swiss round generation (round-generation/swiss.ts) and round regeneration
// (rounds/[roundNumber]/regenerate/route.ts). Before extraction both carried
// an identical inline ternary chain.

const game = (white: string, black: string | null, result: GameResult) => ({
  whitePlayerId: white,
  blackPlayerId: black,
  result,
});

describe("playerScoresFromRounds", () => {
  it("returns an empty map for no rounds", () => {
    expect(playerScoresFromRounds([]).size).toBe(0);
  });

  it("sums wins, draws and losses across rounds", () => {
    const scores = playerScoresFromRounds([
      { pairings: [game("a", "b", "WHITE_WIN"), game("c", "d", "DRAW")] },
      { pairings: [game("b", "c", "BLACK_WIN"), game("d", "a", "DRAW")] },
    ]);
    expect(scores.get("a")).toBe(1.5);
    expect(scores.get("b")).toBe(0);
    expect(scores.get("c")).toBe(1.5);
    expect(scores.get("d")).toBe(1);
  });

  it("credits forfeit wins to the winner only", () => {
    const scores = playerScoresFromRounds([
      { pairings: [game("a", "b", "WHITE_WIN_FORFEIT"), game("c", "d", "BLACK_WIN_FORFEIT")] },
    ]);
    expect(scores.get("a")).toBe(1);
    expect(scores.get("b")).toBe(0);
    expect(scores.get("c")).toBe(0);
    expect(scores.get("d")).toBe(1);
  });

  it("scores a double forfeit and an unplayed game 0 for both", () => {
    const scores = playerScoresFromRounds([
      { pairings: [game("a", "b", "DOUBLE_FORFEIT"), game("c", "d", "NOT_PLAYED")] },
    ]);
    expect([...scores.values()]).toEqual([0, 0, 0, 0]);
  });

  it("scores a forfeit draw (DRAW_FORFEIT) ½ for both", () => {
    const scores = playerScoresFromRounds([
      { pairings: [game("a", "b", "DRAW_FORFEIT")] },
    ]);
    expect(scores.get("a")).toBe(0.5);
    expect(scores.get("b")).toBe(0.5);
  });

  it("credits byes to the present player only", () => {
    const scores = playerScoresFromRounds([
      {
        pairings: [
          game("a", null, "BYE"),
          game("b", null, "HALF_POINT_BYE"),
          game("c", null, "ZERO_POINT_BYE"),
        ],
      },
    ]);
    expect(scores.get("a")).toBe(1);
    expect(scores.get("b")).toBe(0.5);
    expect(scores.get("c")).toBe(0);
    expect(scores.size).toBe(3);
  });
});
