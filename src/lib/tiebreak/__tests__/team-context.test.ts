import { describe, it, expect } from "vitest";
import { buildTeamContext } from "../team-context";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";

const teamA: TeamData = {
  id: "a", name: "Team Alpha", shortName: "ALP",
  startingRank: 1, averageRating: 2300,
};
const teamB: TeamData = {
  id: "b", name: "Team Beta", shortName: "BET",
  startingRank: 2, averageRating: 2200,
};
const teamC: TeamData = {
  id: "c", name: "Team Gamma", shortName: "GAM",
  startingRank: 3, averageRating: 2100,
};

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 0,
  boardCount: 4,
};

describe("buildTeamContext", () => {
  it("computes match points for MATCH_POINTS_2_1_0", () => {
    const rounds: TeamRoundData[] = [{
      roundNumber: 1,
      teamPairings: [{
        homeTeamId: "a", awayTeamId: "b",
        homeScore: 3, awayScore: 1,
        boardPairings: [],
      }],
    }];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    expect(ctx.teamMatchPoints.get("a")).toBe(2); // win = 2
    expect(ctx.teamMatchPoints.get("b")).toBe(0); // loss = 0
  });

  it("computes match points for GAME_POINTS_1_HALF_0", () => {
    const gSettings = { ...settings, pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const };
    const rounds: TeamRoundData[] = [{
      roundNumber: 1,
      teamPairings: [{
        homeTeamId: "a", awayTeamId: "b",
        homeScore: 2.5, awayScore: 1.5,
        boardPairings: [],
      }],
    }];
    const ctx = buildTeamContext([teamA, teamB], rounds, gSettings);
    expect(ctx.teamMatchPoints.get("a")).toBe(2.5);
    expect(ctx.teamMatchPoints.get("b")).toBe(1.5);
  });

  it("computes match points for GAME_POINTS_3_1_0", () => {
    const fSettings = { ...settings, pairingsAccordingTo: "GAME_POINTS_3_1_0" as const };
    const rounds: TeamRoundData[] = [{
      roundNumber: 1,
      teamPairings: [{
        homeTeamId: "a", awayTeamId: "b",
        homeScore: 2, awayScore: 2,
        boardPairings: [],
      }],
    }];
    const ctx = buildTeamContext([teamA, teamB], rounds, fSettings);
    expect(ctx.teamMatchPoints.get("a")).toBe(1); // draw = 1
    expect(ctx.teamMatchPoints.get("b")).toBe(1);
  });

  it("accumulates game points across rounds", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [{
          homeTeamId: "a", awayTeamId: "b",
          homeScore: 3, awayScore: 1,
          boardPairings: [],
        }],
      },
      {
        roundNumber: 2,
        teamPairings: [{
          homeTeamId: "a", awayTeamId: "c",
          homeScore: 2.5, awayScore: 1.5,
          boardPairings: [],
        }],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB, teamC], rounds, settings);
    expect(ctx.teamGamePoints.get("a")).toBe(5.5); // 3 + 2.5
    expect(ctx.teamGamePoints.get("b")).toBe(1);
    expect(ctx.teamGamePoints.get("c")).toBe(1.5);
  });

  it("builds opponent map correctly", () => {
    const rounds: TeamRoundData[] = [{
      roundNumber: 1,
      teamPairings: [{
        homeTeamId: "a", awayTeamId: "b",
        homeScore: 3, awayScore: 1,
        boardPairings: [],
      }],
    }];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    const aOpps = ctx.teamOpponents.get("a")!;
    expect(aOpps).toHaveLength(1);
    expect(aOpps[0].opponentId).toBe("b");
    expect(aOpps[0].matchPoints).toBe(2); // a won
    expect(aOpps[0].gamePoints).toBe(3);
    expect(aOpps[0].roundNumber).toBe(1);

    const bOpps = ctx.teamOpponents.get("b")!;
    expect(bOpps[0].opponentId).toBe("a");
    expect(bOpps[0].matchPoints).toBe(0); // b lost
    expect(bOpps[0].gamePoints).toBe(1);
  });

  it("handles byes — adds matchPointsForBye and gamePoints", () => {
    const byeSettings = { ...settings, matchPointsForBye: 2, pointsForBye: 1 };
    const rounds: TeamRoundData[] = [{
      roundNumber: 1,
      teamPairings: [{
        homeTeamId: "a", awayTeamId: null,
        homeScore: 4, awayScore: 0,
        boardPairings: [],
      }],
    }];
    const ctx = buildTeamContext([teamA], rounds, byeSettings);
    expect(ctx.teamMatchPoints.get("a")).toBe(2); // matchPointsForBye
    expect(ctx.teamGamePoints.get("a")).toBe(4);  // pointsForBye * boardCount = 1 * 4
    expect(ctx.teamOpponents.get("a")).toHaveLength(0); // no opponent for bye
  });

  it("initializes teams with no rounds to zero scores", () => {
    const ctx = buildTeamContext([teamA, teamB], [], settings);
    expect(ctx.teamMatchPoints.get("a")).toBe(0);
    expect(ctx.teamGamePoints.get("a")).toBe(0);
    expect(ctx.teamOpponents.get("a")).toHaveLength(0);
  });
});
