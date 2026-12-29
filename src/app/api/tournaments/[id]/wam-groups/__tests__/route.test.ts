import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/wam-groups — body validated with
 * `wamGroupsCreateSchema` (src/lib/validations/wam.ts).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockTournamentFindUnique = vi.fn();
const mockPlayerFindMany = vi.fn();
const mockPlayerUpdate = vi.fn();
const mockTransaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => mockTournamentFindUnique(...a) },
    player: {
      findMany: (...a: unknown[]) => mockPlayerFindMany(...a),
      update: (...a: unknown[]) => mockPlayerUpdate(...a),
    },
    $transaction: (...a: unknown[]) => mockTransaction(...a),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "u1" } },
    permission: "OWNER",
  })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { POST } from "../route";

type MockResponse = { status: number; body: Record<string, unknown> };

function call(body: unknown): Promise<MockResponse> {
  const req = { json: async () => body } as unknown as Request;
  return POST(req, { params: Promise.resolve({ id: "T1" }) }) as unknown as Promise<MockResponse>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue({ type: "WAM", status: "SETUP", boardCount: 4 });
  mockPlayerFindMany.mockResolvedValue(
    Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      ratingNational: 2000 - i * 10,
      club: `C${i}`,
      pointsAdd: 0,
    })),
  );
  mockTransaction.mockResolvedValue([]);
});

describe("POST /api/tournaments/[id]/wam-groups — body validation", () => {
  it.each([[{ method: "SNAKE" }], [{}], [null]])(
    "400 { error: invalidMethod, details } for %j",
    async (body) => {
      const res = await call(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidMethod");
      expect(Array.isArray(res.body.details)).toBe(true);
      expect(mockPlayerFindMany).not.toHaveBeenCalled();
    },
  );

  it.each(["SEQUENTIAL", "SERPENTINE", "RANDOM"])("200 for method %s", async (method) => {
    const res = await call({ method });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.groups)).toBe(true);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });

  it("still rejects non-WAM tournaments before reading the body", async () => {
    mockTournamentFindUnique.mockResolvedValue({ type: "SWISS", status: "SETUP", boardCount: 1 });
    const res = await call({ method: "SNAKE" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("notWamTournament");
  });
});
