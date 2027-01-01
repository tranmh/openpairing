/**
 * Characterization of PATCH /api/tournaments/[id]/rounds/[roundNumber] — the
 * lineup edit (`boardPlayerUpdates`) and what the result-entry suites
 * (individual-results-characterization, team-results-characterization, both
 * hand-mocked) leave out: the auto-backup and statement order of a first
 * entry vs an override against real rows, and the knockout later-round block
 * (KO_RESULT_LATER_ROUND), which the individual suite mocks away
 * (Issue 3 step 0, docs/plans/entropy-refactoring-round-2.md).
 *
 * Type variants: individual entry — SWISS (ROUND_ROBIN / WAM take the same
 * code path, `individualRoundStatusAfterEntry` differs only for bracket
 * rounds) and KNOCKOUT (the bracket branch that snapshots the outcome); team
 * entry — SWISS_TEAM (RR_TEAM identical) and KNOCKOUT_TEAM (the bracket
 * snapshot). The lineup edit exists for the three team types with one code
 * path: SWISS_TEAM.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());

import { characterize, linesOf, resetWorld, world } from "./harness";
import { seedPlayers, seedRound, seedTeamRound, seedTeams, seedTournament } from "./round-fixtures";
import { PATCH } from "../../rounds/[roundNumber]/route";

const LOCK_ROUND = /^SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/;

function patch(body: unknown, roundNumber = 1) {
  return characterize(PATCH, {
    method: "PATCH",
    url: `/api/tournaments/t1/rounds/${roundNumber}`,
    body,
    params: { id: "t1", roundNumber: String(roundNumber) },
  });
}

/** The auto-backup line precedes the transaction it protects. */
function expectBackupBeforeTransaction(log: string[], backup: string) {
  const at = log.indexOf(backup);
  expect(at).toBeGreaterThanOrEqual(0);
  expect(at).toBeLessThan(log.indexOf("db.$transaction:begin"));
}

beforeEach(() => {
  resetWorld();
});

describe("individual result entry (SWISS)", () => {
  function swissRound() {
    seedTournament("SWISS", { rounds: 3 });
    seedPlayers(5);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS" }, [
      ["g1", "p1", "p2", "WHITE_WIN"],
      ["g2", "p3", "p4"],
      ["bye", "p5", null, "BYE"],
    ]);
  }

  test("a first entry: no auto-backup, RESULT_ENTERED in the transaction, the round completed", async () => {
    swissRound();
    const res = await patch({ results: [{ pairingId: "g2", result: "DRAW" }] });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "createAutoBackup")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("an override: RESULT_OVERRIDDEN backup before the transaction, RESULT_OVERRIDDEN audit", async () => {
    swissRound();
    const res = await patch({ results: [{ pairingId: "g1", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expectBackupBeforeTransaction(res.log, 'createAutoBackup ["t1","RESULT_OVERRIDDEN",1]');
    expect(res).toMatchSnapshot();
  });
});

describe("team result entry (SWISS_TEAM)", () => {
  function teamRound() {
    seedTournament("SWISS_TEAM", { rounds: 3 });
    seedTeams(4, 2);
    seedTeamRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS" }, [
      { id: "m1", home: "T1", away: "T2", results: ["WHITE_WIN"], extra: { homeScore: 1 } },
      { id: "m2", home: "T3", away: "T4" },
    ]);
  }

  test("a first entry: no auto-backup, RESULT_ENTERED, match score recomputed", async () => {
    teamRound();
    const res = await patch({ boardResults: [{ boardPairingId: "m2-b1", result: "DRAW" }] });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "createAutoBackup")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("an override: RESULT_OVERRIDDEN backup before the transaction", async () => {
    teamRound();
    const res = await patch({ boardResults: [{ boardPairingId: "m1-b1", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expectBackupBeforeTransaction(res.log, 'createAutoBackup ["t1","RESULT_OVERRIDDEN",1]');
    expect(res).toMatchSnapshot();
  });
});

describe("knockout later-round block (KO_RESULT_LATER_ROUND)", () => {
  /** Round 1 reopened (IN_PROGRESS), round 2 paired from its winners p1 and p2. */
  function knockout(final = "WHITE_WIN") {
    seedTournament("KNOCKOUT", { rounds: 2, koGamesPerMatch: 1 });
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS", koRoundIndex: 0, koBracketType: "WINNERS" }, [
      ["a1", "p1", "p4", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
      ["b1", "p2", "p3", "WHITE_WIN", { koBracketSlot: 2, koMatchNumber: 1 }],
    ]);
    seedRound({ id: "r2", roundNumber: 2, status: "PAIRED", koRoundIndex: 1, koBracketType: "WINNERS" }, [
      ["f1", "p1", "p2", final, { koBracketSlot: 1, koMatchNumber: 1 }],
    ]);
  }

  test("KNOCKOUT: the new winner takes the seat in a round 2 game not played yet", async () => {
    knockout("NOT_PLAYED");
    const res = await patch({ results: [{ pairingId: "a1", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expect(world.get("pairing", "a1")?.result).toBe("BLACK_WIN");
    expect([world.get("pairing", "f1")?.whitePlayerId, world.get("pairing", "f1")?.blackPlayerId].sort()).toEqual(["p2", "p4"]);
  });

  test("KNOCKOUT: an override giving a match another winner after round 2 was played → 409, rolled back", async () => {
    knockout();
    const res = await patch({ results: [{ pairingId: "a1", result: "BLACK_WIN" }] });
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("KO_RESULT_LATER_ROUND");
    expect(world.get("pairing", "a1")?.result).toBe("WHITE_WIN");
    expect(res).toMatchSnapshot();
  });

  test("KNOCKOUT: an override keeping the winner passes (the bracket snapshot still read)", async () => {
    knockout();
    const res = await patch({ results: [{ pairingId: "a1", result: "WHITE_WIN_FORFEIT" }] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("KNOCKOUT_TEAM: a board override flipping the match winner → 409, rolled back", async () => {
    seedTournament("KNOCKOUT_TEAM", { rounds: 2, koGamesPerMatch: 1 });
    seedTeams(4, 2);
    seedTeamRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS", koRoundIndex: 0, koBracketType: "WINNERS" }, [
      { id: "m1", home: "T1", away: "T4", results: ["WHITE_WIN", "BLACK_WIN"], extra: { homeScore: 2, koBracketSlot: 1 } },
      { id: "m2", home: "T2", away: "T3", results: ["WHITE_WIN", "BLACK_WIN"], extra: { homeScore: 2, koBracketSlot: 2 } },
    ]);
    seedTeamRound({ id: "r2", roundNumber: 2, status: "PAIRED", koRoundIndex: 1, koBracketType: "WINNERS" }, [
      { id: "f1", home: "T1", away: "T2", extra: { koBracketSlot: 1 } },
    ]);
    const res = await patch({
      boardResults: [
        { boardPairingId: "m1-b1", result: "BLACK_WIN" },
        { boardPairingId: "m1-b2", result: "WHITE_WIN" },
      ],
    });
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("KO_RESULT_LATER_ROUND");
    expect(res).toMatchSnapshot();
  });
});

describe("lineup edit (SWISS_TEAM)", () => {
  function lineupRound(results?: string[]) {
    seedTournament("SWISS_TEAM", { rounds: 3 });
    seedTeams(2, 2);
    seedTeamRound({ id: "r1", roundNumber: 1, status: "PAIRED" }, [{ id: "m1", home: "T1", away: "T2", results }]);
  }
  /** Team 1's two players swap boards; colours per board stay. */
  const SWAP = {
    boardPlayerUpdates: [
      { boardPairingId: "m1-b1", whitePlayerId: "T1b2", blackPlayerId: "T2b1" },
      { boardPairingId: "m1-b2", whitePlayerId: "T2b2", blackPlayerId: "T1b1" },
    ],
  };

  test("allowed: boards rewritten under the round lock, re-validated there; no backup, no audit", async () => {
    lineupRound();
    const res = await patch(SWAP);
    expect(res.status).toBe(200);
    expect(world.get("boardPairing", "m1-b1")?.whitePlayerId).toBe("T1b2");
    expect(linesOf(res.log, "createAutoBackup", "logAudit")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a board with a result: 409 LINEUP_AFTER_RESULT before the transaction", async () => {
    lineupRound(["NOT_PLAYED", "DRAW"]);
    const res = await patch(SWAP);
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("LINEUP_AFTER_RESULT");
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a result entered while the edit waited for the lock: 409 LINEUP_AFTER_RESULT, rolled back", async () => {
    lineupRound();
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("boardPairing", "m1-b2")!.result = "DRAW"));
      return [{ status: w.get("round", id as string)!.status }];
    });
    const res = await patch(SWAP);
    expect(res.status).toBe(409);
    expect(world.get("boardPairing", "m1-b1")?.whitePlayerId).toBe("T1b1");
    expect(res).toMatchSnapshot();
  });

  test("a board of another round: 400 boardPairingNotInRound (not a block)", async () => {
    lineupRound();
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "elsewhere", whitePlayerId: "T1b1", blackPlayerId: "T2b1" }],
    });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });
});
