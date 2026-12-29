import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { db } from "@/lib/db";

/**
 * Regression tests for TEAM_DIRECT_ENCOUNTER tie-group formation.
 *
 * Same root cause as the individual calculator: compareTeamStandings ended in
 * the unique `startingRank` fallback, so groupByCurrentValues never grouped
 * two teams together and calculateTeamDirectEncounter (which requires exactly
 * a 2-team group) always returned 0.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

function makeTeam(id: string, startingRank: number) {
  return {
    id,
    name: `Team ${startingRank}`,
    shortName: null,
    startingRank,
    members: [],
  };
}

function teamPairing(
  homeTeamId: string,
  awayTeamId: string,
  homeScore: number,
  awayScore: number,
) {
  return { homeTeamId, awayTeamId, homeScore, awayScore, boardPairings: [] };
}

function setupDb(
  teams: ReturnType<typeof makeTeam>[],
  rounds: {
    roundNumber: number;
    teamPairings: ReturnType<typeof teamPairing>[];
  }[],
) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 4,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedDb.team.findMany.mockResolvedValue(teams as any);
  mockedDb.round.findMany.mockResolvedValue(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rounds.map((r) => ({ ...r, status: "COMPLETED" })) as any,
  );
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([
    {
      id: "tb0",
      tournamentId: "t1",
      tiebreakType: "TEAM_DIRECT_ENCOUNTER",
      priority: 1,
      parameters: {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
  ]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("TEAM_DIRECT_ENCOUNTER tie-group formation (calculateTeamStandings)", () => {
  it("breaks a two-team match-point tie via the head-to-head match", async () => {
    // Round-robin, 4 teams, MATCH_POINTS_2_1_0:
    //   t3: beat t2, drew t1, drew t4 -> 4 MP
    //   t2: lost t3, beat t4, beat t1 -> 4 MP
    //   t1: beat t4, drew t3, lost t2 -> 3 MP
    //   t4: lost t1, lost t2, drew t3 -> 1 MP
    // t3 beat t2 head-to-head -> t3 must rank above t2.
    setupDb(
      [makeTeam("t1", 1), makeTeam("t2", 2), makeTeam("t3", 3), makeTeam("t4", 4)],
      [
        {
          roundNumber: 1,
          teamPairings: [
            teamPairing("t3", "t2", 3, 1),
            teamPairing("t1", "t4", 3, 1),
          ],
        },
        {
          roundNumber: 2,
          teamPairings: [
            teamPairing("t2", "t4", 3, 1),
            teamPairing("t3", "t1", 2, 2),
          ],
        },
        {
          roundNumber: 3,
          teamPairings: [
            teamPairing("t2", "t1", 3, 1),
            teamPairing("t3", "t4", 2, 2),
          ],
        },
      ],
    );

    const result = await calculateTeamStandings("t1");

    const t2 = result.rows.find((r) => r.teamId === "t2")!;
    const t3 = result.rows.find((r) => r.teamId === "t3")!;

    // Sanity: genuinely tied on match points.
    expect(t2.matchPoints).toBe(4);
    expect(t3.matchPoints).toBe(4);

    // DE computed within the 2-team group: t3 beat t2 → t3 ranked ahead of 1.
    const deT3 = t3.tiebreaks.find((t) => t.type === "TEAM_DIRECT_ENCOUNTER")!;
    const deT2 = t2.tiebreaks.find((t) => t.type === "TEAM_DIRECT_ENCOUNTER")!;
    expect(deT3.value).toBe(1);
    expect(deT2.value).toBe(0);

    // t3 (seed 3) above t2 (seed 2) despite the seed fallback.
    expect(result.rows.map((r) => r.teamId)).toEqual(["t3", "t2", "t1", "t4"]);
    expect(t3.rank).toBe(1);
    expect(t2.rank).toBe(2);
  });

  it("teams equal on match points and every tiebreak value share the same rank", async () => {
    // Two teams draw their only match: both 1 MP, DE 0 each (nobody ranked ahead).
    setupDb(
      [makeTeam("t1", 1), makeTeam("t2", 2)],
      [
        {
          roundNumber: 1,
          teamPairings: [teamPairing("t1", "t2", 2, 2)],
        },
      ],
    );

    const result = await calculateTeamStandings("t1");

    expect(result.rows[0].rank).toBe(1);
    expect(result.rows[1].rank).toBe(1);
    // Display order still falls back to seed.
    expect(result.rows.map((r) => r.teamId)).toEqual(["t1", "t2"]);
  });
});
