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
    player: {
      updateMany: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
    round: {
      count: vi.fn().mockResolvedValue(0),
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

const mockUpdateMany = vi.mocked(db.player.updateMany);
const mockPlayerCount = vi.mocked(db.player.count);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuditCreate = vi.mocked(db.tournamentAuditEvent.create);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockUpdateMany.mockResolvedValue({ count: 0 } as never);
  mockPlayerCount.mockResolvedValue(0 as never);
  mockRoundCount.mockResolvedValue(0 as never);
  mockAuditCreate.mockResolvedValue({ id: "audit-1" } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      player: { updateMany: mockUpdateMany, count: mockPlayerCount },
      tournamentAuditEvent: { create: mockAuditCreate },
    });
  });
});

describe("POST /api/tournaments/[id]/players/reset-rating-snapshot", () => {
  async function callPost() {
    const { POST } = await import("../reset-rating-snapshot/route");
    return POST({} as Request, { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  // ─── auth ─────────────────────────────────────────────────

  test("rejects unauthenticated callers via requireTournamentAccess", async () => {
    mockAuth.mockResolvedValueOnce({
      error: { body: { error: "unauthorized" }, status: 401 },
    } as never);
    const res = await callPost();
    expect(res.status).toBe(401);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ─── happy path: pre-R1 reset is allowed ─────────────────

  test("nulls atStart fields for the tournament's players when no non-PENDING round exists", async () => {
    mockRoundCount.mockResolvedValueOnce(0 as never);
    mockPlayerCount.mockResolvedValueOnce(3 as never);
    mockUpdateMany.mockResolvedValueOnce({ count: 3 } as never);

    const res = await callPost();

    expect(res.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      data: {
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
      },
    });
  });

  test("scopes the reset to the tournament id — never crosses tournaments", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 5 } as never);
    await callPost();
    const call = mockUpdateMany.mock.calls[0]?.[0] as {
      where: { tournamentId: string };
    };
    expect(call.where).toEqual({ tournamentId: "t1" });
  });

  test("counts only non-PENDING rounds when checking the guard", async () => {
    await callPost();
    const call = mockRoundCount.mock.calls[0]?.[0] as {
      where: {
        tournamentId: string;
        status: { not: string };
      };
    };
    expect(call.where.tournamentId).toBe("t1");
    expect(call.where.status).toEqual({ not: "PENDING" });
  });

  // ─── refuse mid-tournament ───────────────────────────────

  test("refuses with 409 when at least one non-PENDING round exists", async () => {
    mockRoundCount.mockResolvedValueOnce(1 as never);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ─── audit ───────────────────────────────────────────────

  test("emits a RATING_SNAPSHOT_RESET audit event inside the transaction", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 3 } as never);
    await callPost();

    expect(mockAuditCreate).toHaveBeenCalledTimes(1);
    const auditArg = mockAuditCreate.mock.calls[0]?.[0] as {
      data: { type: string; tournamentId: string };
    };
    expect(auditArg.data.type).toBe("RATING_SNAPSHOT_RESET");
    expect(auditArg.data.tournamentId).toBe("t1");
  });

  test("uses a single $transaction wrapping both the update and the audit row", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 2 } as never);
    await callPost();
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });
});
