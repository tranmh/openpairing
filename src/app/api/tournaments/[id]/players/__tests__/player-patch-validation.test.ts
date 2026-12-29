import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * PATCH /api/tournaments/[id]/players/[playerId] — body validated with
 * `playerPatchSchema` (src/lib/validations/player.ts; MCP `patch_player`).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockSubgroupFindUnique = vi.fn();
const mockTxPlayerFindUnique = vi.fn();
const mockTxPlayerUpdate = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    subgroup: { findUnique: (...a: unknown[]) => mockSubgroupFindUnique(...a) },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        player: {
          findUnique: (...a: unknown[]) => mockTxPlayerFindUnique(...a),
          update: (...a: unknown[]) => mockTxPlayerUpdate(...a),
        },
        // Not a WAM: a group change is no WAM_GROUP_SCHEDULE_BOUND case.
        tournament: { findUnique: async () => ({ type: "ROUND_ROBIN" }) },
        pairing: { findMany: async () => [] },
      }),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "u1" } },
    permission: "OWNER",
  })),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { PATCH } from "../[playerId]/route";

type MockResponse = { status: number; body: Record<string, unknown> };

function call(body: unknown): Promise<MockResponse> {
  const req = { json: async () => body } as unknown as Request;
  return PATCH(req, {
    params: Promise.resolve({ id: "T1", playerId: "P1" }),
  }) as unknown as Promise<MockResponse>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTxPlayerFindUnique.mockResolvedValue({
    active: true,
    group: null,
    subgroupId: null,
    name: "Alice",
  });
  mockTxPlayerUpdate.mockImplementation(async (args: { data: unknown }) => ({
    id: "P1",
    ...(args.data as object),
  }));
  mockSubgroupFindUnique.mockResolvedValue({ id: "sg1" });
});

describe("PATCH players/[playerId] — playerPatchSchema", () => {
  it.each([[null], [5], ["x"], [{}], [{ name: "only-unknown-keys" }]])(
    "400 validationFailed when no patchable field is present (%j)",
    async (body) => {
      const res = await call(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("validationFailed");
      expect(mockTxPlayerUpdate).not.toHaveBeenCalled();
    },
  );

  it("400 with details for a wrong-typed field", async () => {
    const res = await call({ active: "yes" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(mockTxPlayerUpdate).not.toHaveBeenCalled();
  });

  it("writes only the accepted fields", async () => {
    const res = await call({ active: false, group: "A", name: "ignored" });
    expect(res.status).toBe(200);
    expect(mockTxPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "P1", tournamentId: "T1" },
      data: { active: false, group: "A" },
    });
  });

  it("null unassigns group and subgroup without a subgroup lookup", async () => {
    await call({ group: null, subgroupId: null });
    expect(mockSubgroupFindUnique).not.toHaveBeenCalled();
    expect(mockTxPlayerUpdate.mock.calls[0]![0]).toMatchObject({
      data: { group: null, subgroupId: null },
    });
  });

  it("404 for a subgroup of another tournament", async () => {
    mockSubgroupFindUnique.mockResolvedValue(null);
    const res = await call({ subgroupId: "foreign" });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("subgroupNotFound");
    expect(mockSubgroupFindUnique).toHaveBeenCalledWith({
      where: { id: "foreign", tournamentId: "T1" },
      select: { id: true },
    });
  });
});
