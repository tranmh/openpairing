import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * GET /api/tournaments/[id]/disputes — list (MCP `list_disputes`).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    resultDispute: { findMany: (...args: unknown[]) => mockFindMany(...args) },
  },
}));

const mockRequireTournamentAccess = vi.fn();
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: (...args: unknown[]) => mockRequireTournamentAccess(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { GET } from "../route";

type MockResponse = { status: number; body: Record<string, unknown> };

function call(query = "", id = "T1"): Promise<MockResponse> {
  const req = { url: `http://localhost/api/tournaments/${id}/disputes${query}` } as unknown as Request;
  return GET(req, { params: Promise.resolve({ id }) }) as unknown as Promise<MockResponse>;
}

const TENANT_OR = [
  { pairing: { round: { tournamentId: "T1" } } },
  { boardPairing: { teamPairing: { round: { tournamentId: "T1" } } } },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireTournamentAccess.mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "T1", createdById: "u1" },
    permission: "OWNER",
  });
  mockFindMany.mockResolvedValue([]);
});

describe("GET /api/tournaments/[id]/disputes", () => {
  it("returns the guard's error response unchanged (403 / 404 / 401)", async () => {
    const forbidden = NextResponse.json({ error: "forbidden" }, { status: 403 });
    mockRequireTournamentAccess.mockResolvedValue({ error: forbidden });
    const res = await call();
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockRequireTournamentAccess).toHaveBeenCalledWith("T1");
  });

  it("scopes the query to the tournament via pairing/boardPairing → round", async () => {
    await call();
    const args = mockFindMany.mock.calls[0]![0] as { where: Record<string, unknown>; orderBy: unknown };
    expect(args.where).toEqual({ OR: TENANT_OR });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
  });

  it("applies an optional status filter", async () => {
    await call("?status=PENDING");
    const args = mockFindMany.mock.calls[0]![0] as { where: Record<string, unknown> };
    expect(args.where).toEqual({ OR: TENANT_OR, status: "PENDING" });
  });

  it("400 with details for an unknown status", async () => {
    const res = await call("?status=OPEN");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("maps individual and team disputes to a compact shape", async () => {
    const created = new Date("2026-05-01T10:00:00Z");
    mockFindMany.mockResolvedValue([
      {
        id: "d1",
        status: "PENDING",
        claimedResult: "DRAW",
        reason: "Clock",
        resolution: null,
        createdAt: created,
        resolvedAt: null,
        raisedBy: { id: "p1", name: "Alice" },
        resolvedBy: null,
        pairingId: "pa1",
        boardPairingId: null,
        pairing: {
          id: "pa1",
          boardNumber: 3,
          result: "WHITE_WIN",
          round: { roundNumber: 2 },
          whitePlayer: { id: "p1", name: "Alice" },
          blackPlayer: { id: "p2", name: "Bob" },
        },
        boardPairing: null,
      },
      {
        id: "d2",
        status: "RESOLVED",
        claimedResult: "BLACK_WIN",
        reason: "Flag",
        resolution: "ok",
        createdAt: created,
        resolvedAt: created,
        raisedBy: { id: "p3", name: "Carl" },
        resolvedBy: { id: "u1", name: "Arb" },
        pairingId: null,
        boardPairingId: "bp1",
        pairing: null,
        boardPairing: {
          id: "bp1",
          boardNumber: 1,
          result: "BLACK_WIN",
          teamPairingId: "tp1",
          teamPairing: { round: { roundNumber: 4 } },
          whitePlayer: { id: "p4", name: "Dora" },
          blackPlayer: null,
        },
      },
    ]);
    const res = await call();
    expect(res.status).toBe(200);
    const disputes = res.body.disputes as Array<Record<string, unknown>>;
    expect(disputes[0]).toEqual({
      id: "d1",
      status: "PENDING",
      claimedResult: "DRAW",
      reason: "Clock",
      resolution: null,
      createdAt: created,
      resolvedAt: null,
      raisedBy: { id: "p1", name: "Alice" },
      resolvedBy: null,
      pairingId: "pa1",
      boardPairingId: null,
      teamPairingId: null,
      roundNumber: 2,
      boardNumber: 3,
      currentResult: "WHITE_WIN",
      white: { id: "p1", name: "Alice" },
      black: { id: "p2", name: "Bob" },
    });
    expect(disputes[1]).toMatchObject({
      id: "d2",
      boardPairingId: "bp1",
      teamPairingId: "tp1",
      roundNumber: 4,
      boardNumber: 1,
      currentResult: "BLACK_WIN",
      white: { id: "p4", name: "Dora" },
      black: null,
      resolvedBy: { id: "u1", name: "Arb" },
    });
  });

  it("500 with the generic i18n error when the query throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockFindMany.mockRejectedValueOnce(new Error("db down"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
