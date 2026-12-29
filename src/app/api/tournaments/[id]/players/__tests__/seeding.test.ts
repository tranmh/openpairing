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
    tournament: { findUnique: vi.fn() },
    round: { findFirst: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}:${JSON.stringify(params)}`;
    return key;
  }),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockRoundFindFirst = vi.mocked(db.round.findFirst);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockPlayerUpdate = vi.mocked(db.player.update);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);
const mockLogAudit = vi.mocked(logAudit);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
  } as Request;
}

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockRoundFindFirst.mockResolvedValue(null as never);
  mockPlayerUpdate.mockResolvedValue({} as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The players lock answers the roster the pre-read returned; the round
      // re-check under it answers what the pre-check answered
      // (players-lock-order.test.ts pins the order and the refusals).
      $queryRaw: vi.fn(async () =>
        ((await mockPlayerFindMany.mock.results[0]?.value) as { id: string }[]).map((p) => ({ id: p.id })),
      ),
      round: { findFirst: mockRoundFindFirst },
      player: { update: mockPlayerUpdate },
      tournamentAuditEvent: { create: vi.fn() },
    });
  });
});

async function callPatch(body: unknown) {
  const { PATCH } = await import("../seeding/route");
  return PATCH(makeRequest(body), { params }) as Promise<{ body: unknown; status: number }>;
}

describe("PATCH /api/tournaments/[id]/players/seeding", () => {
  test("404 when tournament not found", async () => {
    mockTournament.mockResolvedValue(null as never);
    const res = await callPatch({ playerIds: ["a", "b"] });
    expect(res.status).toBe(404);
  });

  test("400 for non-knockout tournaments", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "SWISS",
      koSeedingMethod: "MANUAL",
    } as never);
    const res = await callPatch({ playerIds: ["a", "b"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("manualSeedingKnockoutOnly");
  });

  test("400 when koSeedingMethod is not MANUAL", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "BY_RATING",
    } as never);
    const res = await callPatch({ playerIds: ["a", "b"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("manualSeedingRequiresManualMode");
  });

  test("409 KO_SEEDING_AFTER_START once a non-PENDING round exists", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    mockRoundFindFirst.mockResolvedValue({ id: "r1" } as never);
    const res = await callPatch({ playerIds: ["a", "b"] });
    expect(res.status).toBe(409);
    // The explained block (docs/plans/arbiter-flexibility.md, Phase 4):
    // class ii, the bracket was drawn from the seeding; `error` as before.
    const body = res.body as {
      error: string;
      code: string;
      block: { code: string; overridable: boolean; ack: unknown; workarounds: { id: string; kind: string; href?: string }[] };
    };
    expect(body.error).toContain("manualSeedingAfterRoundsBlocked");
    expect(body.code).toBe("KO_SEEDING_AFTER_START");
    expect(body.block).toMatchObject({
      code: "KO_SEEDING_AFTER_START",
      overridable: false,
      ack: null,
      workarounds: [{ id: "openPairings", kind: "link", href: "/tournaments/t1/pairings" }],
    });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("400 on duplicate ids", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    mockPlayerFindMany.mockResolvedValue([] as never);
    const res = await callPatch({ playerIds: ["a", "a"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("manualSeedingDuplicateIds");
  });

  test("400 when ids are unknown to the tournament", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "real-1", startingRank: 1 },
      { id: "real-2", startingRank: 2 },
    ] as never);
    const res = await callPatch({ playerIds: ["ghost", "real-2"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("manualSeedingUnknownPlayer");
  });

  test("400 when payload is shorter than the player list", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "p1", startingRank: 1 },
      { id: "p2", startingRank: 2 },
      { id: "p3", startingRank: 3 },
    ] as never);
    const res = await callPatch({ playerIds: ["p1", "p2"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("manualSeedingMissingPlayers");
  });

  test("400 on payload validation failure (empty list)", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    const res = await callPatch({ playerIds: [] });
    expect(res.status).toBe(400);
  });

  test("happy path: KNOCKOUT_TEAM with MANUAL → applies new seeds and audits", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT_TEAM",
      koSeedingMethod: "MANUAL",
    } as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "p1", startingRank: 1 },
      { id: "p2", startingRank: 2 },
      { id: "p3", startingRank: 3 },
      { id: "p4", startingRank: 4 },
    ] as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "p4", name: "Four", startingRank: 1 },
      { id: "p3", name: "Three", startingRank: 2 },
      { id: "p2", name: "Two", startingRank: 3 },
      { id: "p1", name: "One", startingRank: 4 },
    ] as never);

    const res = await callPatch({ playerIds: ["p4", "p3", "p2", "p1"] });
    expect(res.status).toBe(200);
    // 4 parking-offset updates + 4 final updates = 8.
    expect(mockPlayerUpdate).toHaveBeenCalledTimes(8);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const auditCall = mockLogAudit.mock.calls[0][0] as {
      type: string;
      meta: Record<string, unknown>;
    };
    expect(auditCall.type).toBe("STARTING_RANK_REGENERATED");
    expect((auditCall.meta as { ranks: unknown[] }).ranks).toHaveLength(4);
  });

  test("happy path: no audit when nothing actually changed", async () => {
    mockTournament.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      koSeedingMethod: "MANUAL",
    } as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "p1", startingRank: 1 },
      { id: "p2", startingRank: 2 },
    ] as never);
    mockPlayerFindMany.mockResolvedValueOnce([
      { id: "p1", name: "One", startingRank: 1 },
      { id: "p2", name: "Two", startingRank: 2 },
    ] as never);
    const res = await callPatch({ playerIds: ["p1", "p2"] });
    expect(res.status).toBe(200);
    expect(mockLogAudit).not.toHaveBeenCalled();
  });
});
