/**
 * Characterization of POST /api/tournaments/[id]/players/move — the three
 * plans (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0):
 *
 * - re-point (neither side started, or only the target): the row changes
 *   tournament, `clearSourceBaggage` deletes what belongs to the source,
 *   registrations follow, a late entrant into a started target gets its
 *   snapshot and bye rows; moving back reactivates the target's withdrawn row
 *   and deletes the source row;
 * - withdraw-and-copy (the source started): the source row is withdrawn
 *   (roster place kept with board games), a copy enters the target, or the
 *   target's withdrawn row is reactivated (moving back);
 * - both sides: backups after a start, the provisional rank settled under the
 *   Tournament rows, the RR host cleared, PLAYER_MOVED on both tournaments,
 *   BLOCK_OVERRIDDEN per accepted block, the late-entry notice.
 *
 * Type variants (the route reads the type only through the late-entry context,
 * the WAM group, the completed-target workaround and the source's RR host):
 * SWISS (bye rows), ROUND_ROBIN (not-paired notice; RR host), WAM (group),
 * SWISS_TEAM (roster places, board games, the "roster" late entry). RR_TEAM
 * and KNOCKOUT_TEAM take the SWISS_TEAM path (every team system is "roster"
 * for a player); KNOCKOUT takes the ROUND_ROBIN path ("not-paired"); its
 * completed-target workaround is in player-move-refusals.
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

import { characterize, linesOf, resetWorld, world } from "./harness";
import {
  auditsOf,
  DST,
  SRC,
  resetRanks,
  seedGame,
  seedMoveAudit,
  seedOwner,
  seedPlayer,
  seedRound,
  seedTeam,
  seedTournament,
} from "./player-fixtures";
import { POST } from "../../players/move/route";

function move(body: Record<string, unknown> = {}, query = "") {
  return characterize(POST, {
    method: "POST",
    url: `/api/tournaments/${SRC}/players/move${query}`,
    body: { destinationTournamentId: DST, playerIds: ["p2", "p1"], ...body },
    params: { id: SRC },
  });
}

const index = (log: string[], prefix: string) => log.findIndex((l) => l.startsWith(prefix));

beforeEach(() => {
  resetWorld();
  resetRanks();
  seedOwner();
  seedTournament(SRC);
  seedTournament(DST);
  seedPlayer("p1", SRC, { userId: "person-1" });
  seedPlayer("p2", SRC);
  seedPlayer("p3", SRC);
  seedPlayer("q1", DST);
  seedPlayer("q2", DST);
});

describe("re-point — neither side started", () => {
  test("the rows change tournament; the source's baggage goes, the registration follows; ranks settled after the q rows", async () => {
    seedRound("ra0", SRC, 1, "PENDING");
    world.seed("forbiddenPair", [{ id: "fp1", tournamentId: SRC, player1Id: "p1", player2Id: "p3" }]);
    world.seed("excludedRound", [{ id: "ex1", playerId: "p1", roundId: "ra0", status: "REQUESTED", requestedBy: "PLAYER" }]);
    world.seed("checkIn", [{ id: "ci1", playerId: "p2", tournamentId: SRC, method: "QR" }]);
    world.seed("stage", [{ id: "sa", tournamentId: SRC, index: 0, name: "S", pairingSystem: "SWISS", status: "PENDING", rounds: 5, config: {} }]);
    world.seed("stageSlot", [{ id: "sl1", stageId: "sa", seed: 1, playerId: "p1" }]);
    world.seed("registration", [{ id: "reg1", tournamentId: SRC, playerId: "p1", email: "p1@example.org", status: "APPROVED", playerData: {} }]);

    const r = await move();
    expect(r.status).toBe(200);
    expect(r).toMatchSnapshot();
    // The world after the move: both rows in the target, ranked after q1, q2 in source order.
    expect(world.rows("player").filter((p) => p.tournamentId === DST).map((p) => [p.id, p.startingRank])).toEqual([
      ["p1", 3],
      ["p2", 4],
      ["q1", 1],
      ["q2", 2],
    ]);
    expect(world.rows("forbiddenPair")).toEqual([]);
    expect(world.rows("excludedRound")).toEqual([]);
    expect(world.rows("checkIn")).toEqual([]);
    expect(world.rows("stageSlot")).toEqual([]);
    expect(world.get("registration", "reg1")!.tournamentId).toBe(DST);
    // No backup before a start.
    expect(linesOf(r.log, "createAutoBackup")).toEqual([]);
  });

  test("starting-rank-sites: the final ranks are settled after the move holds both Tournament rows", async () => {
    const r = await move();
    const lockRows = index(r.log, 'tx.$queryRaw SELECT "id" FROM "Tournament" WHERE "id" = ANY');
    const settle = r.log.findIndex((l) => l.startsWith("tx.player.aggregate") && l.includes('"notIn"'));
    expect(lockRows).toBeGreaterThan(-1);
    expect(settle).toBeGreaterThan(lockRows);
    // The provisional rank (0) is written before; the settled one after the lock.
    const provisional = r.log.findIndex((l) => l.startsWith("tx.player.update") && l.includes('"startingRank":0'));
    expect(provisional).toBeGreaterThan(-1);
    expect(provisional).toBeLessThan(lockRows);
    expect(r.log.findIndex((l) => l.startsWith("tx.player.update") && l.includes('"startingRank":3'))).toBeGreaterThan(settle);
  });

  test("the RR host is moved out: the source's rrHostPlayerId cleared after the Tournament rows", async () => {
    Object.assign(world.get("tournament", SRC)!, { type: "ROUND_ROBIN", rrHostPlayerId: "p1" });
    const r = await move();
    expect(world.get("tournament", SRC)!.rrHostPlayerId).toBeNull();
    expect(index(r.log, "tx.tournament.update")).toBeGreaterThan(index(r.log, 'tx.$queryRaw SELECT "id" FROM "Tournament"'));
    expect(r).toMatchSnapshot();
  });

  test("an RR host who stays: not touched", async () => {
    Object.assign(world.get("tournament", SRC)!, { type: "ROUND_ROBIN", rrHostPlayerId: "p3" });
    const r = await move();
    expect(linesOf(r.log, "tx.tournament.update")).toEqual([]);
    expect(world.get("tournament", SRC)!.rrHostPlayerId).toBe("p3");
  });

  test("into a WAM with a group: the rows join it", async () => {
    world.get("tournament", DST)!.type = "WAM";
    const r = await move({ group: "B" });
    expect(world.get("player", "p1")!.group).toBe("B");
    expect(r).toMatchSnapshot();
  });

  test("out of a team tournament: the roster places go with the baggage", async () => {
    world.get("tournament", SRC)!.type = "SWISS_TEAM";
    world.get("tournament", DST)!.type = "SWISS_TEAM";
    seedTeam("tm1", SRC, ["p1", "p2", "p3"]);
    const r = await move();
    expect(world.rows("teamMember").map((m) => m.playerId)).toEqual(["p3"]);
    expect(r).toMatchSnapshot();
  });
});

describe("re-point — only the target started (a late entrant)", () => {
  beforeEach(() => {
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    seedRound("rb2", DST, 2, "PAIRED");
    seedGame("gb1", "rb1", 1, "q1", "q2", "WHITE_WIN");
  });

  test("Swiss target, accepted with missed rounds: both backed up, snapshot, bye rows, open-round notice", async () => {
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"], missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(r.status).toBe(200);
    expect(linesOf(r.log, "createAutoBackup")).toEqual([
      'createAutoBackup ["ta","PLAYER_MOVE"]',
      'createAutoBackup ["tb","PLAYER_MOVE"]',
    ]);
    expect(world.get("player", "p1")!.ratingNationalAtStart).toBe(world.get("player", "p1")!.ratingNational);
    expect(world.rows("pairing").filter((g) => g.roundId === "rb1" && g.blackPlayerId === null).map((g) => [g.whitePlayerId, g.boardNumber, g.result])).toEqual([
      ["p1", 2, "ZERO_POINT_BYE"],
      ["p2", 3, "ZERO_POINT_BYE"],
    ]);
    expect(r).toMatchSnapshot();
  });

  test("acknowledged through ?ack= in the query", async () => {
    const r = await move({}, "?ack=MOVE_DEST_STARTED");
    expect(r.status).toBe(200);
    expect(r.log.some((l) => l.includes('"BLOCK_OVERRIDDEN"') && l.includes('"MOVE_DEST_STARTED"'))).toBe(true);
  });

  test("round-robin target: moved, the not-paired notice", async () => {
    world.get("tournament", DST)!.type = "ROUND_ROBIN";
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(r).toMatchSnapshot();
  });

  test("team target: a roster late entry (no byes)", async () => {
    world.get("tournament", SRC)!.type = "SWISS_TEAM";
    world.get("tournament", DST)!.type = "SWISS_TEAM";
    const r = await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(r).toMatchSnapshot();
  });

  test("moving back: the target's withdrawn row is reactivated, the source row deleted, its registration follows", async () => {
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, withdrawnAt: new Date(0), withdrawnReason: "moved" });
    world.seed("registration", [{ id: "reg1", tournamentId: SRC, playerId: "p1", email: "p1@example.org", status: "APPROVED", playerData: {} }]);
    const r = await move({ playerIds: ["p1"], acknowledge: ["MOVE_DEST_STARTED"], missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(r.status).toBe(200);
    expect(world.get("player", "p1")).toBeUndefined();
    expect(world.get("player", "q-old")).toMatchObject({ active: true, withdrawnAt: null, withdrawnReason: null });
    expect(world.get("registration", "reg1")).toMatchObject({ tournamentId: DST, playerId: "q-old" });
    expect(r).toMatchSnapshot();
  });

  test("moving back when the target row is registered already: the source registration is deleted", async () => {
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false });
    world.seed("registration", [
      { id: "reg1", tournamentId: SRC, playerId: "p1", email: "p1@example.org", status: "APPROVED", playerData: {} },
      { id: "reg0", tournamentId: DST, playerId: "q-old", email: "p1@example.org", status: "APPROVED", playerData: {} },
    ]);
    const r = await move({ playerIds: ["p1"], acknowledge: ["MOVE_DEST_STARTED"] });
    expect(world.get("registration", "reg1")).toBeUndefined();
    expect(world.get("registration", "reg0")).toMatchObject({ playerId: "q-old" });
    expect(r).toMatchSnapshot();
  });

  test("decision 2026-12-13: moving back into a WAM with a group: the reactivated row joins it", async () => {
    world.get("tournament", DST)!.type = "WAM";
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, withdrawnAt: new Date(0), withdrawnReason: "moved", group: "A" });
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ active: true, group: "B" });
  });

  test("moving back into a WAM with a group, the row paired by its schedule: it keeps its group (WAM_GROUP_SCHEDULE_BOUND)", async () => {
    world.get("tournament", DST)!.type = "WAM";
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, group: "A" });
    seedGame("gb2", "rb2", 2, "q-old", "q1");
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ active: true, group: "A" });
    // Review F8: said, not silent — in the answer's move and in the audit.
    const kept = { name: "Player p1", group: "A", requested: "B", reason: "WAM_GROUP_SCHEDULE_BOUND", rounds: "2", byesOnly: false };
    expect((r.body as { moves: unknown[] }).moves).toEqual([expect.objectContaining({ mode: "reactivated", groupKept: kept })]);
    const audit = auditsOf(r.log).find((a) => a.type === "PLAYER_MOVED")!;
    expect((audit.args.meta as { moves: unknown[] }).moves).toEqual([expect.objectContaining({ groupKept: kept })]);
  });

  test("review F8: a row whose only pairing rows are late-entry byes keeps its group too (conservative), the answer names the byes", async () => {
    world.get("tournament", DST)!.type = "WAM";
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, group: "A" });
    seedGame("gbye", "rb1", 3, "q-old", null, "ZERO_POINT_BYE");
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ group: "A" });
    expect((r.body as { moves: unknown[] }).moves).toEqual([
      expect.objectContaining({ groupKept: expect.objectContaining({ group: "A", requested: "B", rounds: "1", byesOnly: true }) }),
    ]);
  });

  test("review F8: a group applied leaves no groupKept in the answer", async () => {
    world.get("tournament", DST)!.type = "WAM";
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, group: "A" });
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_DEST_STARTED"] });
    expect((r.body as { moves: Record<string, unknown>[] }).moves[0]).not.toHaveProperty("groupKept");
  });

  test("moving back into a WAM without a group: the reactivated row keeps its own", async () => {
    world.get("tournament", DST)!.type = "WAM";
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false, group: "A" });
    const r = await move({ playerIds: ["p1"], acknowledge: ["MOVE_DEST_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ active: true, group: "A" });
  });

  test("moving back, not yet accepted: the block names who returns", async () => {
    seedPlayer("q-old", DST, { name: "Player p1", userId: "person-1", active: false });
    const r = await move({ playerIds: ["p1"] });
    expect(r.status).toBe(409);
    expect(r).toMatchSnapshot();
  });
});

describe("withdraw-and-copy — the source started", () => {
  beforeEach(() => {
    world.get("tournament", SRC)!.status = "IN_PROGRESS";
    seedRound("ra1", SRC, 1, "COMPLETED");
    seedGame("ga1", "ra1", 1, "p1", "p2", "DRAW");
  });

  test("accepted: both backed up, the source rows withdrawn, copies in the target, audits on both sides", async () => {
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "p1")).toMatchObject({ tournamentId: SRC, active: false });
    expect(world.rows("player").filter((p) => p.tournamentId === DST).map((p) => [p.name, p.startingRank, p.active])).toEqual([
      ["Player q1", 1, true],
      ["Player q2", 2, true],
      ["Player p1", 3, true],
      ["Player p2", 4, true],
    ]);
    expect(auditsOf(r.log).map((a) => [a.type, a.args.tournamentId, a.tx])).toEqual([
      ["PLAYER_MOVED", SRC, true],
      ["PLAYER_MOVED", DST, true],
      ["BLOCK_OVERRIDDEN", SRC, true],
    ]);
    expect(r).toMatchSnapshot();
  });

  test("team source: a member with board games keeps the roster place, one without loses it", async () => {
    world.get("tournament", SRC)!.type = "SWISS_TEAM";
    world.get("tournament", DST)!.type = "SWISS_TEAM";
    world.rows("pairing").length = 0;
    seedTeam("tm1", SRC, ["p1", "p2"]);
    seedTeam("tm2", SRC, ["p3"]);
    world.seed("teamPairing", [{ id: "tp1", roundId: "ra1", homeTeamId: "tm1", awayTeamId: "tm2", matchNumber: 1 }]);
    world.seed("boardPairing", [{ id: "bp1", teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" }]);
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.rows("teamMember").map((m) => m.playerId).sort()).toEqual(["p1", "p3"]);
    expect(r).toMatchSnapshot();
  });

  test("both started: one acceptance, copies with the missed rounds as byes", async () => {
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    const r = await move({ acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    expect(r.status).toBe(200);
    expect(r).toMatchSnapshot();
  });

  test("moving back by the recorded move link: the target's withdrawn row reactivated, byes only where it has nothing", async () => {
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    seedRound("rb2", DST, 2, "COMPLETED");
    seedPlayer("q-old", DST, { active: false, userId: "someone-else" });
    seedPlayer("q-twin", DST, { active: false, userId: "person-1" });
    seedGame("gb1", "rb1", 1, "q-old", "q1", "BLACK_WIN");
    seedMoveAudit("au1", SRC, {
      fromTournamentId: DST,
      toTournamentId: SRC,
      moves: [{ sourcePlayerId: "q-old", targetPlayerId: "p1", mode: "copied" }],
    });
    const r = await move({
      playerIds: ["p1"],
      acknowledge: ["MOVE_SOURCE_STARTED"],
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")!.active).toBe(true);
    expect(world.get("player", "q-twin")!.active).toBe(false);
    expect(world.rows("pairing").filter((g) => g.whitePlayerId === "q-old" && g.blackPlayerId === null).map((g) => g.roundId)).toEqual(["rb2"]);
    expect(r).toMatchSnapshot();
  });

  test("decision 2026-12-13: moving back into a WAM with a group (withdraw-and-copy): the reactivated row joins it", async () => {
    world.get("tournament", DST)!.type = "WAM";
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    seedPlayer("q-old", DST, { name: "Player p1", active: false, userId: "person-1", group: "A" });
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ active: true, group: "B" });
  });

  test("review F8: moving back into a WAM (withdraw-and-copy), the row paired there: kept group in the answer and the audit", async () => {
    world.get("tournament", DST)!.type = "WAM";
    world.get("tournament", DST)!.status = "IN_PROGRESS";
    seedRound("rb1", DST, 1, "COMPLETED");
    seedPlayer("q-old", DST, { name: "Player p1", active: false, userId: "person-1", group: "A" });
    seedGame("gb1", "rb1", 1, "q-old", "q1", "DRAW");
    const r = await move({ playerIds: ["p1"], group: "B", acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(r.status).toBe(200);
    expect(world.get("player", "q-old")).toMatchObject({ active: true, group: "A" });
    const kept = { name: "Player p1", group: "A", requested: "B", reason: "WAM_GROUP_SCHEDULE_BOUND", rounds: "1", byesOnly: false };
    expect((r.body as { moves: unknown[] }).moves).toEqual([expect.objectContaining({ groupKept: kept })]);
    const audit = auditsOf(r.log).find((a) => a.type === "PLAYER_MOVED")!;
    expect((audit.args.meta as { moves: unknown[] }).moves).toEqual([expect.objectContaining({ groupKept: kept })]);
  });
});
