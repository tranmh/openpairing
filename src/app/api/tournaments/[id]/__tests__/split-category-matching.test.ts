/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * RISK-025 (fixed with altbach-day FINDING-12): POST /split with
 * splitBy: "category" used to hand-roll the category matching (an AGE in
 * years compared with a birth-year threshold, no AGE_MIN branch, RATING
 * without its lower bound), so a youth+senior tournament collapsed into the
 * first AGE category and the split answered 400 splitWouldYieldOneGroup.
 * The route now groups with splitPlayersByCategory
 * (src/lib/category/split.ts), which uses the canonical predicate of the
 * standings (src/lib/category/predicate.ts).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

const txMock = {
  tournament: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: `new:${data.name}`,
      ...data,
    })),
  },
  player: { create: vi.fn(async () => ({ id: "np" })) },
  tiebreakConfig: { createMany: vi.fn() },
  roundSchedule: { createMany: vi.fn() },
  reportLayout: { createMany: vi.fn() },
  prizeConfig: { createMany: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body?: unknown };

function makePlayer(rank: number, name: string, birthYear: number) {
  return {
    id: `p${rank}`,
    name,
    title: null,
    ratingNational: 1500,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: new Date(`${birthYear}-06-15`),
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group: null,
    type: null,
    startingRank: rank,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: null,
    active: true,
  };
}

// U10 = born 2016 or later; Senioren = born 1966 or earlier (canonical
// semantics per src/lib/category/predicate.ts; the schema validates AGE /
// AGE_MIN maxValue as a birth year 1920..currentYear).
const SOURCE = {
  id: "t1",
  createdById: "owner-id",
  name: "Vereinsopen",
  type: "SWISS",
  publicSlug: "vereinsopen",
  players: [
    makePlayer(1, "Kid", 2018), // U10
    makePlayer(2, "Adult", 1990), // neither → Other
    makePlayer(3, "Senior", 1960), // Senioren (AGE_MIN)
  ],
  tiebreakConfigs: [],
  categoryConfigs: [
    { id: "c1", name: "U10", type: "AGE", maxValue: 2016, minValue: null, priority: 1, genderFilter: null },
    { id: "c2", name: "Senioren", type: "AGE_MIN", maxValue: 1966, minValue: null, priority: 2, genderFilter: null },
  ],
  roundSchedules: [],
  reportLayouts: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    user: { id: "owner-id", role: "ARBITER", email: "o@x", name: "O" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id: "owner-id",
    role: "ARBITER",
    email: "o@x",
    name: "O",
  } as never);
  mockTournamentFindUnique.mockResolvedValue(SOURCE as never);
  mockTransaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (tx: unknown) => unknown)(txMock);
    return arg;
  });
});

const idParams = Promise.resolve({ id: "t1" });

async function splitByCategory(): Promise<MockResponse> {
  const { POST } = await import("../split/route");
  return (await POST(
    {
      url: "http://localhost/api/tournaments/t1/split",
      json: () => Promise.resolve({ splitBy: "category" }),
    } as unknown as Request,
    { params: idParams },
  )) as MockResponse;
}

function createdChildNames(): string[] {
  return txMock.tournament.create.mock.calls.map(
    (c) => (c[0] as { data: { name: string } }).data.name,
  );
}

describe("POST /split splitBy=category follows src/lib/category semantics (RISK-025)", () => {
  it(
    "splits a youth+senior tournament into U10 / Senioren / Other per the canonical predicate",
    async () => {
      const res = await splitByCategory();
      expect(res.status).toBe(201);
      expect(createdChildNames().sort()).toEqual([
        "Vereinsopen — Other",
        "Vereinsopen — Senioren",
        "Vereinsopen — U10",
      ]);
    },
  );

  it("AGE_MIN players reach their category instead of falling through", async () => {
    const res = await splitByCategory();
    expect(res.status).toBe(201);
    const seniorChild = txMock.tournament.create.mock.calls.find(
      (c) => (c[0] as { data: { name: string } }).data.name === "Vereinsopen — Senioren",
    );
    expect(seniorChild).toBeDefined();
  });
});
