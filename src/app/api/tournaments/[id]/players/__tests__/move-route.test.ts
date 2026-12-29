/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Behavioral suite for POST /api/tournaments/[id]/players/move — the handler
 * had ZERO tests. Auth-guard scenarios live in mutation-auth.test.ts; this
 * suite stubs requireTournamentAccess (sibling style) and exercises the
 * route logic with the REAL @/lib/player-move helpers (assertMovable /
 * buildMovedPlayerData — unit-tested in src/lib/__tests__/player-move):
 *
 *   - every MoveBlockReason → documented status + apiError key
 *   - happy path: rank re-seeding after the destination max, A-scoped
 *     baggage cleanup, registration re-pointing, RR-host clearing, dual audit
 *   - Zod-invalid body → 400 { error, details }
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

const txPlayerUpdate = vi.fn();
const txTeamMemberDeleteMany = vi.fn();
const txForbiddenPairDeleteMany = vi.fn();
const txExcludedRoundDeleteMany = vi.fn();
const txCheckInDeleteMany = vi.fn();
const txStageSlotDeleteMany = vi.fn();
const txRegistrationUpdateMany = vi.fn();
const txTournamentUpdate = vi.fn();
const txPlayerAggregate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { count: vi.fn() },
    player: { findMany: vi.fn() },
    // Read once a tournament started: the move link, open games.
    tournamentAuditEvent: { findMany: vi.fn().mockResolvedValue([]) },
    pairing: { findMany: vi.fn().mockResolvedValue([]) },
    boardPairing: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockRoundCount = vi.mocked(db.round.count);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body: Record<string, unknown> };

const params = Promise.resolve({ id: "src-t" });

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

async function callMove(body: unknown): Promise<MockResponse> {
  const { POST } = await import("../move/route");
  return (await POST(jsonRequest(body), { params })) as unknown as MockResponse;
}

/** Default: both tournaments share event-1, neither started, players in source. */
function setupHappyWorld({
  sourceEventId = "event-1",
  destEventId = "event-1",
  sourceStarted = 0,
  destStarted = 0,
  sourcePlayers = [
    { id: "p2", startingRank: 2 },
    { id: "p1", startingRank: 1 },
  ],
  rrHostPlayerId = null as string | null,
} = {}) {
  mockTournamentFindUnique.mockImplementation((async (args: { where: { id: string } }) => {
    if (args.where.id === "src-t")
      return { id: "src-t", eventId: sourceEventId, rrHostPlayerId } as never;
    if (args.where.id === "dst-t") return { id: "dst-t", eventId: destEventId } as never;
    return null as never;
  }) as never);
  mockRoundCount.mockImplementation((async (args: { where: { tournamentId: string } }) => {
    return (args.where.tournamentId === "src-t" ? sourceStarted : destStarted) as never;
  }) as never);
  mockPlayerFindMany.mockResolvedValue(sourcePlayers as never);
  txPlayerAggregate.mockResolvedValue({ _max: { startingRank: 10 } } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  setupHappyWorld();
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // lockTournamentRounds(source) and the started re-check under it.
      // The source's player lock answers the players the pre-read found.
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join("?").includes('FROM "Player"')
          ? ((await mockPlayerFindMany.mock.results.at(-1)?.value) as { id: string }[]).map((p) => ({ id: p.id }))
          : [],
      round: { count: async () => 0 },
      // The provisional ranks the move wrote (settleStartingRanks, F-A1).
      player: {
        update: txPlayerUpdate,
        aggregate: txPlayerAggregate,
        findMany: async (args: { where: { id: { in: string[] } } }) => args.where.id.in.map((id) => ({ id, startingRank: 0 })),
      },
      teamMember: { deleteMany: txTeamMemberDeleteMany },
      forbiddenPair: { deleteMany: txForbiddenPairDeleteMany },
      excludedRound: { deleteMany: txExcludedRoundDeleteMany },
      checkIn: { deleteMany: txCheckInDeleteMany },
      stageSlot: { deleteMany: txStageSlotDeleteMany },
      registration: { updateMany: txRegistrationUpdateMany },
      // The target's status, read again under its Tournament row (FINDING-21).
      tournament: { update: txTournamentUpdate, findUnique: async () => ({ status: "IN_PROGRESS" }) },
    });
  });
});

const BODY = { destinationTournamentId: "dst-t", playerIds: ["p1", "p2"] };

describe("POST /players/move — block reasons map to documented status + key", () => {
  test("destination === source → 400 moveSameTournament", async () => {
    const res = await callMove({ destinationTournamentId: "src-t", playerIds: ["p1"] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "moveSameTournament" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("either tournament without an event → 409 moveNoEvent", async () => {
    setupHappyWorld({ sourceEventId: null as never });
    const res = await callMove(BODY);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "moveNoEvent" });
  });

  test("different events → 409 moveNotSameEvent", async () => {
    setupHappyWorld({ destEventId: "event-2" });
    const res = await callMove(BODY);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "moveNotSameEvent" });
  });

  // Phase 4: a started tournament is an acceptable explained block, not a
  // bare refusal (move-after-start.test.ts covers the accepted moves).
  test("source already started (non-PENDING round) → 409 MOVE_SOURCE_STARTED, acceptable", async () => {
    setupHappyWorld({ sourceStarted: 1 });
    const res = await callMove(BODY);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      // The block's reason, not the old "can no longer be moved" (FINDING-23).
      error: "reason.MOVE_SOURCE_STARTED",
      code: "MOVE_SOURCE_STARTED",
      block: { code: "MOVE_SOURCE_STARTED", overridable: true, ack: "MOVE_SOURCE_STARTED" },
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("destination already started → 409 MOVE_DEST_STARTED, acceptable", async () => {
    setupHappyWorld({ destStarted: 2 });
    const res = await callMove(BODY);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "reason.MOVE_DEST_STARTED",
      code: "MOVE_DEST_STARTED",
      block: { code: "MOVE_DEST_STARTED", overridable: true },
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("requested player not in the source tournament → 404 movePlayerNotInSource", async () => {
    setupHappyWorld({ sourcePlayers: [{ id: "p1", startingRank: 1 }] }); // p2 missing
    const res = await callMove(BODY);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "movePlayerNotInSource" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("destination tournament does not exist → 404 notFound", async () => {
    const res = await callMove({ destinationTournamentId: "ghost-t", playerIds: ["p1"] });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "notFound" });
  });

  test("Zod-invalid body (empty playerIds) → 400 { error, details }", async () => {
    const res = await callMove({ destinationTournamentId: "dst-t", playerIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(res.body.details).toBeDefined();
    expect(mockAuth).not.toHaveBeenCalled(); // fail-fast before the guards (documented)
  });
});

describe("POST /players/move — the group of a WAM target (F-A5)", () => {
  const wamWorld = (type: string) =>
    mockTournamentFindUnique.mockImplementation((async (args: { where: { id: string } }) =>
      args.where.id === "src-t"
        ? ({ id: "src-t", eventId: "event-1", rrHostPlayerId: null } as never)
        : ({ id: "dst-t", eventId: "event-1", type } as never)) as never);

  test("a WAM target: the re-pointed rows join the chosen group", async () => {
    wamWorld("WAM");
    const res = await callMove({ ...BODY, group: " B " });
    expect(res.status).toBe(200);
    expect(txPlayerUpdate.mock.calls[0]![0]).toMatchObject({ where: { id: "p1" }, data: { tournamentId: "dst-t", group: "B" } });
    expect(txPlayerUpdate.mock.calls[1]![0]).toMatchObject({ where: { id: "p2" }, data: { group: "B" } });
  });

  test("no group given: none, as before (round 1 answers GROUPS_INCOMPLETE)", async () => {
    wamWorld("WAM");
    await callMove(BODY);
    expect(txPlayerUpdate.mock.calls[0]![0]).toMatchObject({ data: { group: null } });
  });

  test.each(["SWISS", "ROUND_ROBIN", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "a group for a %s target → 400 validationFailed, nothing written",
    async (type) => {
      wamWorld(type);
      const res = await callMove({ ...BODY, group: "B" });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("validationFailed");
      expect(mockTransaction).not.toHaveBeenCalled();
    },
  );

  test("an empty group → 400 validationFailed", async () => {
    wamWorld("WAM");
    expect((await callMove({ ...BODY, group: "  " })).status).toBe(400);
  });
});

describe("POST /players/move — happy path", () => {
  test("re-parents players in source-rank order with fresh ranks after the destination max", async () => {
    const res = await callMove(BODY);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ count: 2, phase: "before-start" });

    // sourcePlayers are returned unordered (p2 first); the route must order
    // by current startingRank ascending: p1 (rank 1) → 11, p2 (rank 2) → 12.
    // Re-pointed with a provisional rank, settled under the destination's
    // Tournament row (F-A1): the maximum of the OTHER rows + 1, + 2.
    expect(txPlayerUpdate).toHaveBeenCalledTimes(4);
    expect(txPlayerAggregate).toHaveBeenCalledWith({
      where: { tournamentId: "dst-t", id: { notIn: ["p1", "p2"] } },
      _max: { startingRank: true },
    });
    expect(txPlayerUpdate.mock.calls[2]![0]).toEqual({ where: { id: "p1" }, data: { startingRank: 11 } });
    expect(txPlayerUpdate.mock.calls[3]![0]).toEqual({ where: { id: "p2" }, data: { startingRank: 12 } });
    expect(txPlayerUpdate.mock.calls[0]![0]).toEqual({
      where: { id: "p1" },
      data: {
        tournamentId: "dst-t",
        startingRank: 0,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
        boardNumberPair: null,
        koBracket: null,
        rankCorrection: null,
        group: null,
        subgroupId: null,
      },
    });
    expect(txPlayerUpdate.mock.calls[1]![0]).toMatchObject({
      where: { id: "p2" },
      data: { tournamentId: "dst-t", startingRank: 0 },
    });
  });

  test("clears A-scoped baggage and re-points registrations for exactly the moved ids", async () => {
    await callMove(BODY);
    const movedIds = ["p1", "p2"];
    expect(txTeamMemberDeleteMany).toHaveBeenCalledWith({
      where: { playerId: { in: movedIds } },
    });
    expect(txForbiddenPairDeleteMany).toHaveBeenCalledWith({
      where: {
        tournamentId: "src-t",
        OR: [{ player1Id: { in: movedIds } }, { player2Id: { in: movedIds } }],
      },
    });
    expect(txExcludedRoundDeleteMany).toHaveBeenCalledWith({
      where: { playerId: { in: movedIds } },
    });
    expect(txCheckInDeleteMany).toHaveBeenCalledWith({
      where: { playerId: { in: movedIds } },
    });
    // The source's stage roster (StageSlot) must not keep the moved players:
    // a stage keyed off its slots would otherwise still seed them in A.
    expect(txStageSlotDeleteMany).toHaveBeenCalledWith({
      where: { playerId: { in: movedIds } },
    });
    expect(txRegistrationUpdateMany).toHaveBeenCalledWith({
      where: { playerId: { in: movedIds } },
      data: { tournamentId: "dst-t" },
    });
  });

  test("clears the RR host reference when the host player is moved out", async () => {
    setupHappyWorld({ rrHostPlayerId: "p1" });
    await callMove(BODY);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "src-t" },
      data: { rrHostPlayerId: null },
    });
  });

  test("leaves the RR host reference alone when the host is NOT moved", async () => {
    setupHappyWorld({ rrHostPlayerId: "p-stays" });
    await callMove(BODY);
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("writes a PLAYER_MOVED audit row on BOTH tournaments with the same meta", async () => {
    await callMove(BODY);
    const auditCalls = vi.mocked(logAudit).mock.calls.map((c) => c[0] as unknown as Record<string, unknown>);
    expect(auditCalls).toHaveLength(2);
    expect(auditCalls[0]).toMatchObject({ tournamentId: "src-t", type: "PLAYER_MOVED" });
    expect(auditCalls[1]).toMatchObject({ tournamentId: "dst-t", type: "PLAYER_MOVED" });
    const expectedMeta = {
      fromTournamentId: "src-t",
      toTournamentId: "dst-t",
      playerIds: ["p1", "p2"],
      count: 2,
    };
    expect(auditCalls[0]!.meta).toMatchObject(expectedMeta);
    expect(auditCalls[1]!.meta).toEqual(auditCalls[0]!.meta);
  });

  test("empty destination (no players yet) seeds ranks from 1", async () => {
    txPlayerAggregate.mockResolvedValue({ _max: { startingRank: null } } as never);
    await callMove(BODY);
    expect(txPlayerUpdate.mock.calls[2]![0]).toMatchObject({
      data: { startingRank: 1 },
    });
    expect(txPlayerUpdate.mock.calls[3]![0]).toMatchObject({
      data: { startingRank: 2 },
    });
  });
});
