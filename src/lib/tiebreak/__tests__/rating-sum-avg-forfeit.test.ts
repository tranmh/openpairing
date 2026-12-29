import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import {
  calculateRatingSumOpponents,
  calculateRatingAvgOpponents,
} from "../simple";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * RATING_SUM_OPPONENTS / RATING_AVG_OPPONENTS must only consider opponents
 * from games actually played over the board. Forfeited (unplayed) games —
 * WHITE_WIN_FORFEIT / BLACK_WIN_FORFEIT / DOUBLE_FORFEIT — must be excluded,
 * mirroring calculatePerformance in performance.ts, which already filters
 * `isForfeit` from the same ctx.playerOpponents list.
 */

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

describe("RATING_SUM_OPPONENTS / RATING_AVG_OPPONENTS: forfeit exclusion", () => {
  it("excludes the forfeit opponent's rating from both sum and average", () => {
    // p1 plays R1 over the board vs a 1600 opponent, then gets
    // WHITE_WIN_FORFEIT in R2 vs a 2400 no-show.
    const players: PlayerData[] = [
      makePlayer("p1", 1, 1800),
      makePlayer("p2", 2, 1600),
      makePlayer("p3", 3, 2400),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN_FORFEIT" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);

    // Expected: only the R1 (played) opponent's 1600 rating counts.
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(1600);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1600);
  });

  it("all-games-forfeit: average does not divide by zero, result is 0", () => {
    const players: PlayerData[] = [
      makePlayer("p1", 1, 1800),
      makePlayer("p2", 2, 1600),
      makePlayer("p3", 3, 2400),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "BLACK_WIN_FORFEIT" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);

    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(0);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(0);
  });

  it("control: no forfeits — sum and average are unaffected by the fix", () => {
    const players: PlayerData[] = [
      makePlayer("p1", 1, 1800),
      makePlayer("p2", 2, 1600),
      makePlayer("p3", 3, 2000),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }],
      },
      {
        roundNumber: 2,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" }],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);

    // p1 played p2 (1600) and p3 (2000): sum = 3600, avg = 1800
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(3600);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1800);
  });

  it("mixed multi-round: forfeits interleaved with played games are excluded individually", () => {
    const players: PlayerData[] = [
      makePlayer("p1", 1, 1800),
      makePlayer("p2", 2, 1500),
      makePlayer("p3", 3, 2200),
      makePlayer("p4", 4, 1700),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p3", blackPlayerId: "p1", result: "BLACK_WIN_FORFEIT" },
        ],
      },
      {
        roundNumber: 3,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p4", result: "DRAW" }],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);

    // Played opponents only: p2 (1500) + p4 (1700) = 3200; p3 (2200) excluded (forfeit)
    expect(calculateRatingSumOpponents(ctx, "p1")).toBe(3200);
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1600);
  });
});
