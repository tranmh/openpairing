/**
 * Characterization of PUT /api/tournaments/[id] — the guards and the two
 * simple actions (`autoAssignGroups`, `setStatus`), before Issue 3 moves them
 * to src/lib/tournament-settings/ (docs/plans/entropy-refactoring-round-2.md).
 *
 * `setStatus` does not read the tournament type, so one type (SWISS) stands
 * for all seven. `autoAssignGroups` is the Scheveningen helper: only a
 * ROUND_ROBIN in rrMode scheveningen (where the players page offers it) runs
 * it; all seven types are covered.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/images/service", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["deleteAllTournamentImages"]),
);

import { characterize, resetWorld, session, world } from "./harness";
import { PARAMS, PUT_URL, seedTournament, type TournamentSeed } from "./tournament-fixtures";
import { PUT } from "../../route";

const put = (body: unknown, url = PUT_URL) => characterize(PUT, { method: "PUT", url, body, params: PARAMS });

beforeEach(() => {
  resetWorld();
});

describe("PUT guards (requireTournamentAccess → requireConfigPermission)", () => {
  test("an OPERATIONS collaborator: 403 requiresFullAccess before any write", async () => {
    seedTournament();
    session.userId = "u4";
    const res = await put({ name: "Renamed" });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "apiError.requiresFullAccess" });
    expect(res.log).toEqual([]);
    expect(world.get("tournament", "t1")!.name).toBe("Open");
    expect(res).toMatchSnapshot();
  });

  test("the same body from a FULL collaborator is written", async () => {
    seedTournament();
    session.userId = "u5";
    const res = await put({ name: "Renamed" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.name).toBe("Renamed");
  });

  test("a foreign arbiter (read-only access): 403", async () => {
    seedTournament();
    session.userId = "u2";
    const res = await put({ name: "Renamed" });
    expect(res).toMatchSnapshot();
    expect(res.status).toBe(403);
  });

  test("an unknown role: 403; anonymous: 401", async () => {
    seedTournament();
    session.userId = "u3";
    expect((await put({ name: "X" })).status).toBe(403);
    session.userId = null;
    const anon = await put({ name: "X" });
    expect(anon).toMatchSnapshot();
    expect(anon.status).toBe(401);
  });

  test("an unknown tournament: 404 from the guard", async () => {
    seedTournament();
    const res = await characterize(PUT, { method: "PUT", url: "/api/tournaments/nope", body: {}, params: { id: "nope" } });
    expect(res).toMatchSnapshot();
  });
});

describe("PUT { action: autoAssignGroups }", () => {
  const scheveningen = { type: "ROUND_ROBIN", extra: { rrMode: "scheveningen" } };

  test("active players by rating, the stronger half A (floor), one batch of player updates", async () => {
    seedTournament({ ...scheveningen, players: 5, extra: { ...scheveningen.extra, sortingDisplay: "INT_THEN_NAT_RATING" } });
    world.seed("player", [{ id: "px", tournamentId: "t1", firstName: "W", lastName: "D", startingRank: 9, active: false, ratingNational: 2900 }]);
    const res = await put({ action: "autoAssignGroups" });
    expect(res.body).toEqual({ success: true, groupA: 2, groupB: 3 });
    expect(world.get("player", "px")!.group).toBeNull();
    expect(res).toMatchSnapshot();
  });

  test("no players: an empty batch", async () => {
    seedTournament({ ...scheveningen, players: 0 });
    expect(await put({ action: "autoAssignGroups" })).toMatchSnapshot();
  });

  test("every player of the tournament locked first (one statement), then the group writes and an audit entry, in one transaction", async () => {
    seedTournament({ ...scheveningen, players: 4, extra: { ...scheveningen.extra, sortingDisplay: "NAT_RATING" } });
    world.get("player", "p4")!.group = "A";
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(200);
    expect(res.log[0]).toBe("db.$transaction:begin");
    expect(res.log[1]).toMatch(/^tx\.\$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = \? FOR NO KEY UPDATE \["t1"\]$/);
    const writes = res.log.filter((l) => /^(db|tx)\.player\.update /.test(l));
    expect(writes.length).toBe(4);
    expect(writes.every((l) => l.startsWith("tx."))).toBe(true);
    const audit = res.log.filter((l) => l.startsWith("logAudit"));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatch(/^logAudit \(tx\) /);
    expect(audit[0]).toContain('"type":"TOURNAMENT_SETTINGS_UPDATED"');
    expect(audit[0]).toContain('"action":"autoAssignGroups"');
    // p4 moved from A to B; p1, p2 (A) and p3 (B) had no group before.
    expect(audit[0]).toContain('{"from":"A","playerId":"p4","to":"B"}');
    expect(res.log.at(-1)).toBe("db.$transaction:commit");
  });

  test.each([
    ["SWISS", {}],
    ["ROUND_ROBIN", { rrMode: "standard" }],
    ["ROUND_ROBIN", { rrMode: "simultaneous" }],
    ["WAM", { rrMode: "scheveningen" }],
    ["KNOCKOUT", {}],
    ["SWISS_TEAM", {}],
    ["RR_TEAM", { rrMode: "scheveningen" }],
    ["KNOCKOUT_TEAM", {}],
  ])("%s %j: 400 AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN, nothing written", async (type, extra) => {
    seedTournament({ type, players: 4, extra });
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "tournamentApi.autoAssignGroupsScheveningenOnly",
      code: "AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN",
    });
    expect(res.log).toEqual([]);
    expect(world.rows("player").every((p) => p.group == null)).toBe(true);
  });

  test("decision 2026-12-13: a round that is not PENDING exists: 409 SCHEVENINGEN_GROUPS_SCHEDULE_BOUND, nothing written", async () => {
    seedTournament({ ...scheveningen, players: 4, roundsList: [{ n: 1, status: "COMPLETED" }, { n: 2, status: "PAIRED" }] });
    for (const [id, g] of [["p1", "B"], ["p2", "B"], ["p3", "A"], ["p4", "A"]]) world.get("player", id)!.group = g;
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND",
      error: "tournamentApi.autoAssignGroupsScheduleBound",
      block: { code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND", reason: "blocks.reason.SCHEVENINGEN_GROUPS_SCHEDULE_BOUND" },
    });
    expect(res.log.some((l) => /player\.update /.test(l))).toBe(false);
    expect(world.rows("player").map((p) => p.group)).toEqual(["B", "B", "A", "A"]);
  });

  // Review F5: the player lock (FOR NO KEY UPDATE) does not conflict with a
  // pairing insert's key share; every round-creating transaction meets the
  // others at the Tournament row (src/lib/rounds/lock.ts). Taken after the
  // players (lock order), then the rounds are read: a generation that held
  // it commits first and its round is seen.
  test("a round generation committing while the action waits on the Tournament row: 409 SCHEVENINGEN_GROUPS_SCHEDULE_BOUND, rolled back", async () => {
    seedTournament({ ...scheveningen, players: 4 });
    world.onSql(/^SELECT "type" FROM "Tournament" WHERE "id" = \? FOR NO KEY UPDATE$/, () => {
      world.seed("round", [{ id: "r1", tournamentId: "t1", stageId: "s0", roundNumber: 1, status: "PAIRED", pairingSystem: "ROUND_ROBIN" }]);
      return [{ type: "ROUND_ROBIN" }];
    });
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND" });
    const locks = res.log.filter((l) => /FOR NO KEY UPDATE/.test(l)).map((l) => l.replace(/^tx\.\$queryRaw (SELECT "\w+" FROM "\w+").*$/, "$1"));
    expect(locks).toEqual(['SELECT "id" FROM "Player"', 'SELECT "type" FROM "Tournament"']);
    expect(res.log.some((l) => /player\.update /.test(l))).toBe(false);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
  });

  test("only a PENDING placeholder round: groups assigned as before", async () => {
    seedTournament({ ...scheveningen, players: 4, roundsList: [{ n: 1, status: "PENDING" }] });
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, groupA: 2, groupB: 2 });
  });

  test("a WAM whose schedule paired its groups keeps them (no regrouping behind findWamGroupChangeBlock)", async () => {
    seedTournament({ type: "WAM", players: 4, roundsList: [{ n: 1, status: "PAIRED" }] });
    for (const [id, g] of [["p1", "G1"], ["p2", "G1"], ["p3", "G2"], ["p4", "G2"]]) world.get("player", id)!.group = g;
    const res = await put({ action: "autoAssignGroups" });
    expect(res.status).toBe(400);
    expect(world.rows("player").map((p) => p.group)).toEqual(["G1", "G1", "G2", "G2"]);
  });
});

describe("PUT { action: setStatus }", () => {
  test("IN_PROGRESS → COMPLETED: written outside a transaction, audited (no tx, manual)", async () => {
    seedTournament({ status: "IN_PROGRESS", roundsList: [1] });
    const res = await put({ action: "setStatus", status: "COMPLETED" });
    expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
    expect(res).toMatchSnapshot();
  });

  test.each<[string, TournamentSeed]>([
    ["no round", { status: "IN_PROGRESS" }],
    ["only a PENDING placeholder", { status: "IN_PROGRESS", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] }],
    ["SETUP, never started", { status: "SETUP" }],
    ["a PAIRED round without a result (review F10)", { status: "IN_PROGRESS", roundsList: [{ n: 1, status: "PAIRED" }] }],
  ])("decision 2026-12-13: COMPLETED refused with %s: 400 completeNeedsPlayedRound (with its code), nothing written", async (_name, seed) => {
    seedTournament(seed);
    const res = await put({ action: "setStatus", status: "COMPLETED" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.completeNeedsPlayedRound", code: "completeNeedsPlayedRound" });
    expect(res.log).toEqual([]);
    expect(world.get("tournament", "t1")!.status).toBe(seed.status);
  });

  // Review F10: a played round is a COMPLETED round or one with an entered
  // result — an individual game, a team board, a forfeited team match. A bye
  // (written by the generator) is no entered result.
  const pairedRound = { status: "IN_PROGRESS", roundsList: [{ n: 1, status: "PAIRED" }] };
  const game = (result: string) => ({ id: "g1", roundId: "r1", boardNumber: 1, whitePlayerId: "p1", blackPlayerId: result.includes("BYE") ? null : "p2", result });

  test("a PAIRED round whose only result is a bye: refused", async () => {
    seedTournament(pairedRound);
    world.seed("pairing", [game("BYE")]);
    const res = await put({ action: "setStatus", status: "COMPLETED" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "completeNeedsPlayedRound" });
  });

  test.each<[string, () => void]>([
    ["an entered game result", () => world.seed("pairing", [game("DRAW")])],
    ["an entered team board result", () => {
      world.seed("teamPairing", [{ id: "tp1", roundId: "r1", homeTeamId: "tm1", awayTeamId: "tm2", matchNumber: 1, isForfeit: false }]);
      world.seed("boardPairing", [{ id: "b1", teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }]);
    }],
    ["a forfeited team match", () => {
      world.seed("teamPairing", [{ id: "tp1", roundId: "r1", homeTeamId: "tm1", awayTeamId: "tm2", matchNumber: 1, isForfeit: true }]);
    }],
  ])("a PAIRED round with %s: COMPLETED is written", async (_name, seedResult) => {
    seedTournament(pairedRound);
    seedResult();
    const res = await put({ action: "setStatus", status: "COMPLETED" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
  });

  test("COMPLETED → IN_PROGRESS (reopen)", async () => {
    seedTournament({ status: "COMPLETED" });
    expect(await put({ action: "setStatus", status: "IN_PROGRESS" })).toMatchSnapshot();
  });

  test("the status it already has: 200, nothing written, no audit", async () => {
    seedTournament({ status: "COMPLETED" });
    const res = await put({ action: "setStatus", status: "COMPLETED" });
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test.each(["SETUP", "PENDING", undefined])("refused: status %s → 400 validationFailed, nothing written", async (status) => {
    seedTournament({ status: "IN_PROGRESS" });
    const res = await put({ action: "setStatus", status });
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});
