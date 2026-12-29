import { describe, it, expect, vi } from "vitest";
import { loadReinstatedNotice, loadReinstatedNoticeForMany, loadReinstatedTeamNotice, reinstatedNotice } from "../reinstated";
import type { LateEntrySituation } from "../missed-rounds";

/**
 * A withdrawn player reinstated while a round is paired (Altbach
 * FINDING-13): the notice REINSTATED_OPEN_ROUND when a Swiss round was paired
 * without them.
 */

const swiss = (openRound: number | null): LateEntrySituation => ({ kind: "byes", completedRounds: [1], openRound });

describe("reinstatedNotice", () => {
  it("Swiss, a round paired without the player: the notice with the round and the pairings", () => {
    expect(reinstatedNotice(swiss(2), false)).toEqual({
      code: "REINSTATED_OPEN_ROUND",
      params: { round: 2 },
      workarounds: ["openPairings"],
    });
  });

  it("nothing when they are in the open round, no round is open, or the system keeps their rows", () => {
    expect(reinstatedNotice(swiss(2), true)).toBeNull();
    expect(reinstatedNotice(swiss(null), false)).toBeNull();
    for (const kind of ["before-start", "not-paired", "roster", "team-byes"] as const) {
      expect(reinstatedNotice({ kind, completedRounds: [], openRound: 1 }, false), kind).toBeNull();
    }
  });
});

describe("loadReinstatedNotice", () => {
  function client(type: string, rounds: { roundNumber: number; status: string }[], rowsInOpen: number) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({ type, fideMode: "NONE", pointsForBye: 1, pointsForRequestedBye: 0.5, boardCount: 1 })),
      },
      stage: { findMany: vi.fn(async () => []) },
      round: { findMany: vi.fn(async () => rounds.map((r) => ({ ...r, stageId: null }))) },
      pairing: { count: vi.fn(async () => rowsInOpen) },
    };
  }

  it("reads the player's rows in the open round of a Swiss tournament", async () => {
    const c = client("SWISS", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }], 0);
    expect(await loadReinstatedNotice("t1", "p1", c as never)).toMatchObject({ code: "REINSTATED_OPEN_ROUND", params: { round: 2 } });
    expect(c.pairing.count).toHaveBeenCalledWith({
      where: {
        round: { tournamentId: "t1", roundNumber: 2 },
        OR: [{ whitePlayerId: "p1" }, { blackPlayerId: "p1" }],
      },
    });
    const seated = client("SWISS", [{ roundNumber: 1, status: "PAIRED" }], 1);
    expect(await loadReinstatedNotice("t1", "p1", seated as never)).toBeNull();
  });

  it("no read of the rows when no round is open, or in a round robin", async () => {
    const done = client("SWISS", [{ roundNumber: 1, status: "COMPLETED" }], 0);
    expect(await loadReinstatedNotice("t1", "p1", done as never)).toBeNull();
    const rr = client("ROUND_ROBIN", [{ roundNumber: 1, status: "PAIRED" }], 0);
    expect(await loadReinstatedNotice("t1", "p1", rr as never)).toBeNull();
    expect(done.pairing.count).not.toHaveBeenCalled();
    expect(rr.pairing.count).not.toHaveBeenCalled();
  });
});

/**
 * F-A3: "activate all" (`players/bulk-active`) reinstates several players at
 * once; the ones a paired Swiss round left out are named in one notice
 * (REINSTATED_OPEN_ROUND_SEVERAL), and a team reinstated while a Swiss team
 * round is paired gets the single notice too.
 */
describe("loadReinstatedNoticeForMany (F-A3)", () => {
  function client(type: string, rounds: { roundNumber: number; status: string }[], seatedIds: string[]) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({ type, fideMode: "NONE", pointsForBye: 1, pointsForRequestedBye: 0.5, boardCount: 1 })),
      },
      stage: { findMany: vi.fn(async () => []) },
      round: { findMany: vi.fn(async () => rounds.map((r) => ({ ...r, stageId: null }))) },
      pairing: {
        findMany: vi.fn(async () => seatedIds.map((id) => ({ whitePlayerId: id, blackPlayerId: null }))),
      },
    };
  }
  const players = [
    { id: "p1", name: "Anna" },
    { id: "p2", name: "Ben" },
    { id: "p3", name: "Cleo" },
  ];

  it("names every reinstated player the open round left out", async () => {
    const c = client("SWISS", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }], ["p2"]);
    const { notice, notInRound } = await loadReinstatedNoticeForMany("t1", players, c as never);
    expect(notInRound).toEqual([{ id: "p1", name: "Anna" }, { id: "p3", name: "Cleo" }]);
    expect(notice).toEqual({
      code: "REINSTATED_OPEN_ROUND_SEVERAL",
      params: { round: 2, names: "Anna, Cleo", count: 2 },
      workarounds: ["openPairings"],
    });
  });

  it("nothing when all are seated, no round is open, nobody was reinstated, or a round robin", async () => {
    const seatedAll = client("SWISS", [{ roundNumber: 1, status: "PAIRED" }], ["p1", "p2", "p3"]);
    expect((await loadReinstatedNoticeForMany("t1", players, seatedAll as never)).notice).toBeNull();
    const done = client("SWISS", [{ roundNumber: 1, status: "COMPLETED" }], []);
    expect((await loadReinstatedNoticeForMany("t1", players, done as never)).notice).toBeNull();
    const none = client("SWISS", [{ roundNumber: 1, status: "PAIRED" }], []);
    expect((await loadReinstatedNoticeForMany("t1", [], none as never)).notice).toBeNull();
    expect(none.tournament.findUnique).not.toHaveBeenCalled();
    const rr = client("ROUND_ROBIN", [{ roundNumber: 1, status: "PAIRED" }], []);
    expect((await loadReinstatedNoticeForMany("t1", players, rr as never)).notice).toBeNull();
  });
});

describe("loadReinstatedTeamNotice (F-A3, the team twin)", () => {
  function client(type: string, rounds: { roundNumber: number; status: string }[], matches: number) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({ type, fideMode: "NONE", pointsForBye: 1, pointsForRequestedBye: 0.5, boardCount: 4 })),
      },
      stage: { findMany: vi.fn(async () => []) },
      round: { findMany: vi.fn(async () => rounds.map((r) => ({ ...r, stageId: null }))) },
      teamPairing: { count: vi.fn(async () => matches) },
    };
  }

  it("Swiss team, a round paired without the team: REINSTATED_OPEN_ROUND", async () => {
    const c = client("SWISS_TEAM", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }], 0);
    expect(await loadReinstatedTeamNotice("t1", "T", c as never)).toEqual({
      code: "REINSTATED_OPEN_ROUND",
      params: { round: 2 },
      workarounds: ["openPairings"],
    });
    expect(c.teamPairing.count).toHaveBeenCalledWith({
      where: { round: { tournamentId: "t1", roundNumber: 2 }, OR: [{ homeTeamId: "T" }, { awayTeamId: "T" }] },
    });
  });

  it("nothing when the team is in the open round, or in a team round robin / knockout", async () => {
    expect(await loadReinstatedTeamNotice("t1", "T", client("SWISS_TEAM", [{ roundNumber: 1, status: "PAIRED" }], 1) as never)).toBeNull();
    for (const type of ["RR_TEAM", "KNOCKOUT_TEAM"]) {
      expect(await loadReinstatedTeamNotice("t1", "T", client(type, [{ roundNumber: 1, status: "PAIRED" }], 0) as never)).toBeNull();
    }
  });
});
