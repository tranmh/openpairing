/**
 * Characterization of POST /api/tournaments/[id]/players/move — the refusals
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0): every answer
 * that writes nothing. Driven through the real handler against the in-memory
 * world (`./world.ts`); each case pins the response and the trace (no write,
 * no backup, no audit) as a file snapshot.
 *
 * Not reachable through the handler (pinned by unit tests of
 * `assertMovable` in src/lib/__tests__/player-move.test.ts): EMPTY_SELECTION
 * (the schema answers an empty `playerIds` first) and the route's own
 * "source / destination not found" 404 (both guards read the tournament
 * first and answer 404 themselves).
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

import { characterize, resetWorld, world } from "./harness";
import { DST, SRC, resetRanks, seedGame, seedOwner, seedPlayer, seedRound, seedTournament } from "./player-fixtures";
import { POST } from "../../players/move/route";

function move(body: Record<string, unknown> = {}, query = "") {
  return characterize(POST, {
    method: "POST",
    url: `/api/tournaments/${SRC}/players/move${query}`,
    body: { destinationTournamentId: DST, playerIds: ["p1"], ...body },
    params: { id: SRC },
  });
}

/** Nothing written, backed up or audited. */
function expectNoEffect(log: string[]) {
  expect(log.filter((l) => !l.startsWith("db.$transaction") && !l.startsWith("tx."))).toEqual([]);
  expect(log.some((l) => /^tx\.\w+\.(create|update|upsert|delete)/.test(l))).toBe(false);
}

beforeEach(() => {
  resetWorld();
  resetRanks();
  seedOwner();
  seedTournament(SRC);
  seedTournament(DST);
  seedPlayer("p1", SRC);
  seedPlayer("p2", SRC);
  seedPlayer("q1", DST);
});

describe("players/move POST — refusals", () => {
  test("an empty selection: the schema's 400 (EMPTY_SELECTION is unreachable)", async () => {
    const r = await move({ playerIds: [] });
    expect(r.status).toBe(400);
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("a missing body field: 400 validationFailed", async () => {
    const r = await move({ destinationTournamentId: undefined });
    expect(r.status).toBe(400);
    expect(r).toMatchSnapshot();
  });

  test("the destination is not writable by the caller: its guard's 403", async () => {
    world.seed("user", [{ id: "u2", role: "ARBITER", email: "other@example.org", name: "Other" }]);
    world.get("tournament", DST)!.createdById = "u2";
    const r = await move();
    expect(r.status).toBe(403);
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the destination does not exist: its guard's 404", async () => {
    const r = await move({ destinationTournamentId: "nope" });
    expect(r.status).toBe(404);
    expect(r).toMatchSnapshot();
  });

  test("SAME_TOURNAMENT: 400 moveSameTournament", async () => {
    const r = await move({ destinationTournamentId: SRC });
    expect(r.body).toEqual({ error: "apiError.moveSameTournament" });
    expect(r).toMatchSnapshot();
  });

  test("NO_EVENT: either side outside an event, 409 moveNoEvent", async () => {
    world.get("tournament", SRC)!.eventId = null;
    const r = await move();
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: "apiError.moveNoEvent" });
    expect(r).toMatchSnapshot();
  });

  test("NOT_SAME_EVENT: 409 moveNotSameEvent", async () => {
    world.seed("event", [{ id: "e2", name: "Other", publicSlug: "other", createdById: "u1" }]);
    world.get("tournament", DST)!.eventId = "e2";
    const r = await move();
    expect(r.body).toEqual({ error: "apiError.moveNotSameEvent" });
    expect(r).toMatchSnapshot();
  });

  test("PLAYER_NOT_IN_SOURCE: a player of another tournament, 404", async () => {
    const r = await move({ playerIds: ["p1", "q1"] });
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: "apiError.movePlayerNotInSource" });
    expect(r).toMatchSnapshot();
  });

  test("a group for a destination that is not a WAM: 400 with details", async () => {
    const r = await move({ group: "A" });
    expect(r.status).toBe(400);
    expect(r).toMatchSnapshot();
  });

  test("missed rounds for a target that has not started: 400 MISSED_ROUNDS_INVALID", async () => {
    const r = await move({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(r.status).toBe(400);
    expect((r.body as { code: string }).code).toBe("MISSED_ROUNDS_INVALID");
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test.each([
    ["SWISS", "reopenTournament"],
    ["KNOCKOUT", "copyTournament"],
  ])("a finished %s target: class ii MOVE_DEST_COMPLETED even acknowledged (workaround %s)", async (type, workaround) => {
    const dst = world.get("tournament", DST)!;
    dst.type = type;
    dst.status = "COMPLETED";
    seedRound("rb1", DST, 1, "COMPLETED");
    const r = await move({ acknowledge: ["MOVE_DEST_COMPLETED", "MOVE_DEST_STARTED"] });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).toContain(workaround);
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the source started, not acknowledged: MOVE_SOURCE_STARTED, nothing backed up", async () => {
    seedRound("ra1", SRC, 1, "COMPLETED");
    const r = await move();
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MOVE_SOURCE_STARTED");
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the target started, not acknowledged: MOVE_DEST_STARTED", async () => {
    seedRound("rb1", DST, 1, "COMPLETED");
    const r = await move();
    expect((r.body as { code: string }).code).toBe("MOVE_DEST_STARTED");
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("an open game in the source: class ii MOVE_OPEN_GAME, even with the start accepted", async () => {
    seedRound("ra1", SRC, 1, "COMPLETED");
    seedRound("ra2", SRC, 2, "PAIRED");
    seedGame("g1", "ra2", 1, "p1", "p2");
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED", "MOVE_OPEN_GAME"] });
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MOVE_OPEN_GAME");
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("an open board game in a team source counts too", async () => {
    world.get("tournament", SRC)!.type = "SWISS_TEAM";
    seedRound("ra1", SRC, 1, "IN_PROGRESS");
    world.seed("team", [
      { id: "tm1", tournamentId: SRC, name: "T1", startingRank: 1 },
      { id: "tm2", tournamentId: SRC, name: "T2", startingRank: 2 },
    ]);
    world.seed("teamPairing", [{ id: "tp1", roundId: "ra1", homeTeamId: "tm1", awayTeamId: "tm2", matchNumber: 1 }]);
    world.seed("boardPairing", [{ id: "bp1", teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" }]);
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect((r.body as { code: string }).code).toBe("MOVE_OPEN_GAME");
    expect(r).toMatchSnapshot();
  });

  test("the same move again (FINDING-20): MOVE_ALREADY_IN_TARGET, nothing backed up", async () => {
    seedRound("ra1", SRC, 1, "COMPLETED");
    Object.assign(world.get("player", "p1")!, { active: false, userId: "person-1" });
    seedPlayer("q9", DST, { userId: "person-1", name: "Player p1" });
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect((r.body as { code: string }).code).toBe("MOVE_ALREADY_IN_TARGET");
    expectNoEffect(r.log);
    expect(r).toMatchSnapshot();
  });

  test("a FIDE-mode target and a missed round worth more than the requested bye: LATE_ENTRY_FIDE_BYE", async () => {
    Object.assign(world.get("tournament", DST)!, { fideMode: "ACTIVE", status: "IN_PROGRESS" });
    seedRound("rb1", DST, 1, "COMPLETED");
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"], missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(r.status).toBe(409);
    expect(r).toMatchSnapshot();
  });

  test("a missed round that is not completed in the target: 400 MISSED_ROUNDS_INVALID", async () => {
    seedRound("rb1", DST, 1, "PAIRED");
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"], missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(r.status).toBe(400);
    expect(r).toMatchSnapshot();
  });
});
