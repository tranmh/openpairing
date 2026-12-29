/**
 * What a team bye is worth (altbach-day FINDING-16): the values the setting
 * may take and the match outcome the Swiss team engine counts for it.
 */
import { describe, expect, it } from "vitest";
import { isValidTeamByeMatchPoints, teamByeEngineScore, teamByeMatchPointChoices } from "../bye-points";

describe("teamByeMatchPointChoices", () => {
  it("a lost, drawn or won match under the match-point systems", () => {
    expect(teamByeMatchPointChoices("MATCH_POINTS_2_1_0", 4)).toEqual([0, 1, 2]);
    expect(teamByeMatchPointChoices("GAME_POINTS_3_1_0", 4)).toEqual([0, 1, 3]);
  });

  it("a division's own match points (Phase 2b review finding 8): its values, whole and ≥ 0 only (an Int column)", () => {
    const three = { pairingsAccordingTo: "MATCH_POINTS_2_1_0", leagueMatchPointsWin: 3 };
    expect(teamByeMatchPointChoices(three, 4)).toEqual([0, 1, 3]);
    expect(isValidTeamByeMatchPoints(3, three, 4)).toBe(true);
    expect(teamByeEngineScore({ ...three, matchPointsForBye: 3, boardCount: 4 })).toBe(1);
    // A half-point draw and a negative loss cannot be stored: not offered.
    expect(teamByeMatchPointChoices({ pairingsAccordingTo: "MATCH_POINTS_2_1_0", leagueMatchPointsDraw: 1.5, leagueMatchPointsLoss: -1 }, 4)).toEqual([2]);
    // Nothing storable at all: 0.
    expect(teamByeMatchPointChoices({ pairingsAccordingTo: "MATCH_POINTS_2_1_0", leagueMatchPointsWin: 2.5, leagueMatchPointsDraw: 1.5, leagueMatchPointsLoss: -1 }, 4)).toEqual([0]);
  });

  it("a draw worth no more than a loss: a bye worth that value is a loss in the engine (review finding 13)", () => {
    const flat = { pairingsAccordingTo: "MATCH_POINTS_2_1_0", leagueMatchPointsDraw: 0 };
    expect(teamByeEngineScore({ ...flat, matchPointsForBye: 0, boardCount: 4 })).toBe(0);
    expect(teamByeEngineScore({ ...flat, matchPointsForBye: 2, boardCount: 4 })).toBe(1);
    expect(teamByeEngineScore({ pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 1, boardCount: 4 })).toBe(0.5);
  });

  it("board points 0..boards under GAME_POINTS_1_HALF_0", () => {
    expect(teamByeMatchPointChoices("GAME_POINTS_1_HALF_0", 4)).toEqual([0, 1, 2, 3, 4]);
  });

  it("refuses a value between two outcomes", () => {
    expect(isValidTeamByeMatchPoints(2, "GAME_POINTS_3_1_0", 4)).toBe(false);
    expect(isValidTeamByeMatchPoints(3, "MATCH_POINTS_2_1_0", 4)).toBe(false);
    expect(isValidTeamByeMatchPoints(5, "GAME_POINTS_1_HALF_0", 4)).toBe(false);
    expect(isValidTeamByeMatchPoints(3, "GAME_POINTS_3_1_0", 4)).toBe(true);
  });
});

describe("teamByeEngineScore", () => {
  const score = (pairingsAccordingTo: string, matchPointsForBye: number, boardCount = 4) =>
    teamByeEngineScore({ pairingsAccordingTo, matchPointsForBye, boardCount });

  it("the outcome the match points stand for", () => {
    expect([0, 1, 2].map((v) => score("MATCH_POINTS_2_1_0", v))).toEqual([0, 0.5, 1]);
    expect([0, 1, 3].map((v) => score("GAME_POINTS_3_1_0", v))).toEqual([0, 0.5, 1]);
  });

  it("board points against the other half of the boards under GAME_POINTS_1_HALF_0", () => {
    expect([0, 1, 2, 3, 4].map((v) => score("GAME_POINTS_1_HALF_0", v))).toEqual([0, 0, 0.5, 1, 1]);
    expect(score("GAME_POINTS_1_HALF_0", 2, 5)).toBe(0);
  });

  it("a value between two outcomes counts as the lower one", () => {
    expect(score("GAME_POINTS_3_1_0", 2)).toBe(0.5);
  });
});
