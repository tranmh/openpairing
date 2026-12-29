import { describe, it, expect } from "vitest";
import { buildTeamContext } from "../team-context";
import { calculateTeamBuchholz } from "../team-tiebreaks";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";

/**
 * RISK-003 (resolved): team Buchholz and team Sonneborn-Berger treat an
 * unplayed round the same way, by FIDE C.07 (effective 1 March 2026) art. 15 /
 * 16, like the individual tiebreaks (team-unplayed-rounds.ts):
 * - in a Swiss round a bye / a round not paired is a match against a dummy
 *   whose match points are the team's own, at most draw MP × rounds (16.4.2);
 * - for the OPPONENTS' Buchholz a zero-point bye (or a round not paired) in
 *   the last round counts as a drawn match (16.2.5 / 16.3.2);
 * - in a round of a schedule (team round robin) a bye adds nothing (15.2).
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

// R1: A beats B 3-1; C beats D 3-1.
// R2: A beats C 3-1; B bye; D unpaired.
// MP: A = 4, B = 0 + 2 (bye) = 2, C = 2, D = 0.
const rounds: TeamRoundData[] = [
  {
    roundNumber: 1,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
      { homeTeamId: "c", awayTeamId: "d", homeScore: 3, awayScore: 1, boardPairings: [] },
    ],
  },
  {
    roundNumber: 2,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "c", homeScore: 3, awayScore: 1, boardPairings: [] },
      { homeTeamId: "b", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
    ],
  },
];

function buildCtx() {
  return buildTeamContext([teamA, teamB, teamC, teamD], rounds, settings);
}

describe("Team Buchholz: unplayed rounds", () => {
  it("control: match points and played-only opponents are as derived", () => {
    const ctx = buildCtx();
    expect(ctx.teamMatchPoints.get("a")).toBe(4);
    expect(ctx.teamMatchPoints.get("b")).toBe(2);
    expect(ctx.teamMatchPoints.get("c")).toBe(2);
    expect(ctx.teamMatchPoints.get("d")).toBe(0);
    // A played B (2 MP) and C (2 MP) — no unplayed rounds, unaffected: 4.
    expect(calculateTeamBuchholz(ctx, "a")).toBe(4);
  });

  it("RISK-003: a bye round contributes a dummy with the team's own match points (capped), not 0", () => {
    const ctx = buildCtx();
    // B played A (4 MP) in R1, full-point bye in R2: dummy min(own 2, draw 1 × 2 rounds) = 2 → 6.
    expect(calculateTeamBuchholz(ctx, "b")).toBe(6);
  });

  it("a round not paired in the last round counts as a drawn match for the opponents (16.2.5)", () => {
    const ctx = buildCtx();
    // D: lost R1, not paired in R2 (the last round) → read as 0 + 1 (draw) = 1 by its opponents.
    // C: D (1) + A (4) = 5.
    expect(calculateTeamBuchholz(ctx, "c")).toBe(5);
    // D's own Buchholz: C (2) + dummy min(own 0, …) = 0 → 2.
    expect(calculateTeamBuchholz(ctx, "d")).toBe(2);
  });

  it("in a team round robin (scheduled rounds) the bye adds nothing (15.2)", () => {
    const ctx = buildTeamContext([teamA, teamB, teamC, teamD], rounds.map((r) => ({ ...r, scheduled: true })), settings);
    expect(calculateTeamBuchholz(ctx, "b")).toBe(4);
  });

  it("teams with no rounds at all have Buchholz 0", () => {
    const ctx = buildTeamContext([teamA, teamB], [], settings);
    expect(calculateTeamBuchholz(ctx, "a")).toBe(0);
  });
});
