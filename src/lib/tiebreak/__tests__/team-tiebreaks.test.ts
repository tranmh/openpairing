import { describe, it, expect } from "vitest";
import { buildTeamContext } from "../team-context";
import {
  calculateTeamMatchPoints,
  calculateTeamGamePoints,
  calculateTeamBuchholz,
  calculateTeamSonnebornBerger,
  calculateTeamDirectEncounter,
} from "../team-tiebreaks";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";

const teamA: TeamData = { id: "a", name: "Alpha", shortName: "ALP", startingRank: 1, averageRating: 2300 };
const teamB: TeamData = { id: "b", name: "Beta", shortName: "BET", startingRank: 2, averageRating: 2200 };
const teamC: TeamData = { id: "c", name: "Gamma", shortName: "GAM", startingRank: 3, averageRating: 2100 };
const teamD: TeamData = { id: "d", name: "Delta", shortName: "DEL", startingRank: 4, averageRating: 2000 };

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 0,
  boardCount: 4,
};

// Round-robin: A beats B, A beats C, B beats C (all clear wins)
// Plus: C beats D, B beats D, A draws D
const rounds: TeamRoundData[] = [
  {
    roundNumber: 1,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
      { homeTeamId: "c", awayTeamId: "d", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
    ],
  },
  {
    roundNumber: 2,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "c", homeScore: 3, awayScore: 1, boardPairings: [] },
      { homeTeamId: "b", awayTeamId: "d", homeScore: 3, awayScore: 1, boardPairings: [] },
    ],
  },
  {
    roundNumber: 3,
    teamPairings: [
      { homeTeamId: "b", awayTeamId: "c", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
      { homeTeamId: "a", awayTeamId: "d", homeScore: 2, awayScore: 2, boardPairings: [] },
    ],
  },
];

// With MATCH_POINTS_2_1_0:
// A: W(2) + W(2) + D(1) = 5 MP, GP = 3+3+2 = 8
// B: L(0) + W(2) + W(2) = 4 MP, GP = 1+3+2.5 = 6.5
// C: W(2) + L(0) + L(0) = 2 MP, GP = 2.5+1+1.5 = 5
// D: L(0) + L(0) + D(1) = 1 MP, GP = 1.5+1+2 = 4.5

function buildCtx() {
  return buildTeamContext([teamA, teamB, teamC, teamD], rounds, settings);
}

describe("calculateTeamMatchPoints", () => {
  it("returns cumulative match points", () => {
    const ctx = buildCtx();
    expect(calculateTeamMatchPoints(ctx, "a")).toBe(5);
    expect(calculateTeamMatchPoints(ctx, "b")).toBe(4);
    expect(calculateTeamMatchPoints(ctx, "c")).toBe(2);
    expect(calculateTeamMatchPoints(ctx, "d")).toBe(1);
  });
});

describe("calculateTeamGamePoints", () => {
  it("returns cumulative board game points", () => {
    const ctx = buildCtx();
    expect(calculateTeamGamePoints(ctx, "a")).toBe(8);
    expect(calculateTeamGamePoints(ctx, "b")).toBe(6.5);
    expect(calculateTeamGamePoints(ctx, "c")).toBe(5);
    expect(calculateTeamGamePoints(ctx, "d")).toBe(4.5);
  });
});

describe("calculateTeamBuchholz", () => {
  it("sums opponents match points", () => {
    const ctx = buildCtx();
    // A played B(4), C(2), D(1) → Buchholz = 4+2+1 = 7
    expect(calculateTeamBuchholz(ctx, "a")).toBe(7);
    // B played A(5), D(1), C(2) → Buchholz = 5+1+2 = 8
    expect(calculateTeamBuchholz(ctx, "b")).toBe(8);
    // C played D(1), A(5), B(4) → Buchholz = 1+5+4 = 10
    expect(calculateTeamBuchholz(ctx, "c")).toBe(10);
    // D played C(2), B(4), A(5) → Buchholz = 2+4+5 = 11
    expect(calculateTeamBuchholz(ctx, "d")).toBe(11);
  });
});

describe("calculateTeamSonnebornBerger", () => {
  it("sums opponent MP * normalized result", () => {
    const ctx = buildCtx();
    // A: beat B(4MP)*1 + beat C(2MP)*1 + drew D(1MP)*0.5 = 4+2+0.5 = 6.5
    expect(calculateTeamSonnebornBerger(ctx, "a")).toBe(6.5);
    // B: lost A(5MP)*0 + beat D(1MP)*1 + beat C(2MP)*1 = 0+1+2 = 3
    expect(calculateTeamSonnebornBerger(ctx, "b")).toBe(3);
    // C: beat D(1MP)*1 + lost A(5MP)*0 + lost B(4MP)*0 = 1+0+0 = 1
    expect(calculateTeamSonnebornBerger(ctx, "c")).toBe(1);
    // D: lost C(2MP)*0 + lost B(4MP)*0 + drew A(5MP)*0.5 = 0+0+2.5 = 2.5
    expect(calculateTeamSonnebornBerger(ctx, "d")).toBe(2.5);
  });
});

describe("calculateTeamDirectEncounter", () => {
  it("ranks a 2-team group by their match (value = tied teams ranked behind)", () => {
    const ctx = buildCtx();
    // A beat B in round 1: A is ranked ahead of B (C.07 art. 13.3 / 6.2)
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a", "b"] })).toBe(1);
    expect(calculateTeamDirectEncounter(ctx, "b", { groupTeamIds: ["a", "b"] })).toBe(0);
  });

  it("ranks a group of more than 2 teams that all met (A beat B and C, B beat C)", () => {
    const ctx = buildCtx();
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a", "b", "c"] })).toBe(2);
    expect(calculateTeamDirectEncounter(ctx, "b", { groupTeamIds: ["a", "b", "c"] })).toBe(1);
    expect(calculateTeamDirectEncounter(ctx, "c", { groupTeamIds: ["a", "b", "c"] })).toBe(0);
  });

  it("returns 0 when no group provided", () => {
    const ctx = buildCtx();
    expect(calculateTeamDirectEncounter(ctx, "a")).toBe(0);
  });
});
