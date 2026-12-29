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

/**
 * Edge and mutation pins for the team tiebreak functions and context builder:
 * unknown team ids, ghost pairings, win/loss values under GAME_POINTS_3_1_0,
 * Sonneborn-Berger in game-point pairing mode, and direct-encounter
 * accumulation across double round-robins.
 */

const teamA: TeamData = { id: "a", name: "Alpha", shortName: "ALP", startingRank: 1, averageRating: 2300 };
const teamB: TeamData = { id: "b", name: "Beta", shortName: "BET", startingRank: 2, averageRating: 2200 };
const teamC: TeamData = { id: "c", name: "Gamma", shortName: "GAM", startingRank: 3, averageRating: 2100 };
const teamD: TeamData = { id: "d", name: "Delta", shortName: "DEL", startingRank: 4, averageRating: 2000 };

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 2,
  boardCount: 4,
};

describe("buildTeamContext — GAME_POINTS_3_1_0 win/loss values", () => {
  it("awards 3 for a match win and 0 for a match loss", () => {
    const fSettings = { ...settings, pairingsAccordingTo: "GAME_POINTS_3_1_0" as const };
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, fSettings);
    expect(ctx.teamMatchPoints.get("a")).toBe(3);
    expect(ctx.teamMatchPoints.get("b")).toBe(0);
  });
});

describe("buildTeamContext — ghost pairings (unknown team ids)", () => {
  it("does not crash and keeps known-team totals intact", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
          // Pairing referencing a team that is not in the team list
          // (e.g. deleted team) must not corrupt anything.
          { homeTeamId: "ghost1", awayTeamId: "ghost2", homeScore: 4, awayScore: 0, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    expect(ctx.teams.has("ghost1")).toBe(false);
    expect(ctx.teamMatchPoints.get("a")).toBe(2);
    expect(ctx.teamMatchPoints.get("b")).toBe(0);
    expect(ctx.teamGamePoints.get("a")).toBe(3);
    expect(ctx.teamOpponents.get("a")).toHaveLength(1);
  });
});

describe("team tiebreak functions — unknown team id returns 0", () => {
  const rounds: TeamRoundData[] = [
    {
      roundNumber: 1,
      teamPairings: [
        { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
      ],
    },
  ];
  const ctx = buildTeamContext([teamA, teamB], rounds, settings);

  it("match points, game points, Buchholz", () => {
    expect(calculateTeamMatchPoints(ctx, "nope")).toBe(0);
    expect(calculateTeamGamePoints(ctx, "nope")).toBe(0);
    expect(calculateTeamBuchholz(ctx, "nope")).toBe(0);
  });

  it("Sonneborn-Berger (virtual rounds with 0 own MP contribute 0)", () => {
    expect(calculateTeamSonnebornBerger(ctx, "nope")).toBe(0);
  });

  it("direct encounter", () => {
    expect(calculateTeamDirectEncounter(ctx, "nope", { groupTeamIds: ["nope", "a"] })).toBe(0);
  });
});

describe("calculateTeamSonnebornBerger — GAME_POINTS_1_HALF_0 pairing mode", () => {
  it("multiplies opponent game-point totals by the normalized match result", () => {
    const gSettings = { ...settings, pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const };
    // R1: a beats b 3-1; R2: b beats a 2.5-1.5.
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "b", awayTeamId: "a", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, gSettings);
    // "Match points" in this mode ARE game points: a = 3 + 1.5 = 4.5, b = 1 + 2.5 = 3.5.
    expect(ctx.teamMatchPoints.get("a")).toBe(4.5);
    expect(ctx.teamMatchPoints.get("b")).toBe(3.5);
    // SB(a): won R1 (1 × 3.5) + lost R2 (0) = 3.5
    expect(calculateTeamSonnebornBerger(ctx, "a")).toBe(3.5);
    // SB(b): lost R1 (0) + won R2 (1 × 4.5) = 4.5
    expect(calculateTeamSonnebornBerger(ctx, "b")).toBe(4.5);
  });
});

describe("calculateTeamDirectEncounter — accumulation and group-size guard", () => {
  it("reads BOTH encounters of a double round-robin: A won both → A ranked ahead", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "b", awayTeamId: "a", homeScore: 1.5, awayScore: 2.5, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a", "b"] })).toBe(1);
    expect(calculateTeamDirectEncounter(ctx, "b", { groupTeamIds: ["a", "b"] })).toBe(0);
  });

  it("split encounters with equal board points (3-1, 1-3) separate nobody (C.07 art. 6.1.2 averages, 13.3.1)", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "b", awayTeamId: "a", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a", "b"] })).toBe(0);
    expect(calculateTeamDirectEncounter(ctx, "b", { groupTeamIds: ["a", "b"] })).toBe(0);
  });

  it("returns 0 when the tied pair never met", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "c", homeScore: 3, awayScore: 1, boardPairings: [] },
          { homeTeamId: "b", awayTeamId: "d", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB, teamC, teamD], rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a", "b"] })).toBe(0);
    expect(calculateTeamDirectEncounter(ctx, "b", { groupTeamIds: ["a", "b"] })).toBe(0);
  });

  it("returns 0 for a singleton group", () => {
    const rounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "a", { groupTeamIds: ["a"] })).toBe(0);
  });
});
