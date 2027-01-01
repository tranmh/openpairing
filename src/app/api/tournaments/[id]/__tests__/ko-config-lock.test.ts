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
  requireConfigPermission: vi.fn().mockResolvedValue(null),
  requireOwnerPermission: vi.fn().mockResolvedValue(null),
  assertEventAttachable: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    round: {
      count: vi.fn(),
      // readSettingsRoundFacts: the count and latest round number of the
      // rounds that count, answered from the count / findFirst mocks.
      async aggregate(this: { count: () => Promise<number>; findFirst?: () => Promise<{ roundNumber: number } | null> }) {
        const count = (await this.count()) ?? 0;
        const latest = this.findFirst ? await this.findFirst() : null;
        return { _count: { _all: count }, _max: { roundNumber: latest?.roundNumber ?? (count > 0 ? count : null) } };
      },
    },
    player: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/audit/fields/tournament", () => ({
  AUDIT_TOURNAMENT_FIELDS: { id: true, name: true },
}));

vi.mock("@/lib/pairing/converter", () => ({
  getPlayerRating: vi.fn(() => 0),
}));

vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: vi.fn((v: Record<string, unknown>) => v),
  toTournamentUpdateData: vi.fn((v: Record<string, unknown>) => v),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

const params = Promise.resolve({ id: "t1" });

const baseValidBody = {
  name: "KO Tournament",
  type: "KNOCKOUT" as const,
  timeControlType: "STANDARD" as const,
  rounds: 2,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  koBracketFormat: "SINGLE_ELIMINATION" as const,
  koGamesPerMatch: 5,
  koSeedingMethod: "BY_RATING" as const,
  koThirdPlaceMatch: false,
  koTiebreakPolicy: "FIDE_FULL" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      tournamentFollowUp: { findMany: async () => [] },
      // The settings transaction re-counts the rounds (same answer as before it).
      round: db.round,
      tournament: {
        findUniqueOrThrow: async () => ({ id: "t1" }),
        findUnique: vi.fn().mockResolvedValue({ id: "t1" }),
        update: mockTournamentUpdate,
      },
    });
  });
  mockTournamentUpdate.mockResolvedValue({ id: "t1" } as never);
});

describe("PUT /api/tournaments/[id] — KO config lock after round 1", () => {
  async function callPut(body: unknown) {
    const { PUT } = await import("../route");
    return PUT(makeRequest(body), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  test("rejects koGamesPerMatch change after round 1 has been generated", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 1,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({ ...baseValidBody, koGamesPerMatch: 5 });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "knockoutConfigLockedAfterRound1" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("rejects koBracketFormat change after round 1 has been generated", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 5,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({
      ...baseValidBody,
      koBracketFormat: "DOUBLE_ELIMINATION",
    });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "knockoutConfigLockedAfterRound1" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("rejects koSeedingMethod change after round 1 has been generated", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 5,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({ ...baseValidBody, koSeedingMethod: "RANDOM" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "knockoutConfigLockedAfterRound1" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("allows koGamesPerMatch edit BEFORE any round is generated", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 1,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(0 as never);

    const res = await callPut({ ...baseValidBody, koGamesPerMatch: 5 });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("allows koTiebreakPolicy edit AFTER round 1 (affects future rounds only)", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 5,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({ ...baseValidBody, koTiebreakPolicy: "MANUAL" });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("allows koThirdPlaceMatch edit AFTER round 1", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT" as const,
      rounds: 2,
      koGamesPerMatch: 5,
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    } as never);
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({ ...baseValidBody, koThirdPlaceMatch: true });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("does not gate non-KO tournaments (SWISS) on KO field changes", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "SWISS" as const,
      rounds: 2,
      koGamesPerMatch: 1,
      koBracketFormat: null,
      koSeedingMethod: null,
    } as never);
    mockRoundCount.mockResolvedValue(2 as never);

    const swissBody = {
      ...baseValidBody,
      type: "SWISS" as const,
      koBracketFormat: undefined,
      koGamesPerMatch: undefined,
      koSeedingMethod: undefined,
      koThirdPlaceMatch: undefined,
      koTiebreakPolicy: undefined,
    };

    const res = await callPut(swissBody);

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });
});
