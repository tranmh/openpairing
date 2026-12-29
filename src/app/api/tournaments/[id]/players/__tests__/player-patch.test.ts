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
      update: vi.fn(),
      findUnique: vi.fn(),
    },
    tournamentAuditEvent: {
      create: vi.fn().mockResolvedValue({ id: "audit-1" }),
    },
    tournament: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() =>
    (key: string) => key
  ),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockUpdate = vi.mocked(db.player.update);
const mockFindUnique = vi.mocked(db.player.findUnique);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuditCreate = vi.mocked(db.tournamentAuditEvent.create);
const mockAuth = vi.mocked(requireTournamentAccess);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
  } as Request;
}

const params = Promise.resolve({ id: "t1", playerId: "p1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockUpdate.mockResolvedValue({
    id: "p1",
    name: "Alice",
    active: true,
  } as never);
  mockFindUnique.mockResolvedValue({ active: true, group: null, name: "Alice" } as never);
  mockAuditCreate.mockResolvedValue({ id: "audit-1" } as never);
  mockTournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN" } as never);
  mockPairingFindMany.mockResolvedValue([] as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      player: { update: mockUpdate, findUnique: mockFindUnique },
      tournamentAuditEvent: { create: mockAuditCreate },
      tournament: { findUnique: mockTournamentFindUnique },
      pairing: { findMany: mockPairingFindMany },
    });
  });
});

describe("PATCH /api/tournaments/[id]/players/[playerId]", () => {
  async function callPatch(body: unknown) {
    const { PATCH } = await import("../[playerId]/route");
    return PATCH(makeRequest(body), { params }) as Promise<{ body: unknown; status: number }>;
  }

  // ─── active field ────────────────────────────────────────

  test("sets active to false (withdraw)", async () => {
    mockUpdate.mockResolvedValueOnce({ id: "p1", name: "Alice", active: false } as never);
    const res = await callPatch({ active: false });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p1", tournamentId: "t1" },
        data: expect.objectContaining({ active: false }),
      })
    );
  });

  test("sets active to true (reactivate)", async () => {
    const res = await callPatch({ active: true });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ active: true }),
      })
    );
  });

  test("reinstating clears the portal withdrawal stamp (withdrawnAt / withdrawnReason)", async () => {
    // A player who withdrew through the portal carries withdrawnAt; without
    // clearing it the portal keeps answering "already withdrawn" after the
    // arbiter reinstated them.
    await callPatch({ active: true });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          active: true,
          withdrawnAt: null,
          withdrawnReason: null,
        }),
      })
    );
  });

  test("withdrawing through the arbiter PATCH leaves the portal stamp alone", async () => {
    await callPatch({ active: false });
    const data = (mockUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("withdrawnAt");
    expect(data).not.toHaveProperty("withdrawnReason");
  });

  // ─── group field ─────────────────────────────────────────

  test("sets group field (Scheveningen)", async () => {
    mockUpdate.mockResolvedValueOnce({ id: "p1", name: "Alice", group: "B" } as never);
    const res = await callPatch({ group: "B" });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ group: "B" }),
      })
    );
  });

  // Altbach FINDING-28: the WAM group tables are built from the current
  // groups; a player the schedule paired keeps theirs (explained, class ii).
  test("a WAM player the schedule paired keeps their group: 409 WAM_GROUP_SCHEDULE_BOUND, nothing written", async () => {
    mockFindUnique.mockResolvedValue({ active: true, group: "B", name: "Alice" } as never);
    mockTournamentFindUnique.mockResolvedValue({ type: "WAM" } as never);
    mockPairingFindMany.mockResolvedValue([{ round: { roundNumber: 1 } }, { round: { roundNumber: 2 } }] as never);
    const res = await callPatch({ group: "A" });
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { code: string; overridable: boolean } };
    expect(body.code).toBe("WAM_GROUP_SCHEDULE_BOUND");
    expect(body.block).toMatchObject({ code: "WAM_GROUP_SCHEDULE_BOUND", overridable: false });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("a WAM player no round pairs yet (a late entrant) may get a group", async () => {
    mockFindUnique.mockResolvedValue({ active: true, group: null, name: "Alice" } as never);
    mockTournamentFindUnique.mockResolvedValue({ type: "WAM" } as never);
    const res = await callPatch({ group: "A" });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { group: "A" } }));
  });

  test("sets group to null", async () => {
    const res = await callPatch({ group: null });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ group: null }),
      })
    );
  });

  // ─── validation ──────────────────────────────────────────

  test("rejects empty body", async () => {
    const res = await callPatch({});
    expect(res.status).toBe(400);
  });

  test("rejects active as string", async () => {
    const res = await callPatch({ active: "true" });
    expect(res.status).toBe(400);
  });

  test("rejects active as number", async () => {
    const res = await callPatch({ active: 1 });
    expect(res.status).toBe(400);
  });

  test("rejects unknown fields without known fields", async () => {
    const res = await callPatch({ name: "hacked" });
    expect(res.status).toBe(400);
  });

  test("ignores extra fields when active is provided", async () => {
    const res = await callPatch({ active: false, name: "hacked" });
    expect(res.status).toBe(200);
    // Should only set active, not name
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { active: false },
      })
    );
  });

  test("ignores extra fields when group is provided", async () => {
    const res = await callPatch({ group: "A", name: "hacked" });
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { group: "A" },
      })
    );
  });

  // ─── auth ────────────────────────────────────────────────

  test("returns auth error when not authorized", async () => {
    const errorResponse = { body: { error: "Forbidden" }, status: 403 };
    mockAuth.mockResolvedValueOnce({ error: errorResponse } as never);
    const res = await callPatch({ active: false });
    expect(res).toBe(errorResponse);
  });

  // ─── player not found ────────────────────────────────────

  test("returns 404 when player not in tournament", async () => {
    const prismaError = new Error("Record not found");
    (prismaError as unknown as { code: string }).code = "P2025";
    mockUpdate.mockRejectedValueOnce(prismaError);
    const res = await callPatch({ active: false });
    expect(res.status).toBe(404);
  });
});
