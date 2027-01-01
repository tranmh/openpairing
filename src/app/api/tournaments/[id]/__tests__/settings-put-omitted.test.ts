/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Settings PUT, follow-up F-A6 of Altbach FINDING-08: an omitted field keeps
 * its stored value, an explicit null / "" clears it. A PUT without `eventId`
 * once detached the tournament from its event, one without the descriptions
 * cleared them, one without `visibility` published a draft.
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
    isTestCopy: false,
    testCopyOfId: null,
    publicSlug: "open-2026",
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

describe("PUT /api/tournaments/[id] — omitted keeps, explicit clears (F-A6)", () => {
  const written = () => mockUpdate.mock.calls[0][0].data as Record<string, unknown>;

  test("a body without eventId, descriptions, dates, e-mail, visibility: none of them written", async () => {
    mockFindUnique.mockResolvedValue(current({ eventId: "ev1" }) as never);
    const res = await callPut(body);
    expect(res.status).toBe(200);
    for (const key of ["eventId", "descriptionDe", "descriptionEn", "dateFrom", "dateTo", "registrationDeadline", "email", "visibility", "fideRatingType", "publicSlug"]) {
      expect(written(), key).not.toHaveProperty(key);
    }
    expect(written()).toMatchObject({ name: "Open (Test)", rounds: 5 });
  });

  test("eventId: null detaches, empty descriptions clear — on purpose", async () => {
    mockFindUnique.mockResolvedValue(current({ eventId: "ev1" }) as never);
    const res = await callPut({ ...body, eventId: null, descriptionDe: "", descriptionEn: null });
    expect(res.status).toBe(200);
    expect(written()).toMatchObject({ eventId: null, descriptionDe: null, descriptionEn: null });
  });

  test("a sent eventId attaches", async () => {
    mockFindUnique.mockResolvedValue(current() as never);
    await callPut({ ...body, eventId: "ev2", visibility: "DRAFT" });
    expect(written()).toMatchObject({ eventId: "ev2", visibility: "DRAFT" });
  });
});

describe("PUT /api/tournaments/[id] — a partial body is validated as the merged record (F-B11)", () => {
  const written = () => mockUpdate.mock.calls[0][0].data as Record<string, unknown>;
  const stored = (overrides: Record<string, unknown> = {}) =>
    current({ ...body, rrMode: "simultaneous", rrHostPlayerId: null, clubProtection: false, ...overrides });

  test("{ rrHostPlayerId } alone saves the simultaneous round-robin host", async () => {
    mockFindUnique.mockResolvedValue(stored({ type: "ROUND_ROBIN" }) as never);
    const res = await callPut({ rrHostPlayerId: "p3" });
    expect(res.status).toBe(200);
    expect(written()).toEqual({ rrHostPlayerId: "p3" });
  });

  test("a threshold alone is valid when the stored row has club protection on", async () => {
    mockFindUnique.mockResolvedValue(stored({ clubProtection: true }) as never);
    const res = await callPut({ clubProtectionUntilRound: 3 });
    expect(res.status).toBe(200);
    expect(written()).toEqual({ clubProtectionUntilRound: 3 });
  });

  test("turning club protection off alone is refused while a stored threshold stays", async () => {
    mockFindUnique.mockResolvedValue(stored({ clubProtection: true, clubProtectionUntilRound: 3 }) as never);
    const res = await callPut({ clubProtection: false });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      expect.objectContaining({ path: ["clubProtectionUntilRound"] }),
    ]);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("a sent field is still validated on its own (empty name)", async () => {
    mockFindUnique.mockResolvedValue(stored() as never);
    const res = await callPut({ name: "" });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ path: ["name"] })]);
  });

  test("a full body answers the same issues as before", async () => {
    mockFindUnique.mockResolvedValue(stored() as never);
    const res = await callPut({ ...body, rounds: 0, clubProtectionMinScore: 2 });
    expect(res.status).toBe(400);
    const paths = (res.body.details as { path: string[] }[]).map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["rounds"]));
  });

  test("a stored value an old rule never checked does not block an unrelated change", async () => {
    // A team round robin stored as Scheveningen before FINDING-18 refused it.
    mockFindUnique.mockResolvedValue(stored({ type: "RR_TEAM", rrMode: "scheveningen", boardCount: 4 }) as never);
    const res = await callPut({ remarks: "Hall B" });
    expect(res.status).toBe(200);
    expect(written()).toEqual({ remarks: "Hall B" });
  });

  test("but the same stored value is refused when the body sends it", async () => {
    mockFindUnique.mockResolvedValue(stored({ type: "RR_TEAM", rrMode: "scheveningen", boardCount: 4 }) as never);
    const res = await callPut({ rrMode: "scheveningen" });
    expect(res.status).toBe(400);
  });
});
