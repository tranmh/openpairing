/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/score-sheets/store", () => ({ deleteSheetsOf: vi.fn() }));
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
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      deleteMany: vi.fn(),
    },
    pairing: {
      count: vi.fn(),
    },
    boardPairing: {
      count: vi.fn(),
    },
    tournamentAuditEvent: {
      create: vi.fn().mockResolvedValue({ id: "audit-1" }),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockDeleteMany = vi.mocked(db.player.deleteMany);
const mockPairingCount = vi.mocked(db.pairing.count);
const mockBoardPairingCount = vi.mocked(db.boardPairing.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuditCreate = vi.mocked(db.tournamentAuditEvent.create);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockPairingCount.mockResolvedValue(0 as never);
  mockBoardPairingCount.mockResolvedValue(0 as never);
  mockDeleteMany.mockResolvedValue({ count: 0 } as never);
  mockAuditCreate.mockResolvedValue({ id: "audit-1" } as never);
  // The route wraps the pairing-check + deleteMany + audit row in a
  // $transaction so they commit atomically. Forward to the same mocks.
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The deletion's locks (src/lib/rounds/player-deletion.ts; order
      // pinned in players-lock-order.test.ts): no rounds, nothing new.
      $queryRaw: vi.fn(async () => []),
      player: { deleteMany: mockDeleteMany },
      pairing: { count: mockPairingCount },
      boardPairing: { count: mockBoardPairingCount },
      tournamentAuditEvent: { create: mockAuditCreate },
    });
  });
});

describe("DELETE /api/tournaments/[id]/players (delete all)", () => {
  async function callDelete() {
    const { DELETE } = await import("../route");
    return DELETE({} as Request, { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  // ─── happy path ──────────────────────────────────────────

  test("deletes every player in the tournament and returns the count", async () => {
    mockDeleteMany.mockResolvedValueOnce({ count: 14 } as never);
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 14 });
    expect(mockDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
  });

  test("returns count: 0 for an empty tournament without throwing", async () => {
    mockDeleteMany.mockResolvedValueOnce({ count: 0 } as never);
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 0 });
  });

  test("writes a PLAYER_BULK_REMOVED audit row with the deleted count", async () => {
    mockDeleteMany.mockResolvedValueOnce({ count: 7 } as never);
    await callDelete();
    expect(mockAuditCreate).toHaveBeenCalledTimes(1);
    const arg = mockAuditCreate.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(arg.data.type).toBe("PLAYER_BULK_REMOVED");
    expect(arg.data.tournamentId).toBe("t1");
  });

  test("does not write an audit row when nothing was deleted", async () => {
    mockDeleteMany.mockResolvedValueOnce({ count: 0 } as never);
    await callDelete();
    expect(mockAuditCreate).not.toHaveBeenCalled();
  });

  // ─── tournament-id scoping (load-bearing) ────────────────

  test("scopes deleteMany to the tournamentId from params — does NOT touch other tournaments", async () => {
    mockDeleteMany.mockResolvedValueOnce({ count: 3 } as never);
    await callDelete();
    // A missing tournamentId filter would wipe every player row in the database.
    const call = mockDeleteMany.mock.calls[0]?.[0] as { where: { tournamentId: string } };
    expect(call.where).toEqual({ tournamentId: "t1" });
  });

  // ─── pairings guard ──────────────────────────────────────

  test("refuses with 409 when any pairing references this tournament's players", async () => {
    mockPairingCount.mockResolvedValueOnce(5 as never);
    const res = await callDelete();
    expect(res.status).toBe(409);
    // DELETE_ALL_PLAYERS_WITH_GAMES (docs/plans/arbiter-flexibility.md,
    // Phase 4): class ii — withdraw everyone instead, or open the pairings.
    expect(res.body).toEqual({
      error: "cannotDeleteAllPlayersWithPairings",
      code: "DELETE_ALL_PLAYERS_WITH_GAMES",
      block: {
        code: "DELETE_ALL_PLAYERS_WITH_GAMES",
        reason: "reason.DELETE_ALL_PLAYERS_WITH_GAMES",
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [
          { id: "withdrawAllPlayers", kind: "action", label: "workaround.withdrawAllPlayers" },
          {
            id: "openPairings",
            kind: "link",
            label: "workaround.openPairings",
            href: "/tournaments/t1/pairings",
          },
        ],
      },
    });
    expect(mockDeleteMany).not.toHaveBeenCalled();
    expect(mockAuditCreate).not.toHaveBeenCalled();
  });

  test("counts pairings scoped to the tournament via the round relation", async () => {
    mockPairingCount.mockResolvedValueOnce(0 as never);
    await callDelete();
    expect(mockPairingCount).toHaveBeenCalledWith({
      where: { round: { tournamentId: "t1" } },
    });
  });

  test("refuses with 409 when a team board game (BoardPairing) references this tournament", async () => {
    // Team tournaments store games in BoardPairing; Pairing stays empty, so
    // the Pairing count alone let a bulk delete cascade away board games.
    mockBoardPairingCount.mockResolvedValueOnce(4 as never);
    const res = await callDelete();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotDeleteAllPlayersWithPairings",
      code: "DELETE_ALL_PLAYERS_WITH_GAMES",
      block: { code: "DELETE_ALL_PLAYERS_WITH_GAMES", overridable: false },
    });
    expect(mockDeleteMany).not.toHaveBeenCalled();
    expect(mockAuditCreate).not.toHaveBeenCalled();
    expect(mockBoardPairingCount).toHaveBeenCalledWith({
      where: { teamPairing: { round: { tournamentId: "t1" } } },
    });
  });

  // ─── auth ────────────────────────────────────────────────

  test("returns 401 when unauthenticated", async () => {
    const errorResponse = { body: { error: "Unauthorized" }, status: 401 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callDelete();
    expect(res).toBe(errorResponse);
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("returns 403 when caller is not authorized for this tournament", async () => {
    const errorResponse = { body: { error: "Forbidden" }, status: 403 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callDelete();
    expect(res).toBe(errorResponse);
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("returns 404 when tournament does not exist", async () => {
    const errorResponse = { body: { error: "Not found" }, status: 404 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callDelete();
    expect(res).toBe(errorResponse);
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  // ─── error handling ──────────────────────────────────────

  test("returns 500 when the transaction throws", async () => {
    mockTransaction.mockRejectedValueOnce(new Error("db down") as never);
    const res = await callDelete();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
  });
});
