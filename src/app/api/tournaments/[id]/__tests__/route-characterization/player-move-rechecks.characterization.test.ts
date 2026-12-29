/**
 * Characterization of POST /api/tournaments/[id]/players/move — the
 * re-checks under its locks (docs/plans/entropy-refactoring-round-2.md,
 * Issue 3, step 0). A concurrent commit is stood in for by a world hook that
 * changes the tables when the move takes a lock (`world.onSql`); each case
 * pins the refusal, the statements up to the rollback and that nothing stays
 * written.
 *
 * - under the round locks: the phase decided again (a round paired meanwhile);
 * - under the player locks: a moved player gone (404), the same move
 *   committed meanwhile (MOVE_ALREADY_IN_TARGET);
 * - under the Tournament rows: the phase again, an open game of a mover, the
 *   target completed;
 * - the late-entry writer: a missed round no longer completed (409
 *   MISSED_ROUNDS_CONFLICT).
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

import { characterize, resetWorld, world, type Row } from "./harness";
import { DST, SRC, resetRanks, seedGame, seedOwner, seedPlayer, seedRound, seedTournament } from "./player-fixtures";
import { POST } from "../../players/move/route";

function move(body: Record<string, unknown> = {}) {
  return characterize(POST, {
    method: "POST",
    url: `/api/tournaments/${SRC}/players/move`,
    body: { destinationTournamentId: DST, playerIds: ["p1"], ...body },
    params: { id: SRC },
  });
}

const ROUND_LOCK = /^SELECT "id" FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE$/;
const PLAYER_LOCK = /^SELECT "id" FROM "Player" WHERE "tournamentId" = \? FOR NO KEY UPDATE$/;
const TOURNAMENT_ROWS_LOCK = /^SELECT "id" FROM "Tournament" WHERE "id" = ANY/;

/** Run `change` once, when the first statement matching `pattern` runs. */
function onceAt(pattern: RegExp, change: () => void) {
  let done = false;
  world.onSql(pattern, () => {
    if (!done) {
      done = true;
      change();
    }
    return undefined;
  });
}

let before: Row[];

function expectRolledBack(log: string[]) {
  expect(log.at(-1)).toBe("db.$transaction:rollback");
  expect(log.some((l) => l.startsWith("logAudit"))).toBe(false);
  // The world was restored at the rollback (the hook's change with it).
  expect(world.rows("player").map((p) => [p.id, p.tournamentId, p.active, p.startingRank])).toEqual(
    before.map((p) => [p.id, p.tournamentId, p.active, p.startingRank]),
  );
}

beforeEach(() => {
  resetWorld();
  resetRanks();
  seedOwner();
  seedTournament(SRC);
  seedTournament(DST);
  seedPlayer("p1", SRC, { userId: "person-1" });
  seedPlayer("p2", SRC);
  seedPlayer("q1", DST);
  before = world.rows("player").map((p) => ({ ...p }));
});

describe("players/move POST — re-checks under the locks", () => {
  test("the source started while the move waited for the round locks: asks for that acceptance, rolled back", async () => {
    onceAt(ROUND_LOCK, () => seedRound("ra1", SRC, 1, "PAIRED"));
    const r = await move();
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MOVE_SOURCE_STARTED");
    expect(r.log.filter((l) => l.startsWith("createAutoBackup"))).toEqual([]);
    expect(r.log.at(-1)).toBe("db.$transaction:rollback");
    expect(r).toMatchSnapshot();
  });

  test("a moved player deleted before the player lock: the pre-check's 404, rolled back", async () => {
    onceAt(PLAYER_LOCK, () => world.rows("player").splice(world.rows("player").indexOf(world.get("player", "p1")!), 1));
    const r = await move();
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: "apiError.movePlayerNotInSource" });
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the same move committed meanwhile (FINDING-20): MOVE_ALREADY_IN_TARGET under the lock, rolled back", async () => {
    seedRound("ra1", SRC, 1, "COMPLETED");
    before = world.rows("player").map((p) => ({ ...p }));
    onceAt(PLAYER_LOCK, () => {
      world.get("player", "p1")!.active = false;
      seedPlayer("p1-copy", DST, { userId: "person-1", name: "Player p1" });
    });
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MOVE_ALREADY_IN_TARGET");
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("a round of the source paired while the re-point waited for the Tournament rows: refused after the writes, rolled back", async () => {
    onceAt(TOURNAMENT_ROWS_LOCK, () => seedRound("ra1", SRC, 1, "PAIRED"));
    const r = await move();
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MOVE_SOURCE_STARTED");
    // The re-point had written before the re-check.
    expect(r.log.some((l) => l.startsWith("tx.player.update"))).toBe(true);
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the target started while the move waited for the Tournament rows: MOVE_DEST_STARTED, rolled back", async () => {
    onceAt(TOURNAMENT_ROWS_LOCK, () => seedRound("rb1", DST, 1, "PAIRED"));
    const r = await move();
    expect((r.body as { code: string }).code).toBe("MOVE_DEST_STARTED");
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("a game of the mover paired in the source meanwhile (withdraw-and-copy): MOVE_OPEN_GAME, rolled back", async () => {
    seedRound("ra1", SRC, 1, "COMPLETED");
    before = world.rows("player").map((p) => ({ ...p }));
    onceAt(TOURNAMENT_ROWS_LOCK, () => {
      seedRound("ra2", SRC, 2, "PAIRED");
      seedGame("g2", "ra2", 1, "p2", "p1");
    });
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect((r.body as { code: string }).code).toBe("MOVE_OPEN_GAME");
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("the target finished while the move waited (FINDING-21): MOVE_DEST_COMPLETED, rolled back", async () => {
    onceAt(TOURNAMENT_ROWS_LOCK, () => {
      world.get("tournament", DST)!.status = "COMPLETED";
    });
    const r = await move();
    expect((r.body as { code: string }).code).toBe("MOVE_DEST_COMPLETED");
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });

  test("a missed round reopened while the move waited for it: 409 MISSED_ROUNDS_CONFLICT, rolled back", async () => {
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    onceAt(/^SELECT "id" FROM "Round" WHERE "id" = ANY/, () => {
      world.get("round", "rb1")!.status = "IN_PROGRESS";
    });
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"], missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("MISSED_ROUNDS_CONFLICT");
    expectRolledBack(r.log);
    expect(r).toMatchSnapshot();
  });
});
