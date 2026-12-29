import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculatePerformance } from "../performance";
import {
  calculateRatingSumOpponents,
  calculateRatingAvgOpponents,
} from "../simple";
import type { PlayerData, RoundData, TournamentSettings } from "../types";
import type { UnratedHandling } from "@/generated/prisma/client";

function settings(
  unratedHandling: UnratedHandling = "ESTIMATE_REQUIRED",
  unratedDefaultRating: number | null = null,
): TournamentSettings {
  return {
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    unratedHandling,
    unratedDefaultRating,
  };
}

function makePlayer(
  id: string,
  rank: number,
  ratingNational: number,
): PlayerData {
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

describe("rating-based tiebreaks under unratedHandling policies", () => {
  // Scenario: rated player p1 drew an unrated opponent p2.
  const players: PlayerData[] = [
    makePlayer("p1", 1, 1800),
    makePlayer("p2", 2, 0), // unrated
  ];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
    },
  ];

  it("ESTIMATE_REQUIRED: opponent rating 0 is taken as-is (legacy silent behaviour)", () => {
    // Pre-existing behaviour. The calculator-level drop is what should
    // remove rating-based tiebreaks from the column set when an unrated
    // player is in the field; the leaf functions still compute on raw input.
    const ctx = buildContext(players, rounds, settings("ESTIMATE_REQUIRED"));
    expect(calculatePerformance(ctx, "p1")).toBe(0); // avg 0 + 0 (drew) = 0
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(0);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(0);
  });

  it("SORT_TO_END: leaf functions still see 0; calculator is responsible for dropping the column", () => {
    const ctx = buildContext(players, rounds, settings("SORT_TO_END"));
    expect(calculatePerformance(ctx, "p1")).toBe(0);
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(0);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(0);
  });

  it("BLANKET_DEFAULT: leaf functions substitute opponent 0 → default before computing", () => {
    const ctx = buildContext(players, rounds, settings("BLANKET_DEFAULT", 800));
    // p1 drew (50%) vs substituted opponent rating 800 → TPR = 800
    expect(calculatePerformance(ctx, "p1")).toBe(800);
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(800);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(800);
  });

  it("BLANKET_DEFAULT with null default falls back to raw 0 (input was invalid)", () => {
    const ctx = buildContext(players, rounds, settings("BLANKET_DEFAULT", null));
    expect(calculatePerformance(ctx, "p1")).toBe(0);
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(0);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(0);
  });
});

describe("rating-based tiebreaks: rated-vs-rated opponents are unaffected by policy", () => {
  const players: PlayerData[] = [
    makePlayer("p1", 1, 1800),
    makePlayer("p2", 2, 1600),
  ];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
    },
  ];

  for (const policy of ["ESTIMATE_REQUIRED", "SORT_TO_END", "BLANKET_DEFAULT"] as const) {
    it(`${policy} leaves rated opponent ratings untouched`, () => {
      const ctx = buildContext(
        players,
        rounds,
        settings(policy, policy === "BLANKET_DEFAULT" ? 800 : null),
      );
      expect(calculatePerformance(ctx, "p1")).toBe(1600);
      expect(calculateRatingSumOpponents(ctx, "p1")).toBe(1600);
      expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1600);
    });
  }
});
