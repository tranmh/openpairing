/// <reference types="vitest/globals" />
// FIDE-mode transitions + hard lock on the settings PUT
// (docs/plans/fide-endorsement.md, Workstream A).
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
      findFirst: vi.fn(),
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
    stage: { findMany: vi.fn() },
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
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

vi.mock("@/lib/audit/fields/tournament", () => ({
  AUDIT_TOURNAMENT_FIELDS: { id: true, name: true },
}));

vi.mock("@/lib/pairing/converter", () => ({
  getPlayerRating: vi.fn(() => 0),
}));

vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: vi.fn((v: Record<string, unknown>) => ({ ...v })),
  toTournamentUpdateData: vi.fn((v: Record<string, unknown>) => ({ ...v })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);
const mockLogAudit = vi.mocked(logAudit);
const mockStageFindMany = vi.mocked(db.stage.findMany);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

const params = Promise.resolve({ id: "t1" });

const baseValidBody = {
  name: "Swiss Open",
  type: "SWISS" as const,
  timeControlType: "STANDARD" as const,
  rounds: 7,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

function mockCurrent(overrides: Record<string, unknown> = {}) {
  mockTournamentFindUnique.mockResolvedValue({
    id: "t1",
    type: "SWISS" as const,
    rounds: 7,
    fideMode: "NONE" as const,
    pairingAlgorithm: "DUTCH" as const,
    pairingEngine: "BBP_PAIRINGS" as const,
    ...overrides,
  } as never);
}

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
  mockRoundCount.mockResolvedValue(0 as never);
  mockStageFindMany.mockResolvedValue([{ name: "Main", pairingSystem: "SWISS" }] as never);
});

async function callPut(body: unknown) {
  const { PUT } = await import("../route");
  return PUT(makeRequest(body), { params }) as Promise<{
    body: { error?: string; code?: string };
    status: number;
  }>;
}

describe("PUT /api/tournaments/[id] — FIDE mode enable rules", () => {
  test("enables NONE → ACTIVE for SWISS + Dutch + no rounds, and writes FIDE_MODE_ENABLED", async () => {
    mockCurrent();
    mockRoundCount.mockResolvedValue(0 as never);

    const res = await callPut({ ...baseValidBody, fideMode: "ACTIVE" });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "FIDE_MODE_ENABLED",
      ),
    ).toBe(true);
  });

  // Final review, finding 4(a): SWISS → KNOCKOUT built while FIDE mode was
  // NONE, then FIDE mode switched on in the settings.
  test("rejects enabling when a stage pairs another system than Swiss, naming the stage", async () => {
    mockCurrent();
    mockStageFindMany.mockResolvedValue([
      { name: "Vorrunde", pairingSystem: "SWISS" },
      { name: "Finale", pairingSystem: "KNOCKOUT" },
    ] as never);

    const res = await callPut({ ...baseValidBody, fideMode: "ACTIVE" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeNonSwissStage" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("rejects enabling once a round has been generated", async () => {
    mockCurrent();
    mockRoundCount.mockResolvedValue(1 as never);

    const res = await callPut({ ...baseValidBody, fideMode: "ACTIVE" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeEnableRequirements" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("rejects enabling with the Burstein algorithm (Dutch engines only)", async () => {
    mockCurrent();

    const res = await callPut({
      ...baseValidBody,
      pairingAlgorithm: "BURSTEIN",
      fideMode: "ACTIVE",
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeEnableRequirements" });
  });

  test("rejects enabling together with Vereinsschutz in the same payload", async () => {
    mockCurrent();

    const res = await callPut({
      ...baseValidBody,
      clubProtection: true,
      fideMode: "ACTIVE",
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeEnableRequirements" });
  });

  test("rejects enabling together with STANDARD acceleration in the same payload", async () => {
    mockCurrent();

    const res = await callPut({
      ...baseValidBody,
      accelerationType: "STANDARD",
      fideMode: "ACTIVE",
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeEnableRequirements" });
  });
});

describe("PUT /api/tournaments/[id] — FIDE mode irreversibility", () => {
  test("ACTIVE → NONE is not allowed (disable is impossible, only break-glass revokes)", async () => {
    mockCurrent({ fideMode: "ACTIVE" });

    const res = await callPut({ ...baseValidBody, fideMode: "NONE" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeCannotDisable" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("REVOKED → ACTIVE is never allowed", async () => {
    mockCurrent({ fideMode: "REVOKED" });

    const res = await callPut({ ...baseValidBody, fideMode: "ACTIVE" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeRevokedPermanent" });
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });

  test("REVOKED cannot be set directly via the settings form", async () => {
    mockCurrent({ fideMode: "ACTIVE" });

    const res = await callPut({ ...baseValidBody, fideMode: "REVOKED" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "fideModeRevokedPermanent" });
  });

  test("REVOKED round-trips unchanged (edit form resend)", async () => {
    mockCurrent({ fideMode: "REVOKED" });

    const res = await callPut({ ...baseValidBody, fideMode: "REVOKED" });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });
});

describe("PUT /api/tournaments/[id] — FIDE mode hard lock on settings", () => {
  test.each([
    ["clubProtection", { clubProtection: true, clubProtectionUntilRound: 3 }],
    ["accelerationType STANDARD", { accelerationType: "STANDARD" }],
    ["pairingAlgorithm change", { pairingAlgorithm: "BURSTEIN" }],
    ["pairingEngine change", { pairingEngine: "JAVAFO" }],
  ] as const)(
    "blocks %s while ACTIVE with 409 + FIDE_MODE_LOCKED",
    async (_label, patch) => {
      mockCurrent({ fideMode: "ACTIVE" });

      const res = await callPut({ ...baseValidBody, fideMode: "ACTIVE", ...patch });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        error: "fideModeActionBlocked",
        code: "FIDE_MODE_LOCKED",
      });
      expect(mockTournamentUpdate).not.toHaveBeenCalled();
    },
  );

  test("breakGlass: true proceeds, revokes FIDE mode and writes FIDE_MODE_REVOKED", async () => {
    mockCurrent({ fideMode: "ACTIVE" });

    const res = await callPut({
      ...baseValidBody,
      fideMode: "ACTIVE",
      clubProtection: true,
      breakGlass: true,
    });

    expect(res.status).toBe(200);
    // Settings write must not resurrect the form's ACTIVE value…
    const settingsCall = mockTournamentUpdate.mock.calls.find(
      ([args]) =>
        (args as { data: Record<string, unknown> }).data.clubProtection === true,
    );
    expect(settingsCall).toBeDefined();
    expect(
      (settingsCall![0] as { data: Record<string, unknown> }).data.fideMode,
    ).toBeUndefined();
    // …and the revoke owns the fideMode write.
    const revokeCall = mockTournamentUpdate.mock.calls.find(
      ([args]) =>
        (args as { data: Record<string, unknown> }).data.fideMode === "REVOKED",
    );
    expect(revokeCall).toBeDefined();
    expect(
      (revokeCall![0] as { data: { fideModeRevokedAt: unknown } }).data
        .fideModeRevokedAt,
    ).toBeInstanceOf(Date);
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
      ),
    ).toBe(true);
  });

  test("does not gate the same changes when fideMode is NONE", async () => {
    mockCurrent({ fideMode: "NONE" });

    const res = await callPut({
      ...baseValidBody,
      clubProtection: true,
      accelerationType: "STANDARD",
      pairingAlgorithm: "BURSTEIN",
    });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
  });

  test("allows unrelated settings edits while ACTIVE (results/organization stay editable)", async () => {
    mockCurrent({ fideMode: "ACTIVE" });

    const res = await callPut({
      ...baseValidBody,
      fideMode: "ACTIVE",
      organizer: "New Organizer",
    });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).toHaveBeenCalled();
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
      ),
    ).toBe(false);
  });
});
