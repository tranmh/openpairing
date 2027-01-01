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

vi.mock("@/lib/rounds/lock", () => ({
  lockTournamentPlayers: vi.fn(async () => Array.from({ length: 8 }, (_, i) => `p${i}`)),
  lockTournamentRow: vi.fn(async () => undefined),
}));
const mockAudit = vi.fn();
vi.mock("@/lib/audit", async (original) => ({ ...(await original<object>()), logAudit: (...a: unknown[]) => mockAudit(...a) }));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { GET, POST } from "../route";

type MockResponse = { status: number; body: Record<string, unknown> };

function call(body: unknown): Promise<MockResponse> {
  const req = { json: async () => body } as unknown as Request;
  return POST(req, { params: Promise.resolve({ id: "T1" }) }) as unknown as Promise<MockResponse>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue({ type: "WAM", status: "SETUP", boardCount: 4, sortingDisplay: "NATIONAL_RATING" });
  mockPlayerFindMany.mockResolvedValue(
    Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      ratingNational: 2000 - i * 10,
      club: `C${i}`,
      ratingInternational: 0,
      group: null,
      wamRatingBoost: 0,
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

describe("the groups as the director arranged them", () => {
  const byHand = [
    { groupName: "1", playerIds: ["p0", "p1", "p2", "p7"] },
    { groupName: "2", playerIds: ["p3", "p4", "p5", "p6"] },
  ];
  const tx = {
    round: { count: vi.fn() },
    player: { updateMany: vi.fn(), update: vi.fn() },
    tournament: { update: vi.fn() },
  };

  beforeEach(() => {
    tx.round.count.mockResolvedValue(0);
    mockTransaction.mockImplementation(async (run: (client: typeof tx) => Promise<unknown>) => run(tx));
  });

  it("stores groups, boosts and size, and nothing in the ratings", async () => {
    const res = await call({ method: "SEQUENTIAL", groups: byHand, boosts: { p7: 200 }, groupSize: 4 });
    expect(res.status).toBe(200);
    expect(tx.player.updateMany.mock.calls.map(([a]) => a.data)).toEqual([{ group: "1" }, { group: "2" }]);
    expect(tx.player.update.mock.calls).toEqual([[{ where: { id: "p7" }, data: { wamRatingBoost: 200 } }]]);
    expect(tx.tournament.update).toHaveBeenCalledWith({ where: { id: "T1" }, data: { rounds: 3, boardCount: 4 } });
    expect(JSON.stringify(mockAudit.mock.calls[0][0].meta)).not.toContain("200");
  });

  it.each([
    ["a player is missing", [byHand[0], { groupName: "2", playerIds: ["p3", "p4", "p5"] }]],
    ["a player is there twice", [byHand[0], { groupName: "2", playerIds: ["p0", "p4", "p5", "p6"] }]],
    ["two groups share a name", [byHand[0], { ...byHand[1], groupName: "1" }]],
  ])("409 and no write when %s", async (_why, groups) => {
    const res = await call({ method: "SEQUENTIAL", groups });
    expect(res.status).toBe(409);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("409 when the schedule was made meanwhile", async () => {
    tx.round.count.mockResolvedValue(1);
    const res = await call({ method: "SEQUENTIAL", groups: byHand });
    expect(res.status).toBe(409);
    expect(tx.player.updateMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/tournaments/[id]/wam-groups", () => {
  it("gives the directors size, boosts and groups", async () => {
    const res = (await GET({} as Request, { params: Promise.resolve({ id: "T1" }) })) as unknown as MockResponse;
    expect(requireTournamentAccess).toHaveBeenCalled();
    expect(res.body.groupSize).toBe(4);
    expect((res.body.players as unknown[])[0]).toMatchObject({ id: "p0", boost: 0, group: null });
  });
});
