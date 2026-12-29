/**
 * Characterization of PATCH /api/tournaments/[id]/rounds/[roundNumber] —
 * `action: "reopen"` and `action: "forceComplete"` (Issue 3 step 0,
 * docs/plans/entropy-refactoring-round-2.md), before `reopenRound` and
 * `forceCompleteRound` move to services in src/lib/results / src/lib/rounds.
 *
 * Driven against the in-memory world: the response, every write, each
 * transaction's statements (round lock first) and the side effects
 * (auto-backup, audit entries, status sync writes) are pinned per branch.
 *
 * Type variants: reopen does not depend on the type (one status write and one
 * audit entry; only the tournament status sync differs — pinned for SWISS,
 * where the final round un-finishes the tournament, and KNOCKOUT /
 * KNOCKOUT_TEAM / a pipeline's last knockout stage, whose decided bracket is
 * reopened too — decision 2026-12-13). forceComplete has three code paths: individual
 * non-bracket (SWISS; ROUND_ROBIN and WAM take the same `openIndividualGames`
 * branch with the same "every game has a result" rule), knockout (KNOCKOUT:
 * only undecided matches' games are forced) and team (SWISS_TEAM; RR_TEAM and
 * KNOCKOUT_TEAM share the team branch — the same board writers and
 * `teamRoundStatusAfterEntry`, pinned for KNOCKOUT_TEAM too).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());

import { characterize, linesOf, resetWorld, session, world } from "./harness";
import { seedPlayers, seedRound, seedTeamRound, seedTeams, seedTournament } from "./round-fixtures";
import { PATCH } from "../../rounds/[roundNumber]/route";

const LOCK_ROUND = /^SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/;

function patch(body: unknown, roundNumber = 1, query = "") {
  return characterize(PATCH, {
    method: "PATCH",
    url: `/api/tournaments/t1/rounds/${roundNumber}${query}`,
    body,
    params: { id: "t1", roundNumber: String(roundNumber) },
  });
}

beforeEach(() => {
  resetWorld();
});

// ── reopen ─────────────────────────────────────────────────────────────────

describe("reopen", () => {
  function swissFinished() {
    seedTournament("SWISS", { rounds: 2, status: "COMPLETED" });
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED" }, [
      ["g11", "p1", "p2", "WHITE_WIN"],
      ["g12", "p3", "p4", "DRAW"],
    ]);
    seedRound({ id: "r2", roundNumber: 2, status: "COMPLETED" }, [
      ["g21", "p1", "p3", "BLACK_WIN"],
      ["g22", "p2", "p4", "WHITE_WIN"],
    ]);
  }

  test("SWISS final round: IN_PROGRESS under the lock, ROUND_REOPENED in the transaction, the tournament un-finished", async () => {
    swissFinished();
    const res = await patch({ action: "reopen" }, 2);
    expect(res.status).toBe(200);
    expect(world.get("round", "r2")?.status).toBe("IN_PROGRESS");
    expect(world.get("tournament", "t1")?.status).toBe("IN_PROGRESS");
    expect(res).toMatchSnapshot();
  });

  test("a round that is not COMPLETED: 400 roundNotCompleted, no transaction", async () => {
    swissFinished();
    world.get("round", "r2")!.status = "IN_PROGRESS";
    const res = await patch({ action: "reopen" }, 2);
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("an OPERATIONS collaborator: the config guard's 403 before the transaction", async () => {
    swissFinished();
    session.userId = "u2";
    const res = await patch({ action: "reopen" }, 2);
    expect(res.status).toBe(403);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("lost race: reopened by someone else while waiting for the lock → 400, rolled back, no audit", async () => {
    swissFinished();
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("round", id as string)!.status = "IN_PROGRESS"));
      return [{ status: "IN_PROGRESS" }];
    });
    const res = await patch({ action: "reopen" }, 2);
    expect(res.status).toBe(400);
    expect(linesOf(res.log, "logAudit")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("lost race: the round deleted while waiting → 404 roundNotFound", async () => {
    swissFinished();
    world.onSql(LOCK_ROUND, () => []);
    const res = await patch({ action: "reopen" }, 2);
    expect(res.status).toBe(404);
    expect(res).toMatchSnapshot();
  });

  /** A decided single-stage bracket: its stage and the tournament COMPLETED. */
  function decidedBracket(type: "KNOCKOUT" | "KNOCKOUT_TEAM") {
    seedTournament(type, { rounds: 1, status: "COMPLETED", koGamesPerMatch: 1 });
    world.seed("stage", [{ id: "s0", tournamentId: "t1", index: 0, name: "KO", pairingSystem: type, status: "COMPLETED" }]);
    if (type === "KNOCKOUT") {
      seedPlayers(2);
      seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED", koRoundIndex: 0, stageId: "s0" }, [
        ["g11", "p1", "p2", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
      ]);
    } else {
      seedTeams(2, 2);
      seedTeamRound({ id: "r1", roundNumber: 1, status: "COMPLETED", koRoundIndex: 0, stageId: "s0" }, [
        { id: "m1", home: "T1", away: "T2", results: ["WHITE_WIN", "WHITE_WIN"], extra: { koBracketSlot: 1 } },
      ]);
    }
  }

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)(
    "decision 2026-12-13: %s final reopened: the tournament IN_PROGRESS again, its decided bracket stage ACTIVE",
    async (type) => {
      decidedBracket(type);
      const res = await patch({ action: "reopen" }, 1);
      expect(res.status).toBe(200);
      expect(world.get("round", "r1")?.status).toBe("IN_PROGRESS");
      expect(world.get("tournament", "t1")?.status).toBe("IN_PROGRESS");
      expect(world.get("stage", "s0")?.status).toBe("ACTIVE");
      expect(linesOf(res.log, "logAudit").map((l) => l.match(/"type":"(\w+)"\}\]$/)?.[1])).toEqual([
        "ROUND_REOPENED",
        "TOURNAMENT_STATUS_CHANGED",
      ]);
      if (type === "KNOCKOUT") expect(res).toMatchSnapshot();
    },
  );

  /** A Swiss → knockout pipeline, both stages decided: the final (round 3) is the knockout stage's. */
  function decidedPipeline() {
    seedTournament("SWISS", { rounds: 2, status: "COMPLETED", koGamesPerMatch: 1 });
    world.seed("stage", [
      { id: "s0", tournamentId: "t1", index: 0, name: "Swiss", pairingSystem: "SWISS", status: "COMPLETED" },
      { id: "s1", tournamentId: "t1", index: 1, name: "Final", pairingSystem: "KNOCKOUT", status: "COMPLETED" },
    ]);
    seedPlayers(2);
    seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED", stageId: "s0" }, [["g11", "p1", "p2", "DRAW"]]);
    seedRound({ id: "r3", roundNumber: 3, status: "COMPLETED", stageId: "s1", koRoundIndex: 0 }, [
      ["g31", "p1", "p2", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
    ]);
  }

  test("decision 2026-12-13: the final of a knockout stage that ends a pipeline reopened: stage ACTIVE, tournament IN_PROGRESS", async () => {
    decidedPipeline();
    const res = await patch({ action: "reopen" }, 3);
    expect(res.status).toBe(200);
    expect(world.get("stage", "s1")?.status).toBe("ACTIVE");
    expect(world.get("tournament", "t1")?.status).toBe("IN_PROGRESS");
  });

  test("a round of a decided score stage of a pipeline reopened: the stage is reopened by its own route, the tournament stays COMPLETED", async () => {
    decidedPipeline();
    const res = await patch({ action: "reopen" }, 1);
    expect(res.status).toBe(200);
    expect(world.get("stage", "s0")?.status).toBe("COMPLETED");
    expect(world.get("stage", "s1")?.status).toBe("COMPLETED");
    expect(world.get("tournament", "t1")?.status).toBe("COMPLETED");
  });
});

// ── forceComplete ──────────────────────────────────────────────────────────

describe("forceComplete — individual (SWISS)", () => {
  function swissStuck() {
    seedTournament("SWISS", { rounds: 1 });
    seedPlayers(5);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS" }, [
      ["g1", "p1", "p2", "WHITE_WIN"],
      ["g2", "p3", "p4"],
      ["bye", "p5", null, "BYE"],
    ]);
  }

  test("open games without acknowledgement: 409 FORCE_COMPLETE_ROUND block, no backup, no transaction", async () => {
    swissStuck();
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged in the body: backup ROUND_FORCE_COMPLETED before the transaction, open game forced, audits, tournament completed", async () => {
    swissStuck();
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(world.get("pairing", "g2")?.result).toBe("DOUBLE_FORFEIT");
    expect(world.get("round", "r1")?.status).toBe("COMPLETED");
    const backup = res.log.indexOf('createAutoBackup ["t1","ROUND_FORCE_COMPLETED",1]');
    expect(backup).toBeGreaterThanOrEqual(0);
    expect(backup).toBeLessThan(res.log.indexOf("db.$transaction:begin"));
    expect(res).toMatchSnapshot();
  });

  test("acknowledged by ?ack= with a chosen result", async () => {
    swissStuck();
    const res = await patch(
      { action: "forceComplete", result: "WHITE_WIN_FORFEIT" },
      1,
      "?ack=FORCE_COMPLETE_ROUND",
    );
    expect(res.status).toBe(200);
    expect(world.get("pairing", "g2")?.result).toBe("WHITE_WIN_FORFEIT");
    expect(res).toMatchSnapshot();
  });

  test("every game has a result, round stuck IN_PROGRESS: status recomputed, no backup, no BLOCK_OVERRIDDEN", async () => {
    swissStuck();
    world.get("pairing", "g2")!.result = "DRAW";
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "createAutoBackup")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a COMPLETED round: 400 roundAlreadyCompleted; a PENDING placeholder: 400 roundNotPaired", async () => {
    swissStuck();
    world.get("round", "r1")!.status = "COMPLETED";
    const completed = await patch({ action: "forceComplete" });
    world.get("round", "r1")!.status = "PENDING";
    const pending = await patch({ action: "forceComplete" });
    expect([completed.status, pending.status]).toEqual([400, 400]);
    expect({ completed, pending }).toMatchSnapshot();
  });

  test("an OPERATIONS collaborator: 403, nothing written", async () => {
    swissStuck();
    session.userId = "u2";
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(403);
    expect(res).toMatchSnapshot();
  });

  test("a result entered while waiting for the lock is kept: nothing left to force", async () => {
    swissStuck();
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("pairing", "g2")!.result = "BLACK_WIN"));
      return [{ status: w.get("round", id as string)!.status }];
    });
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(world.get("pairing", "g2")?.result).toBe("BLACK_WIN");
    expect(res).toMatchSnapshot();
  });

  test("a round completed while waiting: 400 under the lock, rolled back", async () => {
    swissStuck();
    world.onSql(LOCK_ROUND, () => [{ status: "COMPLETED" }]);
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("a result cleared while waiting makes an unaccepted open game: 409 under the lock, rolled back", async () => {
    swissStuck();
    world.get("pairing", "g2")!.result = "DRAW";
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("pairing", "g2")!.result = "NOT_PLAYED"));
      return [{ status: w.get("round", id as string)!.status }];
    });
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(world.get("pairing", "g2")?.result).toBe("NOT_PLAYED");
    expect(res).toMatchSnapshot();
  });
});

describe("forceComplete — KNOCKOUT (only undecided matches are forced)", () => {
  test("two games per match: the decided match's unplayed game stays, the undecided match is forced", async () => {
    seedTournament("KNOCKOUT", { rounds: 2, koGamesPerMatch: 2 });
    seedPlayers(4);
    seedRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS", koRoundIndex: 0 }, [
      ["a1", "p1", "p4", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
      ["a2", "p4", "p1", "BLACK_WIN", { koBracketSlot: 1, koMatchNumber: 2 }],
      ["b1", "p2", "p3", "DRAW", { koBracketSlot: 2, koMatchNumber: 1 }],
      ["b2", "p3", "p2", "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 2 }],
    ]);
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(world.get("pairing", "b2")?.result).toBe("DOUBLE_FORFEIT");
    expect(res).toMatchSnapshot();
  });
});

describe("forceComplete — team rounds", () => {
  function teamStuck(type: string) {
    seedTournament(type, { rounds: 1, koGamesPerMatch: 1 });
    seedTeams(5, 2);
    seedTeamRound({ id: "r1", roundNumber: 1, status: "IN_PROGRESS", ...(type === "KNOCKOUT_TEAM" ? { koRoundIndex: 0 } : {}) }, [
      { id: "m1", home: "T1", away: "T2", results: ["WHITE_WIN", "DRAW"], extra: { homeScore: 1.5, awayScore: 0.5 } },
      { id: "m2", home: "T3", away: "T4", results: ["BLACK_WIN"], extra: { awayScore: 1 } },
      { id: "m3", home: "T5", away: null },
    ]);
  }

  test("SWISS_TEAM without acknowledgement: 409 counting open boards (bye boards never)", async () => {
    teamStuck("SWISS_TEAM");
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
  });

  test("SWISS_TEAM acknowledged: boards forced, match score recomputed, round completed, team audits", async () => {
    teamStuck("SWISS_TEAM");
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(world.get("boardPairing", "m2-b2")?.result).toBe("DOUBLE_FORFEIT");
    expect(world.get("round", "r1")?.status).toBe("COMPLETED");
    expect(res).toMatchSnapshot();
  });

  test("KNOCKOUT_TEAM acknowledged: the same team branch", async () => {
    teamStuck("KNOCKOUT_TEAM");
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});
