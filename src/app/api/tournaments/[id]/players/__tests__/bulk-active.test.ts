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
      findMany: vi.fn().mockResolvedValue([]),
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
// Who is active in another tournament of the event (a move): judged on the
// withdrawn rows read inside the transaction.
vi.mock("@/lib/event/active-elsewhere", () => ({
  loadActiveElsewhere: vi.fn(async () => new Map()),
}));
// The notice of players a paired Swiss round left out (F-A3), judged on the
// reinstated rows after the commit.
vi.mock("@/lib/late-entry/reinstated", () => ({
  loadReinstatedNoticeForMany: vi.fn(async () => ({ notice: null, notInRound: [] })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { loadActiveElsewhere } from "@/lib/event/active-elsewhere";
import { loadReinstatedNoticeForMany } from "@/lib/late-entry/reinstated";

const mockFindMany = vi.mocked(db.player.findMany);

const mockUpdateMany = vi.mocked(db.player.updateMany);
const mockCount = vi.mocked(db.player.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockQueryRaw = vi.fn(async () => [{ type: "SWISS" }]);
const mockAuditCreate = vi.mocked(db.tournamentAuditEvent.create);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
  } as Request;
}

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockUpdateMany.mockResolvedValue({ count: 0 } as never);
  mockCount.mockResolvedValue(0 as never);
  mockAuditCreate.mockResolvedValue({ id: "audit-1" } as never);
  // The route wraps the bulk-active update in a $transaction so the audit
  // row commits atomically with the player rows. Forward to the same mocks.
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      player: { updateMany: mockUpdateMany, count: mockCount, findMany: mockFindMany },
      tournamentAuditEvent: { create: mockAuditCreate },
      // The Tournament-row lock a reinstatement takes last (lockTournamentRow).
      $queryRaw: mockQueryRaw,
    });
  });
});

describe("PATCH /api/tournaments/[id]/players/bulk-active", () => {
  async function callPatch(body: unknown) {
    const { PATCH } = await import("../bulk-active/route");
    return PATCH(makeRequest(body), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  // ─── happy path ──────────────────────────────────────────

  test("deactivates all players in the tournament", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 12 } as never);
    const res = await callPatch({ active: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 12 });
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      data: { active: false },
    });
  });

  test("activates all players in the tournament", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 8 } as never);
    mockFindMany.mockResolvedValueOnce([{ id: "w1", name: "W1" }, { id: "w2", name: "W2" }] as never);
    const res = await callPatch({ active: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 8, skipped: [], notice: null, reinstatedNotInRound: [] });
    // Reinstating also clears the portal withdrawal stamp, or the portal
    // keeps answering "already withdrawn". Only the withdrawn rows judged
    // here are reinstated: a row withdrawn meanwhile (a move) stays withdrawn.
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", OR: [{ active: true }, { id: { in: ["w1", "w2"] } }] },
      data: { active: true, withdrawnAt: null, withdrawnReason: null },
    });
  });

  test("activate all skips a row whose person was moved to and is active in another tournament of the event, and reports it", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 7 } as never);
    mockFindMany.mockResolvedValueOnce([{ id: "w1", name: "W1" }, { id: "moved", name: "Anna" }] as never);
    vi.mocked(loadActiveElsewhere).mockResolvedValueOnce(
      new Map([
        [
          "moved",
          { playerId: "moved", name: "Anna", otherPlayerId: "b1", tournamentId: "tB", tournamentName: "Open B" },
        ],
      ]),
    );
    const res = await callPatch({ active: true });
    expect(res.status).toBe(200);
    expect(vi.mocked(loadActiveElsewhere).mock.calls[0][1]).toBe("t1");
    expect(vi.mocked(loadActiveElsewhere).mock.calls[0][2]).toEqual({ playerIds: ["w1", "moved"] });
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", OR: [{ active: true }, { id: { in: ["w1"] } }] },
      data: { active: true, withdrawnAt: null, withdrawnReason: null },
    });
    expect(res.body).toEqual({
      count: 7,
      skipped: [{ id: "moved", name: "Anna", tournamentId: "tB", tournamentName: "Open B" }],
      notice: null,
      reinstatedNotInRound: [],
    });
    // Only the rows reinstated here are judged for the open-round notice.
    expect(vi.mocked(loadReinstatedNoticeForMany)).toHaveBeenCalledWith("t1", [{ id: "w1", name: "W1" }]);
    const audit = mockAuditCreate.mock.calls[0][0] as { data: { payload: { meta: Record<string, unknown> } } };
    expect(JSON.stringify(audit)).toContain("moved");
  });

  test("F-A3: players a paired Swiss round left out are named in one notice (REINSTATED_OPEN_ROUND_SEVERAL)", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 2 } as never);
    mockFindMany.mockResolvedValueOnce([{ id: "w1", name: "Anna" }, { id: "w2", name: "Ben" }] as never);
    vi.mocked(loadReinstatedNoticeForMany).mockResolvedValueOnce({
      notice: { code: "REINSTATED_OPEN_ROUND_SEVERAL", params: { round: 3, names: "Anna, Ben", count: 2 }, workarounds: ["openPairings"] },
      notInRound: [{ id: "w1", name: "Anna" }, { id: "w2", name: "Ben" }],
    });
    const res = (await callPatch({ active: true })) as { status: number; body: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(res.body.reinstatedNotInRound).toEqual([{ id: "w1", name: "Anna" }, { id: "w2", name: "Ben" }]);
    expect(res.body.notice).toMatchObject({ code: "REINSTATED_OPEN_ROUND_SEVERAL", overridable: false });
  });

  test("deactivate all does not judge anyone", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 3 } as never);
    await callPatch({ active: false });
    expect(loadActiveElsewhere).not.toHaveBeenCalled();
  });

  test("returns count: 0 for an empty tournament without throwing", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 } as never);
    const res = await callPatch({ active: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 0 });
  });

  test("idempotent — second deactivate-all call returns the same count and does not throw", async () => {
    mockUpdateMany
      .mockResolvedValueOnce({ count: 5 } as never)
      .mockResolvedValueOnce({ count: 5 } as never);
    const first = await callPatch({ active: false });
    const second = await callPatch({ active: false });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body).toEqual({ count: 5 });
    expect(second.body).toEqual({ count: 5 });
  });

  // ─── tournament-id scoping (load-bearing) ────────────────

  test("scopes updateMany to the tournamentId from params — does NOT touch other tournaments", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 3 } as never);
    await callPatch({ active: false });
    // The where clause MUST include tournamentId. A missing filter would
    // silently flip every player row in the database.
    const call = mockUpdateMany.mock.calls[0]?.[0] as {
      where: { tournamentId: string };
    };
    expect(call.where).toEqual({ tournamentId: "t1" });
  });

  // ─── validation ──────────────────────────────────────────

  test("rejects empty body", async () => {
    const res = await callPatch({});
    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("rejects active as string", async () => {
    const res = await callPatch({ active: "false" });
    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("rejects active as number", async () => {
    const res = await callPatch({ active: 0 });
    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("rejects missing active key when other fields present", async () => {
    const res = await callPatch({ foo: "bar" });
    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("ignores extra fields when active is provided (no privilege escalation)", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 1 } as never);
    const res = await callPatch({ active: false, group: "hacked", name: "x" });
    expect(res.status).toBe(200);
    // Only `active` should reach the DB — never `group` or `name`.
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      data: { active: false },
    });
  });

  // ─── auth ────────────────────────────────────────────────

  test("returns 401 when unauthenticated", async () => {
    const errorResponse = { body: { error: "Unauthorized" }, status: 401 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callPatch({ active: false });
    expect(res).toBe(errorResponse);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("returns 403 when caller is VIEWER / not authorized for this tournament", async () => {
    const errorResponse = { body: { error: "Forbidden" }, status: 403 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callPatch({ active: false });
    expect(res).toBe(errorResponse);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("returns 404 when tournament does not exist", async () => {
    const errorResponse = { body: { error: "Not found" }, status: 404 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callPatch({ active: false });
    expect(res).toBe(errorResponse);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});
