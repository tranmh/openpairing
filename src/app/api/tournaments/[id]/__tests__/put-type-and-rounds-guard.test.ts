/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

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
  requireConfigPermission: vi.fn().mockResolvedValue(null),
  requireOwnerPermission: vi.fn().mockResolvedValue(null),
  assertEventAttachable: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    round: {
      count: vi.fn(),
      findFirst: vi.fn(),
      // Lowering `rounds`: the PENDING rounds above the new count (none here).
      findMany: vi.fn(async () => []),
      // readSettingsRoundFacts: the count and latest round number of the
      // rounds that count, answered from the count / findFirst mocks.
      async aggregate(this: { count: () => Promise<number>; findFirst?: () => Promise<{ roundNumber: number } | null> }) {
        const count = (await this.count()) ?? 0;
        const latest = this.findFirst ? await this.findFirst() : null;
        return { _count: { _all: count }, _max: { roundNumber: latest?.roundNumber ?? (count > 0 ? count : null) } };
      },
    },
    player: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/audit/fields/tournament", () => ({
  AUDIT_TOURNAMENT_FIELDS: { id: true, name: true, type: true, rounds: true },
}));

vi.mock("@/lib/pairing/converter", () => ({
  getPlayerRating: vi.fn(() => 0),
}));

vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: vi.fn((v: Record<string, unknown>) => v),
  toTournamentUpdateData: vi.fn((v: Record<string, unknown>) => v),
}));

const mockSyncTournamentStatus = vi.fn();
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: (...a: unknown[]) => mockSyncTournamentStatus(...a),
}));

const mockFireTournamentCompleted = vi.fn();
vi.mock("@/lib/tournament-completed-hooks", () => ({
  fireTournamentCompleted: (...a: unknown[]) => mockFireTournamentCompleted(...a),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockRoundCount = vi.mocked(db.round.count);
const mockRoundFindFirst = vi.mocked(db.round.findFirst);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

const params = Promise.resolve({ id: "t1" });

const baseSwissBody = {
  name: "Swiss Tournament",
  type: "SWISS" as const,
  timeControlType: "STANDARD" as const,
  rounds: 5,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

/** The tournament row the settings transaction reads before its update. */
let txBefore: Record<string, unknown> = {};
/** Stage rows the settings transaction sees (one implicit stage by default). */
let txStages: Array<Record<string, unknown>> = [];
const mockTxStageUpdate = vi.fn();
let lastTx: unknown = null;

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockRoundCount.mockResolvedValue(0 as never);
  mockRoundFindFirst.mockResolvedValue(null as never);
  txBefore = { id: "t1", type: "SWISS", rounds: 5, status: "COMPLETED" };
  txStages = [
    { id: "stage-0", index: 0, pairingSystem: "SWISS", rounds: 5, isPlayoff: false, status: "ACTIVE" },
  ];
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    lastTx = {
      tournamentFollowUp: { findMany: async () => [] },
      // The settings transaction re-counts the rounds (same answer as before it).
      round: db.round,
      // Lowering `rounds` locks every round first (none here).
      $queryRaw: vi.fn(async () => []),
      tournament: { findUniqueOrThrow: async () => ({ id: "t1" }),
        findUnique: vi.fn(async () => txBefore),
        update: mockTournamentUpdate,
      },
      stage: {
        findMany: vi.fn(async () => txStages),
        update: mockTxStageUpdate,
      },
    };
    return (cb as (tx: unknown) => unknown)(lastTx);
  });
  // The update echoes the written columns, like Prisma's select would.
  mockTournamentUpdate.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({
    id: "t1",
    status: "COMPLETED",
    ...data,
  })) as never);
  mockSyncTournamentStatus.mockResolvedValue("IN_PROGRESS");
});

describe("PUT /api/tournaments/[id] — changing `rounds` keeps the stage and the status in step", () => {
  const existing = {
    id: "t1",
    type: "SWISS",
    rounds: 5,
    koGamesPerMatch: null,
    koBracketFormat: null,
    koSeedingMethod: null,
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
  };

  async function callPut(body: unknown) {
    const { PUT } = await import("../route");
    return PUT(makeRequest(body), { params }) as unknown as Promise<{
      body: Record<string, unknown>;
      status: number;
    }>;
  }

  test("raising rounds after auto-completion: the single stage follows and the status is re-derived", async () => {
    // 5 of 5 rounds played → auto-COMPLETED. The arbiter raises to 7: the
    // implicit stage's planned rounds must follow (stage-aware readers bound
    // on it), and the tournament must leave COMPLETED or generation refuses.
    mockTournamentFindUnique.mockResolvedValue(existing as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);

    const res = await callPut({ ...baseSwissBody, rounds: 7 });

    expect(res.status).toBe(200);
    expect(mockTxStageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { rounds: 7 },
    });
    expect(mockSyncTournamentStatus).toHaveBeenCalledWith("t1", lastTx, { scheduleChanged: true });
    expect(res.body.status).toBe("IN_PROGRESS");
  });

  test("a multi-stage pipeline keeps its stages' own round counts (status is still re-derived)", async () => {
    mockTournamentFindUnique.mockResolvedValue(existing as never);
    txStages = [
      { id: "s0", index: 0, pairingSystem: "SWISS", rounds: 5, isPlayoff: false, status: "COMPLETED" },
      { id: "s1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0, isPlayoff: false, status: "ACTIVE" },
    ];

    const res = await callPut({ ...baseSwissBody, rounds: 7 });

    expect(res.status).toBe(200);
    expect(mockTxStageUpdate).not.toHaveBeenCalled();
    expect(mockSyncTournamentStatus).toHaveBeenCalledWith("t1", lastTx, { scheduleChanged: true });
  });

  // docs/plans/player-journey-bundle.md, D2: a tournament completed by the
  // settings PUT (rounds lowered to the played count) syncs its badges —
  // after the transaction, never inside it.
  test("lowering rounds to the played count completes the tournament and fires the completion hook after the commit", async () => {
    mockTournamentFindUnique.mockResolvedValue({ ...existing, rounds: 7 } as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);
    txBefore = { id: "t1", type: "SWISS", rounds: 7, status: "IN_PROGRESS" };
    let committed = false;
    mockTransaction.mockImplementationOnce(async (cb: unknown) => {
      lastTx = {
        round: db.round,
        // Lowering `rounds` locks every round first (none here).
        $queryRaw: vi.fn(async () => []),
        tournamentFollowUp: { findMany: async () => [] },
        tournament: { findUniqueOrThrow: async () => txBefore, findUnique: vi.fn(async () => txBefore), update: mockTournamentUpdate },
        stage: { findMany: vi.fn(async () => txStages), update: mockTxStageUpdate },
      };
      const out = await (cb as (tx: unknown) => unknown)(lastTx);
      expect(mockFireTournamentCompleted).not.toHaveBeenCalled();
      committed = true;
      return out;
    });
    mockSyncTournamentStatus.mockResolvedValue("COMPLETED");

    const res = await callPut({ ...baseSwissBody, rounds: 5 });

    expect(res.status).toBe(200);
    expect(committed).toBe(true);
    expect(mockFireTournamentCompleted).toHaveBeenCalledWith("t1");
  });

  test("a status that stays COMPLETED (or leaves it) fires nothing", async () => {
    mockTournamentFindUnique.mockResolvedValue(existing as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);
    await callPut({ ...baseSwissBody, rounds: 7 }); // COMPLETED → IN_PROGRESS
    mockSyncTournamentStatus.mockResolvedValue("COMPLETED");
    await callPut({ ...baseSwissBody, rounds: 6 }); // COMPLETED → COMPLETED
    expect(mockFireTournamentCompleted).not.toHaveBeenCalled();
  });

  test("an unchanged round count writes no stage and leaves the status alone", async () => {
    // A manually set COMPLETED (setStatus) must survive an unrelated edit.
    mockTournamentFindUnique.mockResolvedValue(existing as never);

    const res = await callPut({ ...baseSwissBody, rounds: 5 });

    expect(res.status).toBe(200);
    expect(mockTxStageUpdate).not.toHaveBeenCalled();
    expect(mockSyncTournamentStatus).not.toHaveBeenCalled();
    expect(res.body.status).toBe("COMPLETED");
  });
});

describe("PUT /api/tournaments/[id] — plain settings PUT cannot change type or shrink rounds mid-tournament", () => {
  async function callPut(body: unknown) {
    const { PUT } = await import("../route");
    return PUT(makeRequest(body), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  test("rejects a type change (SWISS -> KNOCKOUT) via plain PUT when rounds have been played", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 5,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);

    const res = await callPut({
      ...baseSwissBody,
      type: "KNOCKOUT",
      koBracketFormat: "SINGLE_ELIMINATION",
      koGamesPerMatch: 1,
      koSeedingMethod: "BY_RATING",
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "typeChangeUseConvert" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("rejects a type change via plain PUT even with no rounds yet (must use convertType action)", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 5,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    mockRoundFindFirst.mockResolvedValue(null as never);

    const res = await callPut({ ...baseSwissBody, type: "ROUND_ROBIN" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "typeChangeUseConvert" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("allows a normal settings save that resubmits the same type", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 5,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);

    const res = await callPut({ ...baseSwissBody, type: "SWISS", name: "Renamed" });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("rejects shrinking rounds below the highest existing round number", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 5,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    // 5 rounds have already been generated (round 5 exists).
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);

    const res = await callPut({ ...baseSwissBody, type: "SWISS", rounds: 3 });

    // Final review, finding 10: an explained block (legacy error kept).
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "cannotShrinkRoundsBelowExisting", code: "ROUNDS_BELOW_EXISTING" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("allows increasing rounds beyond the highest existing round number", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 5,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r5", roundNumber: 5 } as never);

    const res = await callPut({ ...baseSwissBody, type: "SWISS", rounds: 9 });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("allows shrinking rounds when no rounds have been generated yet", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      rounds: 7,
      koGamesPerMatch: null,
      koBracketFormat: null,
      koSeedingMethod: null,
      chess960: false,
      chess960Mode: null,
      chess960Sp: null,
    } as never);
    mockRoundFindFirst.mockResolvedValue(null as never);

    const res = await callPut({ ...baseSwissBody, type: "SWISS", rounds: 3 });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });
});
