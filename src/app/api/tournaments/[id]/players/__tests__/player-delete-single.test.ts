/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * DELETE /api/tournaments/[id]/players/[playerId] — the single-player
 * deletion had no behavioral tests (only the collection DELETE did).
 * Pins the pairings guard (both colors), the atomic check-and-delete, the
 * tournament-scoped where (IDOR), the audit snapshot, and the P2025 → 404.
 */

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
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { delete: vi.fn(), findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    boardPairing: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  // Params are appended so the block's reason shows what it names.
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockDelete = vi.mocked(db.player.delete);
const mockFindUnique = vi.mocked(db.player.findUnique);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);
const mockBoardPairingFindMany = vi.mocked(db.boardPairing.findMany);
/**
 * The deletion's locks (rounds, player row, Tournament row, round set —
 * src/lib/rounds/player-deletion.ts; order pinned in
 * players-lock-order.test.ts): the player row exists unless set otherwise.
 */
let playerRowLocked = true;
const mockQueryRaw = vi.fn(async (strings: TemplateStringsArray) =>
  strings.join("?").includes('FROM "Player"') ? (playerRowLocked ? [{ id: "p1" }] : []) : [],
);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1", playerId: "p1" });

async function callDelete() {
  const { DELETE } = await import("../[playerId]/route");
  return DELETE({} as Request, { params }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockPairingFindMany.mockResolvedValue([] as never);
  mockBoardPairingFindMany.mockResolvedValue([] as never);
  playerRowLocked = true;
  mockFindUnique.mockResolvedValue({
    name: "Alice",
    startingRank: 3,
    ratingNational: 1900,
    ratingInternational: 2000,
  } as never);
  mockDelete.mockResolvedValue({ id: "p1" } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      $queryRaw: mockQueryRaw,
      player: { delete: mockDelete, findUnique: mockFindUnique },
      pairing: { findMany: mockPairingFindMany },
      boardPairing: { findMany: mockBoardPairingFindMany },
    });
  });
});

describe("DELETE /players/[playerId]", () => {
  // DELETE_PLAYER_WITH_GAMES (docs/plans/arbiter-flexibility.md, Phase 4):
  // class ii — deleting cascades the games away; the way out is withdrawing.
  test("409 DELETE_PLAYER_WITH_GAMES when the player appears in any pairing — as white OR black", async () => {
    mockPairingFindMany.mockResolvedValueOnce([
      { round: { roundNumber: 3 } },
      { round: { roundNumber: 1 } },
      { round: { roundNumber: 3 } },
    ] as never);
    const res = await callDelete();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "cannotDeletePlayerWithPairings",
      code: "DELETE_PLAYER_WITH_GAMES",
      block: {
        code: "DELETE_PLAYER_WITH_GAMES",
        reason: 'reason.DELETE_PLAYER_WITH_GAMES {"name":"Alice","rounds":"1, 3"}',
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [{ id: "withdrawPlayer", kind: "action", label: "workaround.withdrawPlayer" }],
      },
    });
    expect(mockDelete).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    // The lookup must probe BOTH colors — a mutant dropping one side would
    // allow deleting a player who only ever had black.
    expect(mockPairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ whitePlayerId: "p1", blackPlayerId: { not: null } }, { blackPlayerId: "p1" }] } }),
    );
  });

  test("409 DELETE_PLAYER_WITH_GAMES when the player has a team board game (BoardPairing) — as white OR black", async () => {
    // Team tournaments keep their games in BoardPairing, not Pairing. The
    // white side cascades on delete, so without this guard deleting a player
    // in a running team tournament silently removed board games.
    mockBoardPairingFindMany.mockResolvedValueOnce([
      { teamPairing: { round: { roundNumber: 2 } } },
    ] as never);
    const res = await callDelete();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotDeletePlayerWithPairings",
      code: "DELETE_PLAYER_WITH_GAMES",
      block: {
        code: "DELETE_PLAYER_WITH_GAMES",
        reason: 'reason.DELETE_PLAYER_WITH_GAMES {"name":"Alice","rounds":"2"}',
        overridable: false,
        workarounds: [{ id: "withdrawPlayer", kind: "action" }],
      },
    });
    expect(mockDelete).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(mockBoardPairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ whitePlayerId: "p1", blackPlayerId: { not: null } }, { blackPlayerId: "p1" }] } }),
    );
  });

  test("the refusal is decided inside the transaction (atomic check-and-delete)", async () => {
    mockPairingFindMany.mockResolvedValueOnce([{ round: { roundNumber: 1 } }] as never);
    await callDelete();
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockPairingFindMany.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockTransaction.mock.invocationCallOrder[0],
    );
  });

  test("only games count: a late entrant whose rows are all byes (missed rounds, a pairing bye) is deleted, the byes with it", async () => {
    // The bye rows have no opponent; the lookups above skip them (white with
    // no black), and they cascade with the player.
    const res = await callDelete();
    expect(res.status).toBe(200);
    for (const m of [mockPairingFindMany, mockBoardPairingFindMany]) {
      const where = (m.mock.calls[0]![0] as { where: { OR: unknown[] } }).where;
      expect(where.OR[0]).toEqual({ whitePlayerId: "p1", blackPlayerId: { not: null } });
    }
  });

  test("a late entrant without games stays deletable after the start", async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalled();
  });

  test("deletes with a tournament-scoped where (a player id of another tournament can't be hit)", async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(mockDelete).toHaveBeenCalledWith({
      where: { id: "p1", tournamentId: "t1" },
    });
  });

  test("writes PLAYER_REMOVED with the pre-delete snapshot", async () => {
    await callDelete();
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as Record<string, unknown>;
    expect(audit).toMatchObject({
      tournamentId: "t1",
      type: "PLAYER_REMOVED",
      entity: { type: "player", id: "p1" },
      before: { name: "Alice", startingRank: 3, ratingNational: 1900, ratingInternational: 2000 },
    });
  });

  test("nonexistent player (no row to lock) → 404 playerNotFound, nothing deleted", async () => {
    playerRowLocked = false;
    const res = await callDelete();
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("a P2025 from Prisma still maps to 404 playerNotFound", async () => {
    const prismaError = new Error("Record not found");
    (prismaError as unknown as { code: string }).code = "P2025";
    mockDelete.mockRejectedValueOnce(prismaError);
    const res = await callDelete();
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  test("unexpected DB failure → 500 internalServerError", async () => {
    mockTransaction.mockRejectedValueOnce(new Error("db down") as never);
    const res = await callDelete();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
  });
});
