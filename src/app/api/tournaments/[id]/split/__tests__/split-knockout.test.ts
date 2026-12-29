/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach, type Mock } from "vitest";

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
  requireConfigPermission: vi.fn(async () => null),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/slug", () => ({
  deriveSlug: vi.fn(() => null),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    player: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    roundSchedule: { createMany: vi.fn() },
    reportLayout: { createMany: vi.fn() },
    prizeConfig: { createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockFindUnique = vi.mocked(db.tournament.findUnique);
const mockCreate = vi.mocked(db.tournament.create) as unknown as Mock;
const mockTx = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const groupedPlayers = [
  {
    id: "p1",
    name: "Alice",
    title: null,
    ratingNational: 1500,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group: "A",
    type: null,
    startingRank: 1,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: null,
    publicRemark: "Arrives in round 2",
    staffRemark: "Pays on site",
    active: true,
  },
  {
    id: "p2",
    name: "Bob",
    title: null,
    ratingNational: 1400,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group: "B",
    type: null,
    startingRank: 2,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: null,
    active: true,
  },
];

const baseSource = {
  id: "src-1",
  name: "Spring Cup",
  type: "KNOCKOUT" as const,
  status: "SETUP",
  remarks: null,
  organizer: null,
  website: null,
  email: null,
  timeControl: null,
  timeControlType: null,
  director: null,
  chiefArbiter: null,
  chiefArbiterFideId: null,
  deputyChiefArbiter: null,
  arbiters: null,
  federation: null,
  location: null,
  rounds: 3,
  boardCount: 1,
  dateFrom: null,
  dateTo: null,
  cutoffDate: null,
  ageGroups: null,
  ratingMinForRtg0: null,
  sortingDisplay: null,
  colorForHome: null,
  allBoardsSameColor: null,
  pairingsAccordingTo: null,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  matchPointsForBye: null,
  replays: null,
  rrSortOrder: null,
  rrMode: null,
  sortStartRankAuto: true,
  checkBoardOrder: true,
  manualPairingAlways: false,
  enterResultsExcluded: false,
  accelerationType: null,
  initialColor: null,
  clubProtection: null,
  prizeCurrency: null,
  prizeSplitMethod: null,
  publicSlug: "spring-cup",
  // KO config (the regression we're guarding):
  koBracketFormat: "DOUBLE_ELIMINATION" as const,
  koGrandFinalMode: "BRACKET_RESET" as const,
  koGamesPerMatch: 2,
  koSeedingMethod: "BY_RATING" as const,
  koThirdPlaceMatch: true,
  // Relations:
  players: groupedPlayers,
  tiebreakConfigs: [],
  categoryConfigs: [],
  reportLayouts: [],
  roundSchedules: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockFindUnique.mockResolvedValue(baseSource as never);
  let nextId = 0;
  mockCreate.mockImplementation(async () => ({ id: `new-${++nextId}` }) as never);
  mockTx.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      tournament: { create: mockCreate },
      player: db.player,
      tiebreakConfig: db.tiebreakConfig,
      roundSchedule: db.roundSchedule,
      reportLayout: db.reportLayout,
      prizeConfig: db.prizeConfig,
      tournamentAuditEvent: { create: vi.fn() },
    });
  });
});

const params = Promise.resolve({ id: "src-1" });

function makeRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

describe("POST /api/tournaments/[id]/split — KO config", () => {
  test("each split tournament gets KO config from source", async () => {
    const { POST } = await import("../route");
    const res = (await POST(makeRequest({ splitBy: "group" }), { params })) as { status: number };
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    for (const call of mockCreate.mock.calls) {
      expect(call[0].data).toMatchObject({
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: "BRACKET_RESET",
        koGamesPerMatch: 2,
        koSeedingMethod: "BY_RATING",
        koThirdPlaceMatch: true,
      });
    }
  });
});

describe("POST /api/tournaments/[id]/split — player remarks", () => {
  test("both remarks travel with the player into its group's tournament", async () => {
    const { POST } = await import("../route");
    await POST(makeRequest({ splitBy: "group" }), { params });
    const created = vi.mocked(db.player.create).mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    const alice = created.find((d) => d.name === "Alice");
    expect(alice).toMatchObject({ publicRemark: "Arrives in round 2", staffRemark: "Pays on site" });
  });
});
