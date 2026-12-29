import { describe, it, expect } from "vitest";
import { buildTeamContext } from "../team-context";
import { calculateTeamSonnebornBerger } from "../team-tiebreaks";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";

/**
 * Team Sonneborn-Berger over unplayed rounds, FIDE C.07 (effective 1 March
 * 2026) art. 15 / 16, the same rule as team Buchholz (team-unplayed-rounds.ts):
 * in a Swiss round a bye or a round not paired is a match against a dummy
 * whose match points are the team's own, at most draw MP × rounds (16.4.2),
 * with the result the awarded match points stand for (a full bye won, a
 * zero-point bye lost); in a round of a schedule it adds nothing (15.2).
 */

const teamA: TeamData = { id: "a", name: "Alpha", shortName: "ALP", startingRank: 1, averageRating: 2300 };
const teamB: TeamData = { id: "b", name: "Beta", shortName: "BET", startingRank: 2, averageRating: 2200 };
const teamC: TeamData = { id: "c", name: "Gamma", shortName: "GAM", startingRank: 3, averageRating: 2100 };

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 2,
  boardCount: 4,
};

// 3 teams, 3 rounds, one bye per round:
// R1: A beats B 3-1, C bye
// R2: A draws C 2-2, B bye
// R3: B beats C 2.5-1.5, A bye
const rounds: TeamRoundData[] = [
  {
    roundNumber: 1,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
      { homeTeamId: "c", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
    ],
  },
  {
    roundNumber: 2,
    teamPairings: [
      { homeTeamId: "a", awayTeamId: "c", homeScore: 2, awayScore: 2, boardPairings: [] },
      { homeTeamId: "b", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
    ],
  },
  {
    roundNumber: 3,
    teamPairings: [
      { homeTeamId: "b", awayTeamId: "c", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
      { homeTeamId: "a", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
    ],
  },
];

describe("Team Sonneborn-Berger: bye rounds (dummy opponent)", () => {
  it("a full bye contributes a won match against the dummy min(own MP, 1 × 3 rounds)", () => {
    const ctx = buildTeamContext([teamA, teamB, teamC], rounds, settings);

    // Match points: A = 2 + 1 + 2(bye) = 5; B = 0 + 2(bye) + 2 = 4; C = 2(bye) + 1 + 0 = 3
    expect(ctx.teamMatchPoints.get("a")).toBe(5);
    expect(ctx.teamMatchPoints.get("b")).toBe(4);
    expect(ctx.teamMatchPoints.get("c")).toBe(3);

    // A: beat B (4 MP × 1) + drew C (3 MP × 0.5) + R3 bye → min(5, 3) × 1 = 3
    expect(calculateTeamSonnebornBerger(ctx, "a")).toBe(4 + 1.5 + 3);
    // B: lost to A (0) + R2 bye → min(4, 3) × 1 = 3 + beat C (3 MP × 1)
    expect(calculateTeamSonnebornBerger(ctx, "b")).toBe(0 + 3 + 3);
    // C: R1 bye → min(3, 3) × 1 = 3 + drew A (5 MP × 0.5) + lost to B (0)
    expect(calculateTeamSonnebornBerger(ctx, "c")).toBe(3 + 2.5 + 0);
  });

  it("round robin (scheduled rounds): the bye adds nothing", () => {
    const ctx = buildTeamContext([teamA, teamB, teamC], rounds.map((r) => ({ ...r, scheduled: true })), settings);
    expect(calculateTeamSonnebornBerger(ctx, "a")).toBe(4 + 1.5);
    expect(calculateTeamSonnebornBerger(ctx, "b")).toBe(3);
    expect(calculateTeamSonnebornBerger(ctx, "c")).toBe(2.5);
  });

  it("an unpaired round is a zero-point bye: a lost match against the dummy, 0", () => {
    // Team C simply has no pairing in round 2 (e.g. withdrawn for the round).
    const sparseRounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 1, awayScore: 3, boardPairings: [] },
          { homeTeamId: "c", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 2, awayScore: 2, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB, teamC], sparseRounds, settings);
    // MP: A = 0 + 1 = 1; B = 2 + 1 = 3; C = 2 (R1 bye)
    expect(ctx.teamMatchPoints.get("c")).toBe(2);
    // C: R1 bye → min(2, 1 × 2 rounds) × 1 = 2; R2 unpaired → zero-point bye × 0 = 0
    expect(calculateTeamSonnebornBerger(ctx, "c")).toBe(2);
  });

  it("control: teams with only played matches keep their exact values", () => {
    // 2 teams, 2 rounds, no byes — the unplayed-round rule must not fire.
    const playedRounds: TeamRoundData[] = [
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "b", awayTeamId: "a", homeScore: 2, awayScore: 2, boardPairings: [] },
        ],
      },
    ];
    const ctx = buildTeamContext([teamA, teamB], playedRounds, settings);
    // MP: A = 2 + 1 = 3; B = 0 + 1 = 1
    // A: beat B (1 MP × 1) + drew B (1 MP × 0.5) = 1.5
    expect(calculateTeamSonnebornBerger(ctx, "a")).toBe(1.5);
    // B: lost to A (0) + drew A (3 MP × 0.5) = 1.5
    expect(calculateTeamSonnebornBerger(ctx, "b")).toBe(1.5);
  });
});
