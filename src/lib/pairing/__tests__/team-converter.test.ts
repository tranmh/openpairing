import { describe, it, expect } from "vitest";
import { teamsToPairingInput, teamRoundsToPastGames, computeTeamScore } from "../converter";

describe("teamsToPairingInput", () => {
  it("converts teams to pairing players with average rating", () => {
    const teams = [
      {
        id: "t1",
        members: [
          { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 2500 } },
          { boardNumber: 2, player: { ratingNational: 2200, ratingInternational: 2300 } },
          { boardNumber: 3, player: { ratingNational: 2000, ratingInternational: 0 } },
        ],
      },
    ];
    const result = teamsToPairingInput(teams, 2, "NATIONAL_RATING");
    // boardCount=2, so only boards 1-2 count: avg = (2400+2200)/2 = 2300
    expect(result).toEqual([{ id: "t1", rating: 2300 }]);
  });

  it("uses international rating when sortingDisplay says so", () => {
    const teams = [
      {
        id: "t1",
        members: [
          { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 2500 } },
          { boardNumber: 2, player: { ratingNational: 2200, ratingInternational: 2300 } },
        ],
      },
    ];
    const result = teamsToPairingInput(teams, 2, "INTERNATIONAL_RATING");
    expect(result).toEqual([{ id: "t1", rating: 2400 }]);
  });
});

describe("computeTeamScore", () => {
  it("GAME_POINTS_1_HALF_0: returns raw home board points", () => {
    expect(computeTeamScore(2.5, 1.5, "GAME_POINTS_1_HALF_0")).toBe(2.5);
  });

  it("MATCH_POINTS_2_1_0: returns 2 for win, 1 for draw, 0 for loss", () => {
    expect(computeTeamScore(3, 1, "MATCH_POINTS_2_1_0")).toBe(2);
    expect(computeTeamScore(2, 2, "MATCH_POINTS_2_1_0")).toBe(1);
    expect(computeTeamScore(1, 3, "MATCH_POINTS_2_1_0")).toBe(0);
  });

  it("GAME_POINTS_3_1_0: returns 3 for win, 1 for draw, 0 for loss", () => {
    expect(computeTeamScore(3, 1, "GAME_POINTS_3_1_0")).toBe(3);
    expect(computeTeamScore(2, 2, "GAME_POINTS_3_1_0")).toBe(1);
    expect(computeTeamScore(1, 3, "GAME_POINTS_3_1_0")).toBe(0);
  });
});

describe("teamRoundsToPastGames", () => {
  it("converts completed team rounds to PastGame format", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 2.5, awayScore: 1.5 },
          { homeTeamId: "t3", awayTeamId: null, homeScore: 4, awayScore: 0 },
        ],
      },
    ];
    const result = teamRoundsToPastGames(rounds, 1);
    expect(result).toEqual([
      [
        { white: "t1", black: "t2", result: 1, blackScore: 0 },     // t1 won
        { white: "t3", black: "", result: 1 },        // bye worth a win
      ],
    ]);
  });

  // altbach-day FINDING-16: the bye is the outcome `matchPointsForBye` stands
  // for (teamByeEngineScore), not always a win.
  it("a bye is the score it is worth: a draw, a loss", () => {
    const rounds = [{ teamPairings: [{ homeTeamId: "t3", awayTeamId: null, homeScore: 4, awayScore: 0 }] }];
    expect(teamRoundsToPastGames(rounds, 0.5)).toEqual([[{ white: "t3", black: "", result: 0.5 }]]);
    expect(teamRoundsToPastGames(rounds, 0)).toEqual([[{ white: "t3", black: "", result: 0 }]]);
  });

  it("maps draw correctly", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 2, awayScore: 2 },
        ],
      },
    ];
    const result = teamRoundsToPastGames(rounds, 1);
    expect(result).toEqual([[{ white: "t1", black: "t2", result: 0.5, blackScore: 0.5 }]]);
  });
});
