import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { buildContext } from "../context";
import { calculateBuchholz } from "../buchholz";
import { calculateSonnebornBerger } from "../sonneborn-berger";
import { calculatePerformance } from "../performance";
import {
  getPlayerScore,
  getScoreForBlack,
  getScoreForWhite,
  isForfeit,
  isNonForfeitWin,
} from "../score";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

// "Kampfloses Remis" (Swiss-Manager "½K-½K"): both players are credited the
// draw value but the game was NOT played — every tiebreak that excludes
// forfeits must exclude it too.
const DRAW_FORFEIT: GameResult = "DRAW_FORFEIT";

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(id: string, rank: number, ratingNational: number): PlayerData {
  return {
    id,
    name: id,
    ratingNational,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  };
}

describe("DRAW_FORFEIT scoring", () => {
  it("credits half a point to each side (default 1/½/0 system)", () => {
    expect(getScoreForWhite(DRAW_FORFEIT)).toBe(0.5);
    expect(getScoreForBlack(DRAW_FORFEIT)).toBe(0.5);
    expect(getPlayerScore(DRAW_FORFEIT, true)).toBe(0.5);
    expect(getPlayerScore(DRAW_FORFEIT, false)).toBe(0.5);
  });

  it("uses the draw value of custom points systems", () => {
    expect(getPlayerScore(DRAW_FORFEIT, true, "MATCH_POINTS_2_1_0")).toBe(1);
    expect(getPlayerScore(DRAW_FORFEIT, false, "MATCH_POINTS_2_1_0")).toBe(1);
    expect(getPlayerScore(DRAW_FORFEIT, true, "GAME_POINTS_3_1_0")).toBe(1);
    expect(getPlayerScore(DRAW_FORFEIT, false, "GAME_POINTS_3_1_0")).toBe(1);
  });

  it("is a forfeit (unplayed game) and never a non-forfeit win", () => {
    expect(isForfeit(DRAW_FORFEIT)).toBe(true);
    expect(isNonForfeitWin(DRAW_FORFEIT, true)).toBe(false);
    expect(isNonForfeitWin(DRAW_FORFEIT, false)).toBe(false);
  });
});

describe("DRAW_FORFEIT in tiebreaks — treated as an unplayed game", () => {
  // A (1800) vs B (1600): R1 forfeit draw.  A beats C in R2, D beats B in R2.
  // Scores: A = 1.5, B = 0.5, C = 0, D = 1. B's score differs from A's own
  // score, so "virtual opponent" and "real opponent" give different values.
  const players = [
    makePlayer("A", 1, 1800),
    makePlayer("B", 2, 1600),
    makePlayer("C", 3, 1400),
    makePlayer("D", 4, 1200),
  ];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "A", blackPlayerId: "B", result: DRAW_FORFEIT },
        { whitePlayerId: "C", blackPlayerId: "D", result: "DOUBLE_FORFEIT" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "A", blackPlayerId: "C", result: "WHITE_WIN" },
        { whitePlayerId: "B", blackPlayerId: "D", result: "BLACK_WIN" },
      ],
    },
  ];
  const ctx = buildContext(players, rounds, SETTINGS);

  it("counts the ½ point in each player's total", () => {
    expect(ctx.playerScores.get("A")).toBe(1.5);
    expect(ctx.playerScores.get("B")).toBe(0.5);
  });

  it("marks the opponent entry as a forfeit", () => {
    const opp = ctx.playerOpponents.get("A")!.find((o) => o.opponentId === "B")!;
    expect(opp.isForfeit).toBe(true);
  });

  it("Buchholz replaces the forfeit-draw opponent with a dummy capped by that opponent (C.07 16.4.1)", () => {
    // R1 unplayed → dummy = min(own 1.5, B's 0.5) = 0.5; R2 opponent C = 0 → 0.5
    expect(calculateBuchholz(ctx, "A", {})).toBe(0.5);
    // The former own-score convention ("unplayed as: own score") → 1.5
    expect(calculateBuchholz(ctx, "A", { unplayedAs: "own_score" })).toBe(1.5);
  });

  it("Sonneborn-Berger treats the forfeit draw as a draw against the capped dummy", () => {
    // R1 unplayed → 0.5 × min(own 1.5, B 0.5) = 0.25; R2 win over C (score 0) = 0.
    expect(calculateSonnebornBerger(ctx, "A", {})).toBe(0.25);
  });

  it("performance ignores the forfeit-draw opponent's rating", () => {
    // Only the played win over C (1400) counts → same as a 1-game performance vs C.
    const onlyC = buildContext(
      players,
      [
        {
          roundNumber: 1,
          pairings: [{ whitePlayerId: "A", blackPlayerId: "C", result: "WHITE_WIN" }],
        },
      ],
      SETTINGS,
    );
    expect(calculatePerformance(ctx, "A", {})).toBe(calculatePerformance(onlyC, "A", {}));
  });
});
