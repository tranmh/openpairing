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
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    round: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    pairing: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
    },
    boardPairing: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
    },
    // Round-scoped writes run under the round lock (src/lib/rounds/lock.ts):
    // the transaction client is this mock plus the lock (round still open)
    // and the game re-read under it (the same row the pre-check read).
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => {
      const { db } = await import("@/lib/db");
      return fn({
        ...db,
        $queryRaw: async () => [{ status: "PAIRED" }],
        pairing: {
          ...db.pairing,
          findFirst: async () => vi.mocked(db.pairing.findUnique).getMockImplementation()?.({} as never),
        },
        boardPairing: {
          ...db.boardPairing,
          findFirst: async () => vi.mocked(db.boardPairing.findUnique).getMockImplementation()?.({} as never),
        },
      });
    }),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { PUT } from "../route";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockRoundUpdate = vi.mocked(db.round.update);
const mockPairingFindUnique = vi.mocked(db.pairing.findUnique);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);
const mockPairingUpdate = vi.mocked(db.pairing.update);
const mockBoardPairingFindMany = vi.mocked(db.boardPairing.findMany);
const mockLogAudit = vi.mocked(logAudit);

function makeRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as unknown as Request;
}

function makeParams(roundNumber = "1") {
  return { params: Promise.resolve({ id: "t1", roundNumber }) };
}

async function callPut(body: unknown, roundNumber = "1") {
  return PUT(makeRequest(body), makeParams(roundNumber)) as unknown as Promise<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: any;
    status: number;
  }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockTournament(overrides: Record<string, unknown> = {}): any {
  return {
    id: "t1",
    chess960: true,
    chess960Mode: "ROUND",
    chess960Sp: null,
    ...overrides,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockRound(overrides: Record<string, unknown> = {}): any {
  return {
    id: "r1",
    roundNumber: 1,
    status: "PAIRED",
    chess960Sp: 100,
    ...overrides,
  };
}

const CLASSICAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

beforeEach(() => {
  vi.clearAllMocks();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockAuth.mockResolvedValue({ session: { user: { id: "u1" } } } as any);
  mockTournamentFindUnique.mockResolvedValue(mockTournament());
  mockRoundFindUnique.mockResolvedValue(mockRound());
  mockPairingFindMany.mockResolvedValue([]);
  mockBoardPairingFindMany.mockResolvedValue([]);
});

describe("PUT starting-position", () => {
  test("returns the auth error when access is denied", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockAuth.mockResolvedValue({ error: { status: 403 } } as any);
    const res = await callPut({ sp: 518 });
    expect(res).toEqual({ status: 403 });
  });

  test("400 when chess960 is not enabled", async () => {
    mockTournamentFindUnique.mockResolvedValue(mockTournament({ chess960: false }));
    const res = await callPut({ sp: 518 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("chess960NotEnabled");
  });

  test("404 when the round does not exist", async () => {
    mockRoundFindUnique.mockResolvedValue(null);
    const res = await callPut({ sp: 518 });
    expect(res.status).toBe(404);
  });

  test("400 when the round is COMPLETED", async () => {
    mockRoundFindUnique.mockResolvedValue(mockRound({ status: "COMPLETED" }));
    const res = await callPut({ sp: 518 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("chess960RoundCompleted");
  });

  test("400 with details on invalid payload", async () => {
    const res = await callPut({});
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
  });

  test("ROUND mode: sets the round SP and audits with previous value", async () => {
    const res = await callPut({ sp: 518 });
    expect(res.status).toBe(200);
    expect(res.body.sp).toBe(518);
    expect(res.body.fen).toContain("RNBQKBNR w");
    expect(mockRoundUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r1" }, data: { chess960Sp: 518 } }),
    );
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "CHESS960_POSITION_SET",
        meta: expect.objectContaining({ sp: 518, previousSp: 100 }),
      }),
    );
  });

  test("ROUND mode: normalizes a FEN override to its SP", async () => {
    const res = await callPut({ fen: CLASSICAL_FEN });
    expect(res.status).toBe(200);
    expect(res.body.sp).toBe(518);
  });

  test("400 chess960InvalidFen for a FEN that is not a legal 960 start", async () => {
    const res = await callPut({ fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("chess960InvalidFen");
  });

  test("ROUND mode: redraw draws a fresh SP", async () => {
    const res = await callPut({ redraw: true });
    expect(res.status).toBe(200);
    expect(res.body.sp).toBeGreaterThanOrEqual(0);
    expect(res.body.sp).toBeLessThanOrEqual(959);
    expect(mockRoundUpdate).toHaveBeenCalled();
  });

  test("TOURNAMENT mode: round-scope override sets the tournament SP", async () => {
    mockTournamentFindUnique.mockResolvedValue(
      mockTournament({ chess960Mode: "TOURNAMENT", chess960Sp: 7 }),
    );
    const res = await callPut({ sp: 0 });
    expect(res.status).toBe(200);
    expect(res.body.sp).toBe(0);
    expect(mockTournamentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t1" }, data: { chess960Sp: 0 } }),
    );
    expect(mockRoundUpdate).not.toHaveBeenCalled();
  });

  test("GAME mode: round-scope sp override is a mode mismatch", async () => {
    mockTournamentFindUnique.mockResolvedValue(mockTournament({ chess960Mode: "GAME" }));
    const res = await callPut({ sp: 518 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("chess960ModeMismatch");
  });

  test("GAME mode: per-game override updates that pairing only", async () => {
    mockTournamentFindUnique.mockResolvedValue(mockTournament({ chess960Mode: "GAME" }));
    mockPairingFindUnique.mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "p1", roundId: "r1", blackPlayerId: "b", chess960Sp: 5 } as any,
    );
    const res = await callPut({ sp: 518, pairingId: "p1" });
    expect(res.status).toBe(200);
    expect(mockPairingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "p1" }, data: { chess960Sp: 518 } }),
    );
  });

  test("GAME mode: per-game override 404s when the pairing is in another round", async () => {
    mockTournamentFindUnique.mockResolvedValue(mockTournament({ chess960Mode: "GAME" }));
    mockPairingFindUnique.mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "p1", roundId: "other", blackPlayerId: "b", chess960Sp: 5 } as any,
    );
    const res = await callPut({ sp: 518, pairingId: "p1" });
    expect(res.status).toBe(404);
  });

  test("ROUND mode: per-game override is a mode mismatch", async () => {
    const res = await callPut({ sp: 518, pairingId: "p1" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("chess960ModeMismatch");
  });

  test("GAME mode: round-scope redraw redraws every non-bye game", async () => {
    mockTournamentFindUnique.mockResolvedValue(mockTournament({ chess960Mode: "GAME" }));
    mockPairingFindMany.mockResolvedValue([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "p1", blackPlayerId: "b1" } as any,
    ]);
    const res = await callPut({ redraw: true });
    expect(res.status).toBe(200);
    expect(res.body.games).toHaveLength(1);
    expect(res.body.games[0].pairingId).toBe("p1");
    expect(mockPairingUpdate).toHaveBeenCalledTimes(1);
    // byes are excluded at the query level
    expect(mockPairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ blackPlayerId: { not: null } }),
      }),
    );
  });
});
