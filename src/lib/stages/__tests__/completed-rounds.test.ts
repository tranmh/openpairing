import { describe, test, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: vi.fn(async () => [{ roundNumber: 1 }]) },
    // Not a league division: completed rounds only.
    tournament: { findUnique: vi.fn(async () => ({ type: "RR_TEAM", event: null })) },
  },
}));

import { db } from "@/lib/db";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";

describe("loadCompletedRounds", () => {
  test("a stage: its COMPLETED rounds, roundNumber ASC, numbers only", async () => {
    expect(await loadCompletedRounds("t1", "s1")).toEqual([{ roundNumber: 1 }]);
    expect(db.round.findMany).toHaveBeenLastCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED", stageId: "s1" },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    });
  });

  test("no stage: every COMPLETED round of the tournament", async () => {
    await loadCompletedRounds("t1", undefined);
    expect(db.round.findMany).toHaveBeenLastCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    });
  });

  test("an explicit client (transaction) is used instead of db", async () => {
    const client = { round: { findMany: vi.fn(async () => []) }, tournament: { findUnique: vi.fn(async () => null) } };
    await loadCompletedRounds("t1", "s1", client as never);
    expect(client.round.findMany).toHaveBeenCalledTimes(1);
    expect(client.tournament.findUnique).toHaveBeenCalledTimes(1);
  });

  test("an individual system (the hint) reads no tournament row: completed rounds as before", async () => {
    vi.mocked(db.tournament.findUnique).mockClear();
    await loadCompletedRounds("t1", undefined, undefined, { type: "SWISS" });
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
    expect(db.round.findMany).toHaveBeenLastCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    });
  });

  test("a team round robin outside a league season: completed rounds only (pinned, review finding 2)", async () => {
    await loadCompletedRounds("t1", undefined, undefined, { type: "RR_TEAM" });
    expect(db.round.findMany).toHaveBeenLastCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    });
  });

  test("a league division: completed rounds and rounds with a decided match (a postponed match keeps round 1 open)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "RR_TEAM", event: { kind: "LEAGUE_SEASON" } } as never);
    const decided = { awayTeamId: "b", boardPairings: [{ result: "DRAW", blackPlayerId: "x" }] };
    const open = { awayTeamId: "d", boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: "y" }] };
    const forfeitOnly = { awayTeamId: "f", boardPairings: [{ result: "WHITE_WIN_FORFEIT", blackPlayerId: null }] };
    vi.mocked(db.round.findMany).mockResolvedValueOnce([
      { roundNumber: 1, status: "IN_PROGRESS", stage: null, teamPairings: [decided, open] },
      { roundNumber: 2, status: "COMPLETED", stage: null, teamPairings: [decided] },
      { roundNumber: 3, status: "PAIRED", stage: null, teamPairings: [forfeitOnly, open] },
    ] as never);
    expect(await loadCompletedRounds("t1", undefined, undefined, { type: "RR_TEAM" })).toEqual([{ roundNumber: 1 }, { roundNumber: 2 }]);
    expect(vi.mocked(db.round.findMany).mock.lastCall?.[0]?.where).toEqual({
      tournamentId: "t1",
      status: { in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] },
    });
  });

  test("final review: a public view of a league-mode tournament outside a season holds a round whose every match awaits approval", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "RR_TEAM", event: null, leagueReleaseResults: false } as never);
    const held = { awayTeamId: "b", reportStatus: "ENTERED", boardPairings: [{ result: "DRAW", blackPlayerId: "x" }] };
    vi.mocked(db.round.findMany).mockResolvedValueOnce([
      { roundNumber: 1, status: "COMPLETED", stage: null, teamPairings: [{ ...held, reportStatus: "APPROVED" }] },
      { roundNumber: 2, status: "COMPLETED", stage: null, teamPairings: [held] },
    ] as never);
    expect(await loadCompletedRounds("t1", undefined, undefined, { type: "RR_TEAM", publicView: true })).toEqual([{ roundNumber: 1 }]);
    expect(vi.mocked(db.tournament.findUnique).mock.lastCall?.[0]?.select).toMatchObject({ leagueReleaseResults: true });
  });
});
