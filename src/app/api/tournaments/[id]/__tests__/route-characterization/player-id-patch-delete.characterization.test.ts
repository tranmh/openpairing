/**
 * Characterization of PATCH and DELETE /api/tournaments/[id]/players/[playerId]
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0).
 *
 * PATCH: withdraw / reinstate (withdrawnAt and the reason cleared, the
 * not-paired notice of an open Swiss round), PLAYER_ACTIVE_ELSEWHERE (block,
 * acceptance by body or query with a backup first and BLOCK_OVERRIDDEN, the
 * re-check under the player's row lock), the audit type (an active toggle
 * and a group / subgroup change in one PATCH: both, the toggle first; no
 * change, no audit), subgroups, the
 * WAM schedule-bound group, the 400 / 404s.
 *
 * DELETE: the global-order lock (rounds, the player FOR UPDATE, the
 * Tournament row, the round set), DELETE_PLAYER_WITH_GAMES (games and board
 * games; a bye row is no game; not acknowledgeable), PLAYER_REMOVED, the 404,
 * the re-run when a round appeared while waiting (at most three attempts).
 *
 * Type variants: PATCH reads the type only for the WAM group check (WAM vs
 * the rest, SWISS standing in) and the notice (Swiss "byes" vs the fixed
 * schedules, ROUND_ROBIN standing in); DELETE only distinguishes games
 * (Pairing) from board games (BoardPairing, SWISS_TEAM standing in for the
 * three team types).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("next-intl/server", async () => (await import("./player-fixtures")).intlWithParamsModule());

import { characterize, linesOf, recorder, resetWorld, world } from "./harness";
import {
  auditsOf,
  resetRanks,
  seedGame,
  seedMoveAudit,
  seedOwner,
  seedPlayer,
  seedRound,
  seedTeam,
  seedTournament,
} from "./player-fixtures";
import { DELETE, PATCH } from "../../players/[playerId]/route";

const T = "ta";
const OTHER = "tb";

function patch(body: unknown, query = "", playerId = "p1") {
  return characterize(PATCH, {
    method: "PATCH",
    url: `/api/tournaments/${T}/players/${playerId}${query}`,
    body,
    params: { id: T, playerId },
  });
}

function del(playerId = "p1", query = "") {
  return characterize(DELETE, {
    method: "DELETE",
    url: `/api/tournaments/${T}/players/${playerId}${query}`,
    params: { id: T, playerId },
  });
}

beforeEach(() => {
  resetWorld();
  resetRanks();
  seedOwner();
  seedTournament(T, { status: "IN_PROGRESS" });
  seedTournament(OTHER);
  seedPlayer("p1", T, { userId: "person-1" });
  seedPlayer("p2", T);
  seedPlayer("p3", T);
});

describe("players/[playerId] PATCH — withdraw / reinstate", () => {
  test("withdraw: PLAYER_WITHDRAWN in the transaction, no row lock, no notice", async () => {
    const r = await patch({ active: false });
    expect(r.status).toBe(200);
    expect(auditsOf(r.log).map((a) => [a.type, a.tx])).toEqual([["PLAYER_WITHDRAWN", true]]);
    expect(r.log.some((l) => l.includes("FOR UPDATE"))).toBe(false);
    expect(r).toMatchSnapshot();
  });

  test("reinstate: withdrawnAt and the reason cleared, the row locked first, the open-round notice", async () => {
    Object.assign(world.get("player", "p1")!, { active: false, withdrawnAt: new Date(0), withdrawnReason: "portal" });
    seedRound("r1", T, 1, "COMPLETED");
    seedRound("r2", T, 2, "PAIRED");
    seedGame("g1", "r2", 1, "p2", "p3");
    const r = await patch({ active: true });
    expect(world.get("player", "p1")).toMatchObject({ active: true, withdrawnAt: null, withdrawnReason: null });
    expect(r.log[1]).toBe('tx.$queryRaw SELECT "id" FROM "Player" WHERE "id" = ? FOR UPDATE ["p1"]');
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_REINSTATED"]);
    expect(r).toMatchSnapshot();
  });

  test("reinstate in a round robin: no notice (a fixed schedule)", async () => {
    world.get("tournament", T)!.type = "ROUND_ROBIN";
    world.get("player", "p1")!.active = false;
    seedRound("r1", T, 1, "PAIRED");
    const r = await patch({ active: true });
    expect(r).toMatchSnapshot();
  });

  test("reinstate an active player: no change, no audit, no lock", async () => {
    const r = await patch({ active: true });
    expect(auditsOf(r.log)).toEqual([]);
    expect(r).toMatchSnapshot();
  });

  test("an active toggle together with a group change: both audited, the toggle first", async () => {
    const r = await patch({ active: false, group: "B" });
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_WITHDRAWN", "PLAYER_UPDATED"]);
    expect(world.get("player", "p1")!.group).toBe("B");
  });
});

describe("players/[playerId] PATCH — PLAYER_ACTIVE_ELSEWHERE", () => {
  beforeEach(() => {
    Object.assign(world.get("player", "p1")!, { active: false });
    seedPlayer("q1", OTHER, { userId: "person-1", name: "Player p1" });
  });

  test("not acknowledged: 409, nothing backed up or written", async () => {
    const r = await patch({ active: true });
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("PLAYER_ACTIVE_ELSEWHERE");
    expect(r.log).toEqual([]);
    expect(r).toMatchSnapshot();
  });

  test("acknowledged in the body: backup first, row lock, reinstated, BLOCK_OVERRIDDEN", async () => {
    const r = await patch({ active: true, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] });
    expect(r.status).toBe(200);
    expect(r.log[0]).toBe('createAutoBackup ["ta","BLOCK_OVERRIDE"]');
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_REINSTATED", "BLOCK_OVERRIDDEN"]);
    expect(r).toMatchSnapshot();
  });

  test("acknowledged by ?ack= in the query", async () => {
    const r = await patch({ active: true }, "?ack=PLAYER_ACTIVE_ELSEWHERE");
    expect(r.status).toBe(200);
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_REINSTATED", "BLOCK_OVERRIDDEN"]);
  });

  test("the person found by the recorded move link (no shared identity)", async () => {
    world.get("player", "q1")!.userId = null;
    seedPlayer("q2", OTHER, { name: "Renamed" });
    seedMoveAudit("au1", T, { fromTournamentId: T, toTournamentId: OTHER, moves: [{ sourcePlayerId: "p1", targetPlayerId: "q2", mode: "copied" }] });
    const r = await patch({ active: true });
    expect(r.status).toBe(409);
    expect(r).toMatchSnapshot();
  });

  test("active elsewhere only by the time of the row lock (a move committed meanwhile): 409, rolled back", async () => {
    world.get("player", "q1")!.active = false;
    world.onSql(/^SELECT "id" FROM "Player" WHERE "id" = \? FOR UPDATE$/, () => {
      world.get("player", "q1")!.active = true;
      return undefined;
    });
    const r = await patch({ active: true });
    expect(r.status).toBe(409);
    expect(r.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("player", "p1")!.active).toBe(false);
    expect(r).toMatchSnapshot();
  });
});

describe("players/[playerId] PATCH — groups and subgroups", () => {
  test("a group change: PLAYER_UPDATED with group and subgroup before / after", async () => {
    const r = await patch({ group: "B" });
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_UPDATED"]);
    expect(r).toMatchSnapshot();
  });

  test("the same group again: no audit", async () => {
    world.get("player", "p1")!.group = "B";
    const r = await patch({ group: "B" });
    expect(auditsOf(r.log)).toEqual([]);
  });

  test("a subgroup of this tournament: assigned, PLAYER_UPDATED; null unassigns", async () => {
    world.seed("subgroup", [{ id: "sg1", tournamentId: T, name: "U10" }]);
    let r = await patch({ subgroupId: "sg1" });
    expect(world.get("player", "p1")!.subgroupId).toBe("sg1");
    expect(r).toMatchSnapshot();
    recorder.log.length = 0;
    r = await patch({ subgroupId: null });
    expect(world.get("player", "p1")!.subgroupId).toBeNull();
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_UPDATED"]);
  });

  test("a subgroup of another tournament: 404 subgroupNotFound, nothing written", async () => {
    world.seed("subgroup", [{ id: "sg9", tournamentId: OTHER, name: "U10" }]);
    const r = await patch({ subgroupId: "sg9" });
    expect(r).toMatchSnapshot();
  });

  test("WAM: a paired player's group change refused, rolled back", async () => {
    world.get("tournament", T)!.type = "WAM";
    world.get("player", "p1")!.group = "A";
    seedRound("r1", T, 1, "PAIRED");
    seedGame("g1", "r1", 1, "p1", "p2");
    const r = await patch({ group: "B" });
    expect(r.status).toBe(409);
    expect(world.get("player", "p1")!.group).toBe("A");
    expect(r).toMatchSnapshot();
  });

  test("an empty body: 400 validationFailed", async () => {
    const r = await patch({});
    expect(r).toMatchSnapshot();
  });

  test("a JSON null body: 400 validationFailed", async () => {
    const r = await patch("null");
    expect(r.status).toBe(400);
  });

  test("an unknown player: the update's P2025 answers 404 playerNotFound", async () => {
    const r = await patch({ active: false }, "", "nope");
    expect(r.status).toBe(404);
    expect(r).toMatchSnapshot();
  });
});

describe("players/[playerId] DELETE", () => {
  test("no games: locks, deleted, PLAYER_REMOVED in the transaction", async () => {
    const r = await del();
    expect(r.status).toBe(200);
    expect(world.get("player", "p1")).toBeUndefined();
    expect(auditsOf(r.log).map((a) => [a.type, a.tx])).toEqual([["PLAYER_REMOVED", true]]);
    expect(r).toMatchSnapshot();
  });

  test("a bye row only (a late entrant's missed round): deletable, the row cascades", async () => {
    seedRound("r1", T, 1, "COMPLETED");
    seedGame("bye1", "r1", 1, "p1", null, "ZERO_POINT_BYE");
    const r = await del();
    expect(r.status).toBe(200);
    expect(world.get("pairing", "bye1")).toBeUndefined();
  });

  test("with games: DELETE_PLAYER_WITH_GAMES (rounds listed), rolled back", async () => {
    seedRound("r1", T, 1, "COMPLETED");
    seedRound("r2", T, 2, "PAIRED");
    seedGame("g1", "r1", 1, "p1", "p2", "DRAW");
    seedGame("g2", "r2", 1, "p3", "p1");
    const r = await del();
    expect(r.status).toBe(409);
    expect(r.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("player", "p1")).toBeDefined();
    expect(r).toMatchSnapshot();
  });

  test("with games, acknowledged: still refused (not overridable)", async () => {
    seedRound("r1", T, 1, "COMPLETED");
    seedGame("g1", "r1", 1, "p1", "p2", "DRAW");
    const r = await del("p1", "?ack=DELETE_PLAYER_WITH_GAMES");
    expect(r.status).toBe(409);
    expect(world.get("player", "p1")).toBeDefined();
  });

  test("team tournament, board games: refused", async () => {
    world.get("tournament", T)!.type = "SWISS_TEAM";
    seedTeam("tm1", T, ["p1"]);
    seedTeam("tm2", T, ["p2"]);
    seedRound("r1", T, 1, "COMPLETED");
    world.seed("teamPairing", [{ id: "tp1", roundId: "r1", homeTeamId: "tm1", awayTeamId: "tm2", matchNumber: 1 }]);
    world.seed("boardPairing", [{ id: "bp1", teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", result: "DRAW" }]);
    const r = await del();
    expect(r.status).toBe(409);
    expect(r).toMatchSnapshot();
  });

  test("an unknown player: 404 playerNotFound under the lock, rolled back", async () => {
    const r = await del("nope");
    expect(r).toMatchSnapshot();
  });

  test("a round created while waiting: the transaction runs again with it locked", async () => {
    let added = false;
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \?$/, () => {
      if (!added) {
        added = true;
        seedRound("r-new", T, 1, "PENDING");
      }
      return undefined;
    });
    const r = await del();
    expect(r.status).toBe(200);
    expect(linesOf(r.log, "db.$transaction")).toEqual([
      "db.$transaction:begin",
      "db.$transaction:commit",
      "db.$transaction#2:begin",
      "db.$transaction#2:commit",
    ]);
    expect(r).toMatchSnapshot();
  });

  test("a new round at every attempt: the third attempt proceeds (PLAYER_DELETION_ATTEMPTS)", async () => {
    let n = 0;
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \?$/, () => {
      n += 1;
      seedRound(`r-new-${n}`, T, n, "PENDING");
      return undefined;
    });
    const r = await del();
    expect(r.status).toBe(200);
    expect(linesOf(r.log, "db.$transaction").filter((l) => l.endsWith(":begin"))).toHaveLength(3);
    expect(world.get("player", "p1")).toBeUndefined();
  });
});
