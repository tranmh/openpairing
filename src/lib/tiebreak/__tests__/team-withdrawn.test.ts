import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { db } from "@/lib/db";

/**
 * A withdrawn team (Team.active = false, docs/plans/arbiter-flexibility.md
 * Phase 2) stays in the team standings with its played matches, marked
 * withdrawn — the way a withdrawn player stays in the individual standings.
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

beforeEach(() => {
  vi.clearAllMocks();
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 1,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.team.findMany.mockResolvedValue([
    { id: "a", name: "A", shortName: null, startingRank: 1, active: true, members: [] },
    { id: "w", name: "W", shortName: null, startingRank: 2, active: false, members: [] },
  ] as unknown as never[]);
  mockedDb.round.findMany.mockResolvedValue([
    {
      roundNumber: 1,
      status: "COMPLETED",
      teamPairings: [{ homeTeamId: "w", awayTeamId: "a", homeScore: 1, awayScore: 0, boardPairings: [] }],
    },
  ] as unknown as never[]);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([]);
});

describe("calculateTeamStandings — a withdrawn team", () => {
  it("keeps its played matches and is marked withdrawn; active teams are not", async () => {
    const { rows } = await calculateTeamStandings("t1");
    const byId = new Map(rows.map((r) => [r.teamId, r]));
    expect(byId.get("w")).toMatchObject({ matchPoints: 2, withdrawn: true });
    expect(byId.get("a")?.withdrawn).toBeUndefined();
  });
});
