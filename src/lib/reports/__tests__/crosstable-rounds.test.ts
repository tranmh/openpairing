import { beforeEach, describe, expect, it, vi } from "vitest";

// The league regulation option (struck matches) is off in these fixtures.
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
vi.mock("@/lib/db", () => ({
  // Not a league division (the table rule): completed rounds only.
  db: { round: { findMany: vi.fn() }, tournament: { findUnique: vi.fn(async () => ({ type: "RR_TEAM", event: null })) } },
}));

import { db } from "@/lib/db";
import {
  crosstableReportRows,
  crosstableRoundsOf,
  loadCrosstableRounds,
  loadTeamCrosstableRounds,
  teamCrosstableReportRows,
  teamCrosstableRoundsOf,
} from "../crosstable-rounds";

const findRounds = vi.mocked(db.round.findMany);

const INDIVIDUAL_INCLUDE = {
  pairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } },
};
const TEAM_INCLUDE = {
  teamPairings: {
    select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
  },
};

beforeEach(() => {
  findRounds.mockReset().mockResolvedValue([] as never);
});

describe.each([
  ["loadCrosstableRounds", loadCrosstableRounds, INDIVIDUAL_INCLUDE],
  ["loadTeamCrosstableRounds", loadTeamCrosstableRounds, TEAM_INCLUDE],
] as const)("%s query", (_name, load, include) => {
  it("reads every completed round when no options are given (reports page)", async () => {
    await load("t1");
    expect(findRounds).toHaveBeenCalledTimes(1);
    const args = findRounds.mock.calls[0][0];
    expect(args).toEqual({
      where: { tournamentId: "t1", status: "COMPLETED" },
      orderBy: { roundNumber: "asc" },
      include,
    });
    expect(Object.keys(args!.where!)).toEqual(["tournamentId", "status"]);
  });

  it("adds the round bound (kiosk / public crosstable, classic tournament)", async () => {
    await load("t1", { upToRound: 4 });
    expect(findRounds.mock.calls[0][0]).toEqual({
      where: { tournamentId: "t1", status: "COMPLETED", roundNumber: { lte: 4 } },
      orderBy: { roundNumber: "asc" },
      include,
    });
  });

  it("keeps a round bound of 0", async () => {
    await load("t1", { upToRound: 0 });
    expect(findRounds.mock.calls[0][0]!.where).toEqual({
      tournamentId: "t1",
      status: "COMPLETED",
      roundNumber: { lte: 0 },
    });
  });

  it("adds the stage filter after the round bound (multi-stage pipeline)", async () => {
    await load("t1", { upToRound: 6, stageId: "s2" });
    const where = findRounds.mock.calls[0][0]!.where!;
    expect(where).toEqual({
      tournamentId: "t1",
      status: "COMPLETED",
      roundNumber: { lte: 6 },
      stageId: "s2",
    });
    expect(Object.keys(where)).toEqual(["tournamentId", "status", "roundNumber", "stageId"]);
  });

  it("ignores an undefined or empty stage id", async () => {
    await load("t1", { upToRound: 2, stageId: undefined });
    await load("t1", { upToRound: 2, stageId: "" });
    for (const [args] of findRounds.mock.calls) {
      expect(args!.where).toEqual({
        tournamentId: "t1",
        status: "COMPLETED",
        roundNumber: { lte: 2 },
      });
    }
  });
});

describe("result shape", () => {
  it("maps rounds to the buildCrosstableMatrix input", async () => {
    findRounds.mockResolvedValue([
      {
        id: "r1",
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
      { id: "r2", roundNumber: 2, status: "COMPLETED", pairings: [] },
    ] as never);
    await expect(loadCrosstableRounds("t1")).resolves.toEqual([
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
      { roundNumber: 2, pairings: [] },
    ]);
  });

  it("maps rounds to the buildTeamCrosstableMatrix input", async () => {
    findRounds.mockResolvedValue([
      {
        id: "r1",
        roundNumber: 1,
        status: "COMPLETED",
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 2.5, awayScore: 1.5 },
          { homeTeamId: "c", awayTeamId: null, homeScore: 0, awayScore: 0 },
        ],
      },
    ] as never);
    await expect(loadTeamCrosstableRounds("t1", { upToRound: 1 })).resolves.toEqual([
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 2.5, awayScore: 1.5 },
          { homeTeamId: "c", awayTeamId: null, homeScore: 0, awayScore: 0 },
        ],
      },
    ]);
  });
});

// The Excel export holds the rounds already and shapes them the same way.
describe("crosstableReportRows / teamCrosstableReportRows over the shaped rounds", () => {
  it("maps standings order × individual rounds, keeping only the shaped fields", () => {
    const rounds = crosstableRoundsOf([
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }],
      },
    ]);
    expect(rounds).toEqual([
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] },
    ]);
    const rows = crosstableReportRows(
      [
        { playerId: "a", name: "A", rating: 2000, rank: 1, score: 1 },
        { playerId: "b", name: "B", rating: 1900, rank: 2, score: 0 },
      ],
      rounds,
    );
    expect(rows.map((r) => r.playerId)).toEqual(["a", "b"]);
    expect(rows[0].cells[0]).toBeNull();
    expect(rows[0].cells[1]?.results.map((r) => r.roundNumber)).toEqual([1]);
  });

  it("maps team standings order × team rounds", () => {
    const rounds = teamCrosstableRoundsOf([
      {
        roundNumber: 1,
        teamPairings: [{ homeTeamId: "h", awayTeamId: "w", homeScore: 2.5, awayScore: 1.5 }],
      },
    ]);
    const rows = teamCrosstableReportRows(
      [
        { teamId: "h", name: "Home", rank: 1, matchPoints: 2, gamePoints: 2.5 },
        { teamId: "w", name: "Away", rank: 2, matchPoints: 0, gamePoints: 1.5 },
      ],
      rounds,
    );
    expect(rows.map((r) => r.teamId)).toEqual(["h", "w"]);
    expect(rows[0]).toMatchObject({ name: "Home", rank: 1, matchPoints: 2, gamePoints: 2.5 });
    expect(rows[0].cells[1]?.results).toEqual([{ homeScore: 2.5, awayScore: 1.5, roundNumber: 1 }]);
  });
});
