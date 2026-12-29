import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculatePerformance } from "../performance";
import {
  calculateRatingSumOpponents,
  calculateRatingAvgOpponents,
} from "../simple";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(
  id: string,
  rank: number,
  ratingNational: number,
  ratingNationalAtStart: number | null = null,
): PlayerData {
  return {
    id,
    name: id,
    ratingNational,
    ratingInternational: 0,
    ratingNationalAtStart,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  };
}

describe("rating-based tiebreaks honor opponent atStart over live", () => {
  // Scenario: P1 played P2 in round 1.
  // P2's live rating was 1500 at registration, then jumped to 2500 mid-tournament.
  // The R1 snapshot should freeze P2's contribution at 1500.
  const players: PlayerData[] = [
    makePlayer("p1", 1, 1800, 1800),
    makePlayer("p2", 2, 2500, 1500), // live=2500, atStart=1500
  ];

  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
    },
  ];

  it("Performance Rating uses opponent atStart, not live", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    // P1 drew (50%) against opponent rated 1500 (atStart) → TPR = 1500 + 0 = 1500.
    // If atStart was ignored, TPR would be 2500.
    expect(calculatePerformance(ctx, "p1")).toBe(1500);
  });

  it("Rating-Sum-of-Opponents uses opponent atStart, not live", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(1500);
  });

  it("Rating-Average-of-Opponents uses opponent atStart, not live", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1500);
  });

  it("falls back to live opponent rating when atStart is null (legacy/pre-R1)", () => {
    // Same scenario but P2's atStart is null — live wins.
    const legacyPlayers: PlayerData[] = [
      makePlayer("p1", 1, 1800, 1800),
      makePlayer("p2", 2, 2500, null), // atStart=null
    ];
    const ctx = buildContext(legacyPlayers, rounds, SETTINGS);
    expect(calculatePerformance(ctx, "p1")).toBe(2500);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(2500);
  });
});
