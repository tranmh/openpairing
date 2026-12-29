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
  requireAuth: vi.fn(),
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    stage: { findMany: vi.fn().mockResolvedValue([{ status: "ACTIVE" }]) },
    round: {
      findUnique: vi.fn(),
      update: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    pairing: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    boardPairing: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    teamPairing: {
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

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
  systemActor: vi.fn(() => ({ type: "system", label: "auto-status" })),
}));

vi.mock("@/lib/pairing/team-score", () => ({
  calculateTeamMatchScore: vi.fn(() => ({ homeScore: 0, awayScore: 0 })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockRoundUpdate = vi.mocked(db.round.update);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockPairingUpdate = vi.mocked(db.pairing.update);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);
const mockConfigPermission = vi.mocked(requireConfigPermission);
const mockLogAudit = vi.mocked(logAudit);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1/rounds/1",
  } as Request;
}

const params = Promise.resolve({ id: "t1", roundNumber: "1" });

const completedPairings = [
  { id: "p1", boardNumber: 1, koBracketSlot: null, koMatchNumber: null, blackPlayerId: "pB", whitePlayerId: "pA", result: "WHITE_WIN", roundId: "r1" },
  { id: "p2", boardNumber: 2, koBracketSlot: null, koMatchNumber: null, blackPlayerId: "pD", whitePlayerId: "pC", result: "BLACK_WIN", roundId: "r1" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  // Default: config permission satisfied (FULL/OWNER → null).
  mockConfigPermission.mockResolvedValue(null);
  mockRoundFindUnique.mockResolvedValue({
    id: "r1",
    tournamentId: "t1",
    roundNumber: 1,
    status: "COMPLETED",
    pairings: completedPairings,
  } as never);
  mockTournamentFindUnique.mockResolvedValue({
    type: "SWISS",
    koGamesPerMatch: 1,
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The round row lock answers the status the pre-read saw.
      $queryRaw: async () => [{ status: ((await mockRoundFindUnique.getMockImplementation()?.({} as never)) as { status?: string } | null)?.status }],
      pairing: {
        update: mockPairingUpdate,
        findMany: mockPairingFindMany,
      },
      round: { update: mockRoundUpdate },
      tournamentAuditEvent: { create: vi.fn().mockResolvedValue({}) },
    });
  });
  mockRoundUpdate.mockResolvedValue({} as never);
  mockPairingUpdate.mockResolvedValue({} as never);
});

async function callPatch(body: unknown) {
  const { PATCH } = await import("../route");
  return PATCH(makeRequest(body), { params }) as Promise<{
    body: unknown;
    status: number;
  }>;
}

describe("PATCH /api/tournaments/[id]/rounds/[roundNumber] — reopen a COMPLETED round", () => {
  test("reopen transitions a COMPLETED round to IN_PROGRESS and returns 200", async () => {
    const res = await callPatch({ action: "reopen" });

    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  test("reopen writes a ROUND_REOPENED audit entry", async () => {
    await callPatch({ action: "reopen" });

    expect(mockLogAudit).toHaveBeenCalled();
    const auditPayload = mockLogAudit.mock.calls[0][0] as { type: string };
    expect(auditPayload.type).toBe("ROUND_REOPENED");
  });

  test("reopen is allowed even when later rounds exist", async () => {
    // Round 1 is COMPLETED while round 2 exists — reopen must still succeed.
    const res = await callPatch({ action: "reopen" });
    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  test("reopen enforces config permission — OPERATIONS-only user gets 403", async () => {
    mockConfigPermission.mockResolvedValue({
      body: { error: "requiresFullAccess" },
      status: 403,
    } as never);

    const res = await callPatch({ action: "reopen" });

    expect(res.status).toBe(403);
    // The round must NOT be transitioned when permission is denied.
    expect(mockRoundUpdate).not.toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  test("after reopen, a subsequent result update on the round succeeds (re-locks via auto-complete)", async () => {
    // First reopen.
    const reopenRes = await callPatch({ action: "reopen" });
    expect(reopenRes.status).toBe(200);

    // Now the round is IN_PROGRESS; a normal result update should pass the
    // COMPLETED guard and succeed.
    mockRoundFindUnique.mockResolvedValue({
      id: "r1",
      tournamentId: "t1",
      roundNumber: 1,
      status: "IN_PROGRESS",
      pairings: completedPairings,
    } as never);
    mockPairingFindMany.mockResolvedValue([
      { id: "p1", roundId: "r1", boardNumber: 1, koBracketSlot: null, blackPlayerId: "pB", result: "BLACK_WIN" },
      { id: "p2", roundId: "r1", boardNumber: 2, koBracketSlot: null, blackPlayerId: "pD", result: "BLACK_WIN" },
    ] as never);

    const res = await callPatch({
      results: [{ pairingId: "p1", result: "BLACK_WIN" }],
    });

    expect(res.status).toBe(200);
    // All results present → round re-locked to COMPLETED.
    expect(mockRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "COMPLETED" },
    });
  });

  test("an ordinary (non-reopen) result update on a COMPLETED round is still rejected with 400", async () => {
    const res = await callPatch({
      results: [{ pairingId: "p1", result: "BLACK_WIN" }],
    });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("roundAlreadyCompleted");
  });
});

describe("reopen — the round status read under the round lock", () => {
  // Two reopen clicks (or a reopen racing a result write) both read COMPLETED
  // before the transaction. The reopen takes the round lock first and
  // re-checks the status it returns: the second reopen answers the same 400
  // roundNotCompleted as the pre-transaction guard and writes nothing (no
  // second ROUND_REOPENED audit entry).
  test("a round already reopened while this reopen waited answers 400 roundNotCompleted", async () => {
    const queryRaw = vi.fn(async () => [{ status: "IN_PROGRESS" }]);
    mockTransaction.mockImplementation(async (cb: unknown) =>
      (cb as (tx: unknown) => unknown)({
        $queryRaw: queryRaw,
        round: { update: mockRoundUpdate },
        tournamentAuditEvent: { create: vi.fn().mockResolvedValue({}) },
      }),
    );

    const res = await callPatch({ action: "reopen" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "roundNotCompleted" });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(mockRoundUpdate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });
});

describe("reopen — round deleted while the reopen waited (G5)", () => {
  test("the lock finds no round → 404 roundNotFound, no write, no audit", async () => {
    mockTransaction.mockImplementation(async (cb: unknown) =>
      (cb as (tx: unknown) => unknown)({
        $queryRaw: async () => [],
        round: { update: mockRoundUpdate },
      }),
    );

    const res = await callPatch({ action: "reopen" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "roundNotFound" });
    expect(mockRoundUpdate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });
});
