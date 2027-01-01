/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Settings PUT of a test copy (docs/plans/arbiter-flexibility.md, Phase 6).
 * A test copy stays DRAFT and outside events (the event hub is public):
 *  - asking for any other visibility answers TEST_COPY_NOT_PUBLIC (class ii,
 *    never overridable); a body without `visibility` (the schema default is
 *    PUBLISHED) keeps DRAFT;
 *  - attaching it to an event answers the same block;
 *  - `isTestCopy` / `testCopyOfId` are never written by the settings PUT.
 */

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
  requireConfigPermission: vi.fn().mockResolvedValue(null),
  requireOwnerPermission: vi.fn().mockResolvedValue(null),
  assertEventAttachable: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    round: {
      count: vi.fn(),
      findFirst: vi.fn(),
      // readSettingsRoundFacts: the count and latest round number of the
      // rounds that count, answered from the count / findFirst mocks.
      async aggregate(this: { count: () => Promise<number>; findFirst?: () => Promise<{ roundNumber: number } | null> }) {
        const count = (await this.count()) ?? 0;
        const latest = this.findFirst ? await this.findFirst() : null;
        return { _count: { _all: count }, _max: { roundNumber: latest?.roundNumber ?? (count > 0 ? count : null) } };
      },
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/audit/fields/tournament", () => ({
  AUDIT_TOURNAMENT_FIELDS: { id: true, name: true, type: true, rounds: true },
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn() }));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockFindUnique = vi.mocked(db.tournament.findUnique);
const mockUpdate = vi.mocked(db.tournament.update);
const mockTransaction = vi.mocked(db.$transaction);

const params = Promise.resolve({ id: "t1" });
const makeRequest = (body: unknown) =>
  ({ json: () => Promise.resolve(body), url: "https://test/api/tournaments/t1" }) as Request;

const body = {
  name: "Open (Test)",
  type: "SWISS" as const,
  timeControlType: "STANDARD" as const,
  rounds: 5,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

function current(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    type: "SWISS",
    rounds: 5,
    fideMode: "NONE",
    pairingAlgorithm: "DUTCH",
    pairingEngine: "BBP_PAIRINGS",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    eventId: null,
    isTestCopy: true,
    testCopyOfId: "orig-1",
    ...overrides,
  };
}

async function callPut(b: unknown) {
  const { PUT } = await import("../route");
  return PUT(makeRequest(b), { params }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    role: "ARBITER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
  vi.mocked(db.round.findFirst).mockResolvedValue(null as never);
  mockTransaction.mockImplementation(async (cb: unknown) =>
    (cb as (tx: unknown) => unknown)({
      tournamentFollowUp: { findMany: async () => [] },
      // The settings transaction re-counts the rounds (same answer as before it).
      round: db.round,
      tournament: { findUniqueOrThrow: async () => ({ id: "t1" }), findUnique: vi.fn().mockResolvedValue({ id: "t1", rounds: 5 }), update: mockUpdate, updateMany: vi.fn() },
      // A move between events locks the seasons (team leagues' division rule).
      $queryRaw: vi.fn(async () => []),
    }),
  );
  mockUpdate.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({
    id: "t1",
    rounds: 5,
    ...data,
  })) as never);
});

describe("PUT /api/tournaments/[id] — a test copy stays a private draft", () => {
  test("asking to publish answers 409 TEST_COPY_NOT_PUBLIC and writes nothing", async () => {
    mockFindUnique.mockResolvedValue(current() as never);
    const res = await callPut({ ...body, visibility: "PUBLISHED" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TEST_COPY_NOT_PUBLIC");
    expect((res.body.block as { overridable: boolean }).overridable).toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("a body without visibility keeps DRAFT (the schema default would publish)", async () => {
    mockFindUnique.mockResolvedValue(current() as never);
    const res = await callPut(body);
    expect(res.status).toBe(200);
    expect(mockUpdate.mock.calls[0][0].data).toMatchObject({ visibility: "DRAFT" });
  });

  test("isTestCopy / testCopyOfId in the body are never written", async () => {
    mockFindUnique.mockResolvedValue(current() as never);
    const res = await callPut({ ...body, visibility: "DRAFT", isTestCopy: false, testCopyOfId: null });
    expect(res.status).toBe(200);
    const data = mockUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("isTestCopy");
    expect(data).not.toHaveProperty("testCopyOfId");
  });

  test("attaching it to an event answers 409 TEST_COPY_NOT_PUBLIC", async () => {
    mockFindUnique.mockResolvedValue(current() as never);
    const res = await callPut({ ...body, visibility: "DRAFT", eventId: "ev1" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TEST_COPY_NOT_PUBLIC");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("a real tournament publishes as before", async () => {
    mockFindUnique.mockResolvedValue(current({ isTestCopy: false, testCopyOfId: null }) as never);
    const res = await callPut({ ...body, visibility: "PUBLISHED", eventId: "ev1" });
    expect(res.status).toBe(200);
    expect(mockUpdate.mock.calls[0][0].data).toMatchObject({ visibility: "PUBLISHED" });
  });
});
