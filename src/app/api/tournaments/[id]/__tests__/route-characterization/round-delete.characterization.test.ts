/**
 * Characterization of DELETE /api/tournaments/[id]/rounds/[roundNumber]
 * against the in-memory world (Issue 3 step 0, docs/plans/entropy-refactoring-
 * round-2.md), before its `guardType` and schedule block move to
 * src/lib/rounds/delete-round.ts.
 *
 * delete-round-characterization / delete-round-race pin the guard matrix and
 * the statement order with hand-written answers; this file adds what they do
 * not drive end to end: every deletion scope against real rows (the
 * writes of `deleteRoundTx`, the tournament status sync after it) for each of
 * the seven types, the schedule block with and without acknowledgement, the
 * block re-checked under the package lock, and the converted tournament whose
 * bracket round is judged by its own system.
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
import { DELETE } from "../../rounds/[roundNumber]/route";

function del(roundNumber: number, query = "", body?: unknown) {
  return characterize(DELETE, {
    method: "DELETE",
    url: `/api/tournaments/t1/rounds/${roundNumber}${query}`,
    body,
    params: { id: "t1", roundNumber: String(roundNumber) },
  });
}

const remainingRounds = () => world.rows("round").map((r) => r.roundNumber);

beforeEach(() => {
  // The FIDE revoke audit writes the wall-clock time as text.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T10:00:00.000Z"));
  resetWorld();
});

describe("single scope, latest round (SWISS, KNOCKOUT, KNOCKOUT_TEAM, SWISS_TEAM)", () => {
  test("SWISS: the latest round goes; ROUND_DELETED in the transaction after the delete", async () => {
    seedTournament("SWISS");
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED" }, [["g11", "p1", "p2", "DRAW"], ["g12", "p3", "p4", "DRAW"]]);
    seedRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [["g21", "p1", "p3"], ["g22", "p2", "p4"]]);
    const res = await del(2);
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([1]);
    expect(res).toMatchSnapshot();
  });

  test("SWISS FIDE mode with a recorded result: 409 without break-glass; with it the revoke follows the deletion", async () => {
    seedTournament("SWISS", { fideMode: "ACTIVE" });
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS" }, [["g11", "p1", "p2", "DRAW"], ["g12", "p3", "p4"]]);
    const locked = await del(1);
    expect(locked.status).toBe(409);
    const broken = await del(1, "", { breakGlass: true });
    expect(broken.status).toBe(200);
    expect(world.get("tournament", "t1")?.fideMode).toBe("REVOKED");
    expect({ locked, broken }).toMatchSnapshot();
  });

  test("KNOCKOUT: the only round goes, the tournament back to SETUP", async () => {
    seedTournament("KNOCKOUT", { koGamesPerMatch: 1 });
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "PAIRED", koRoundIndex: 0 }, [
      ["a1", "p1", "p4", "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 1 }],
      ["b1", "p2", "p3", "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1 }],
    ]);
    const res = await del(1);
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")?.status).toBe("SETUP");
    expect(res).toMatchSnapshot();
  });

  test("KNOCKOUT_TEAM and SWISS_TEAM: a team round goes with its matches and boards", async () => {
    const out: Record<string, unknown> = {};
    for (const type of ["KNOCKOUT_TEAM", "SWISS_TEAM"]) {
      resetWorld();
      seedTournament(type, { koGamesPerMatch: 1 });
      seedTeams(2, 2);
      seedTeamRound({ id: "r1", roundNumber: 1, status: "PAIRED" }, [{ id: "m1", home: "T1", away: "T2" }]);
      out[type] = await del(1);
      expect(world.rows("boardPairing")).toEqual([]);
    }
    expect(out).toMatchSnapshot();
  });

  test("SWISS: a non-latest round → 400 canOnlyDeleteLatestRound, nothing written", async () => {
    seedTournament("SWISS");
    seedPlayers(2);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS" }, [["g1", "p1", "p2"]]);
    seedRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [["g2", "p2", "p1"]]);
    const res = await del(1);
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("round robin / WAM", () => {
  function rr(type: string, rrMode: string, statuses: string[]) {
    seedTournament(type, { rrMode, rounds: statuses.length });
    seedPlayers(4);
    statuses.forEach((status, i) =>
      seedRound({ id: `r${i + 1}`, roundNumber: i + 1, status, pairingSystem: type === "WAM" ? "WAM" : "ROUND_ROBIN" }, [
        [`g${i + 1}a`, "p1", "p2", status === "PAIRED" ? "NOT_PLAYED" : "DRAW"],
        [`g${i + 1}b`, "p3", "p4", status === "PAIRED" ? "NOT_PLAYED" : "DRAW"],
      ]),
    );
  }

  test("ROUND_ROBIN standard without results: the whole schedule goes (package scope), no block", async () => {
    rr("ROUND_ROBIN", "standard", ["PAIRED", "PAIRED", "PAIRED"]);
    const res = await del(2);
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN standard with results: 409 DELETE_SCHEDULE_WITH_RESULTS, no backup", async () => {
    rr("ROUND_ROBIN", "standard", ["COMPLETED", "PAIRED", "PAIRED"]);
    const res = await del(2);
    expect(res.status).toBe(409);
    expect(linesOf(res.log, "createAutoBackup")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN standard with results, ?ack=: backup, package deletion, BLOCK_OVERRIDDEN + ROUND_DELETED", async () => {
    rr("ROUND_ROBIN", "standard", ["COMPLETED", "PAIRED", "PAIRED"]);
    const res = await del(2, "?ack=DELETE_SCHEDULE_WITH_RESULTS");
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN standard: a result entered while waiting for the package lock → 409, rolled back", async () => {
    rr("ROUND_ROBIN", "standard", ["PAIRED", "PAIRED", "PAIRED"]);
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE$/, (_v, w) => {
      w.committedMeanwhile((get) => (get("round", "r1")!.status = "IN_PROGRESS"));
      return w.rows("round").map((r) => ({ id: r.id }));
    });
    const res = await del(2);
    expect(res.status).toBe(409);
    expect(remainingRounds()).toEqual([1, 2, 3]);
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN manual: one round, even a completed one in the middle", async () => {
    rr("ROUND_ROBIN", "manual", ["COMPLETED", "COMPLETED", "PAIRED"]);
    const res = await del(2);
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([1, 3]);
    expect(res).toMatchSnapshot();
  });

  test("WAM: package scope like a standard round robin", async () => {
    rr("WAM", "standard", ["PAIRED", "PAIRED"]);
    const res = await del(1);
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("RR_TEAM standard: package scope over team rounds", async () => {
    seedTournament("RR_TEAM", { rrMode: "standard", rounds: 2 });
    seedTeams(2, 2);
    seedTeamRound({ id: "r1", roundNumber: 1, status: "PAIRED", pairingSystem: "RR_TEAM" }, [{ id: "m1", home: "T1", away: "T2" }]);
    seedTeamRound({ id: "r2", roundNumber: 2, status: "PAIRED", pairingSystem: "RR_TEAM" }, [{ id: "m2", home: "T2", away: "T1" }]);
    const res = await del(1);
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("a converted tournament: round robin with an appended knockout stage", () => {
  function converted(bracketStatus: string) {
    seedTournament("ROUND_ROBIN", { rrMode: "standard", rounds: 4, koGamesPerMatch: 1 });
    world.seed("stage", [
      { id: "s0", tournamentId: "t1", index: 0, name: "RR", pairingSystem: "ROUND_ROBIN", status: "COMPLETED", rounds: 3 },
      { id: "s1", tournamentId: "t1", index: 1, name: "KO", pairingSystem: "KNOCKOUT", status: "ACTIVE", rounds: 1 },
    ]);
    seedPlayers(4);
    for (let n = 1; n <= 3; n++) {
      seedRound({ id: `r${n}`, roundNumber: n, status: "COMPLETED", stageId: "s0", pairingSystem: "ROUND_ROBIN" }, [
        [`g${n}a`, "p1", "p2", "DRAW"],
        [`g${n}b`, "p3", "p4", "DRAW"],
      ]);
    }
    seedRound({ id: "r4", roundNumber: 4, status: bracketStatus, stageId: "s1", pairingSystem: "KNOCKOUT", koRoundIndex: 0 }, [
      ["k1", "p1", "p2", bracketStatus === "COMPLETED" ? "WHITE_WIN" : "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 1 }],
    ]);
  }

  test("decision 2026-12-13 (A15): a FIDE-mode Swiss with a knockout stage — its bracket round with a recorded result is FIDE-locked; the break-glass deletes it and revokes", async () => {
    // Reachable: FIDE mode is enabled on a SWISS before round 1, and the
    // stage pipeline can still be authored then (POST /stages checks no
    // FIDE mode); the pairings page shows a KNOCKOUT stage in KnockoutView.
    seedTournament("SWISS", { fideMode: "ACTIVE", rounds: 3, koGamesPerMatch: 1 });
    world.seed("stage", [
      { id: "s0", tournamentId: "t1", index: 0, name: "Swiss", pairingSystem: "SWISS", status: "COMPLETED", rounds: 2 },
      { id: "s1", tournamentId: "t1", index: 1, name: "KO", pairingSystem: "KNOCKOUT", status: "ACTIVE", rounds: 1 },
    ]);
    seedPlayers(4);
    for (let n = 1; n <= 2; n++) {
      seedRound({ id: `r${n}`, roundNumber: n, status: "COMPLETED", stageId: "s0", pairingSystem: "SWISS" }, [
        [`g${n}a`, "p1", "p2", "DRAW"],
        [`g${n}b`, "p3", "p4", "DRAW"],
      ]);
    }
    seedRound({ id: "r3", roundNumber: 3, status: "IN_PROGRESS", stageId: "s1", pairingSystem: "KNOCKOUT", koRoundIndex: 0 }, [
      ["k1", "p1", "p2", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
      ["k2", "p3", "p4", "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 2 }],
    ]);
    const locked = await del(3);
    expect(locked.status).toBe(409);
    expect(locked.body).toMatchObject({ code: "FIDE_MODE_LOCKED" });
    const broken = await del(3, "", { breakGlass: true });
    expect(broken.status).toBe(200);
    expect(remainingRounds()).toEqual([1, 2]);
    expect(world.get("tournament", "t1")?.fideMode).toBe("REVOKED");
  });

  test("a completed bracket round is refused like any knockout round (guard type = the round's system)", async () => {
    converted("COMPLETED");
    const res = await del(4);
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("its paired, unplayed bracket round goes on its own (single scope, not the schedule)", async () => {
    converted("PAIRED");
    const res = await del(4);
    expect(res.status).toBe(200);
    expect(remainingRounds()).toEqual([1, 2, 3]);
    expect(res).toMatchSnapshot();
  });
});

// Review finding 3 (WAM knockout on stages): deleting the schedule of stage 0
// after the conversion appended a stage (closed, its slots seeded from the
// results, no round yet) resets the pipeline in the same transaction: stage 0
// back to PENDING (as before round 1), the appended stage back to PENDING
// without its seeded slots — what a stage reopen does. The block the arbiter
// accepts says so.
describe("deleting the schedule of stage 0 when a later stage has no round yet", () => {
  function appended(type: "WAM" | "ROUND_ROBIN" | "RR_TEAM") {
    const team = type === "RR_TEAM";
    seedTournament(type, { rrMode: "standard", rounds: 4 });
    world.seed("stage", [
      { id: "s0", tournamentId: "t1", index: 0, name: "Groups", pairingSystem: type, status: "COMPLETED", rounds: 3 },
      { id: "s1", tournamentId: "t1", index: 1, name: "KO", pairingSystem: team ? "KNOCKOUT_TEAM" : "KNOCKOUT", status: "ACTIVE", rounds: 1 },
    ]);
    if (team) {
      seedTeams(2, 2);
      for (let n = 1; n <= 3; n++) {
        seedTeamRound({ id: `r${n}`, roundNumber: n, status: "COMPLETED", stageId: "s0", pairingSystem: type }, [
          { id: `m${n}`, home: n % 2 ? "T1" : "T2", away: n % 2 ? "T2" : "T1" },
        ]);
      }
      world.seed("stageSlot", [
        { id: "k1", stageId: "s1", seed: 1, teamId: "T1", entryRank: 1 },
        { id: "k2", stageId: "s1", seed: 2, teamId: "T2", entryRank: 2 },
      ]);
      return;
    }
    seedPlayers(4, () => (type === "WAM" ? { group: "A" } : {}));
    for (let n = 1; n <= 3; n++) {
      seedRound({ id: `r${n}`, roundNumber: n, status: "COMPLETED", stageId: "s0", pairingSystem: type }, [
        [`g${n}a`, "p1", "p2", "WHITE_WIN"],
        [`g${n}b`, "p3", "p4", "WHITE_WIN"],
      ]);
    }
    world.seed("stageSlot", [
      { id: "k1", stageId: "s1", seed: 1, playerId: "p1", entryRank: 1 },
      { id: "k2", stageId: "s1", seed: 2, playerId: "p3", entryRank: 2 },
    ]);
  }
  const stageStatuses = () => world.rows("stage").map((s) => [s.id, s.status]);
  const appendedSlots = () => world.rows("stageSlot").filter((s) => s.stageId === "s1").length;

  test.each(["WAM", "ROUND_ROBIN", "RR_TEAM"] as const)(
    "%s + appended knockout: the block names the reset; accepted, the pipeline is back before round 1",
    async (type) => {
      appended(type);
      const blocked = await del(3);
      expect(blocked.status).toBe(409);
      expect(blocked.body).toMatchObject({ code: "DELETE_SCHEDULE_WITH_RESULTS" });

      const res = await del(3, "?ack=DELETE_SCHEDULE_WITH_RESULTS");
      expect(res.status).toBe(200);
      expect(remainingRounds()).toEqual([]);
      expect(world.get("tournament", "t1")?.status).toBe("SETUP");
      expect(stageStatuses()).toEqual([
        ["s0", "PENDING"],
        ["s1", "PENDING"],
      ]);
      expect(appendedSlots()).toBe(0);
    },
  );
});
