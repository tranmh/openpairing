import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Stage-scoped standings (Phase 4 of docs/plans/multi-stage-pipeline.md).
 *
 * `calculateStandings` / `calculateTeamStandings` fold EVERY completed round of
 * the tournament, which is exactly right for a single-stage tournament (all
 * rounds belong to the one stage) but wrong for a pipeline's second and later
 * stages: a KO/second-Swiss stage's ranking must not count the qualifier's
 * games. The optional `scope` argument fixes that:
 *
 *  - `scope.stageId`    → only rounds of that stage are folded
 *  - `scope.entrantIds` → only those players/teams are ranked (the frozen
 *                         `StageSlot` roster of the stage)
 *
 * Both are opt-in: omitting `scope` must produce byte-identical queries to
 * today's, because every existing caller (standings page, exports, reports,
 * stage-0 rankings) relies on the whole-tournament behavior.
 */

const tournamentFindUnique = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const roundFindMany = vi.fn();
const tiebreakConfigFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    tiebreakConfig: { findMany: (...a: unknown[]) => tiebreakConfigFindMany(...a) },
  },
}));

import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";

function player(id: string, startingRank: number, rating = 1500) {
  return {
    id,
    name: id,
    active: true,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: 0,
    kFactor: null,
    birthDate: null,
  };
}

function round(roundNumber: number, pairs: [string, string, string][]) {
  return {
    roundNumber,
    pairings: pairs.map(([w, b, result]) => ({
      whitePlayerId: w,
      blackPlayerId: b,
      result,
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue({
    pairingsAccordingTo: "MATCH_POINTS",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 2,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "KEEP",
    unratedDefaultRating: null,
  });
  tiebreakConfigFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2)]);
  teamFindMany.mockResolvedValue([]);
  roundFindMany.mockResolvedValue([]);
});

describe("calculateStandings — no scope (today's behavior, byte-identical)", () => {
  test("round query carries neither stageId nor an id filter", async () => {
    await calculateStandings("t1");
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", status: "COMPLETED" },
      }),
    );
    expect(playerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1" } }),
    );
  });

  test("upToRound alone still narrows by round number only", async () => {
    await calculateStandings("t1", 3);
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", status: "COMPLETED", roundNumber: { lte: 3 } },
      }),
    );
  });
});

describe("calculateStandings — stage scope", () => {
  test("scope.stageId narrows the folded rounds to that stage", async () => {
    await calculateStandings("t1", 8, { stageId: "stage-1" });
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tournamentId: "t1",
          status: "COMPLETED",
          roundNumber: { lte: 8 },
          stageId: "stage-1",
        },
      }),
    );
  });

  test("scope.entrantIds restricts the ranked field to the stage roster", async () => {
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2)]);
    await calculateStandings("t1", undefined, {
      stageId: "stage-1",
      entrantIds: ["p1", "p2"],
    });
    expect(playerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", id: { in: ["p1", "p2"] } },
      }),
    );
  });

  test("empty entrantIds is ignored (never ranks an empty field by accident)", async () => {
    await calculateStandings("t1", undefined, { stageId: "s1", entrantIds: [] });
    expect(playerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1" } }),
    );
  });

  test("a stage's ranking ignores the previous stage's games (two-stage fixture)", async () => {
    // Stage 0: rounds 1-2, p1 wins both. Stage 1: round 3, p2 wins.
    // Scoped to stage 1, p2 must lead 1-0 — unscoped p1 would lead 2-1.
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2)]);
    roundFindMany.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      const all = [
        { ...round(1, [["p1", "p2", "WHITE_WIN"]]), stageId: "stage-0" },
        { ...round(2, [["p1", "p2", "WHITE_WIN"]]), stageId: "stage-0" },
        { ...round(3, [["p2", "p1", "WHITE_WIN"]]), stageId: "stage-1" },
      ];
      return where.stageId ? all.filter((r) => r.stageId === where.stageId) : all;
    });

    const scoped = await calculateStandings("t1", 3, { stageId: "stage-1" });
    expect(scoped.rows[0]).toMatchObject({ playerId: "p2", score: 1 });
    expect(scoped.rows[1]).toMatchObject({ playerId: "p1", score: 0 });

    const unscoped = await calculateStandings("t1", 3);
    expect(unscoped.rows[0]).toMatchObject({ playerId: "p1", score: 2 });
  });
});

describe("calculateTeamStandings — stage scope", () => {
  beforeEach(() => {
    teamFindMany.mockResolvedValue([
      { id: "tm1", name: "A", shortName: null, startingRank: 1, members: [] },
      { id: "tm2", name: "B", shortName: null, startingRank: 2, members: [] },
    ]);
  });

  test("no scope → unchanged queries", async () => {
    await calculateTeamStandings("t1", 2);
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", status: "COMPLETED", roundNumber: { lte: 2 } },
      }),
    );
    expect(teamFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1" } }),
    );
  });

  test("stageId + entrantIds narrow rounds and the ranked field", async () => {
    await calculateTeamStandings("t1", 5, {
      stageId: "stage-1",
      entrantIds: ["tm1", "tm2"],
    });
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tournamentId: "t1",
          status: "COMPLETED",
          roundNumber: { lte: 5 },
          stageId: "stage-1",
        },
      }),
    );
    expect(teamFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", id: { in: ["tm1", "tm2"] } },
      }),
    );
  });
});
