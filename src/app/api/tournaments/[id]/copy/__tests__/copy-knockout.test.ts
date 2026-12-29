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
  requireConfigPermission: vi.fn(async () => null),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/slug", () => ({
  deriveSlug: vi.fn((slug: string | null, _suffix: string) => slug ? `${slug}-copy` : null),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const syncStageGroups = vi.fn();
vi.mock("@/lib/stages/groups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/groups")>()),
  syncStageGroups: (...a: unknown[]) => syncStageGroups(...a),
}));
const stageCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `new-${data.index}`, ...data }));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    player: { create: vi.fn() },
    team: { create: vi.fn() },
    teamMember: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    categoryConfig: { createMany: vi.fn() },
    reportLayout: { createMany: vi.fn() },
    roundSchedule: { createMany: vi.fn() },
    forbiddenPair: { createMany: vi.fn() },
    prizeConfig: { createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockFindUnique = vi.mocked(db.tournament.findUnique);
const mockCreate = vi.mocked(db.tournament.create);
const mockTx = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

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
  rrHostPlayerId: null,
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
  players: [],
  teams: [],
  stages: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  reportLayouts: [],
  roundSchedules: [],
  forbiddenPairs: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockFindUnique.mockResolvedValue(baseSource as never);
  mockCreate.mockResolvedValue({ id: "new-1" } as never);
  // $transaction passes the tx callback the same db mocks.
  mockTx.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      tournament: { create: mockCreate },
      player: db.player,
      team: db.team,
      teamMember: db.teamMember,
      tiebreakConfig: db.tiebreakConfig,
      categoryConfig: db.categoryConfig,
      reportLayout: db.reportLayout,
      roundSchedule: db.roundSchedule,
      forbiddenPair: db.forbiddenPair,
      prizeConfig: db.prizeConfig,
      tournamentAuditEvent: { create: vi.fn() },
      stage: { create: stageCreate },
    });
  });
});

const params = Promise.resolve({ id: "src-1" });

describe("POST /api/tournaments/[id]/copy — KO config", () => {
  test("propagates koBracketFormat, koGrandFinalMode, koGamesPerMatch, koSeedingMethod, koThirdPlaceMatch", async () => {
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://x"), { params })) as { status: number };
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const args = mockCreate.mock.calls[0][0];
    expect(args.data).toMatchObject({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGrandFinalMode: "BRACKET_RESET",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: true,
    });
  });
});

describe("POST /api/tournaments/[id]/copy — teams", () => {
  // docs/plans/arbiter-flexibility.md, Phase 2: a withdrawn team is copied withdrawn.
  test("copies Team.active", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseSource,
      type: "SWISS_TEAM",
      teams: [
        { id: "ta", name: "A", shortName: null, startingRank: 1, active: true, members: [] },
        { id: "tb", name: "B", shortName: null, startingRank: 2, active: false, members: [] },
      ],
    } as never);
    vi.mocked(db.team.create).mockImplementation((async (args: { data: { startingRank: number } }) => ({
      id: `new-team-${args.data.startingRank}`,
    })) as never);
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://x"), { params })) as { status: number };
    expect(res.status).toBe(201);
    const created = vi.mocked(db.team.create).mock.calls.map((c) => (c[0] as { data: { active?: boolean } }).data.active);
    expect(created).toEqual([true, false]);
  });
});

/**
 * Copying a multi-stage pipeline copies the stage names verbatim, so the
 * groups keep their source labels too (a German pipeline copied by an English
 * arbiter must not come out "Gruppenphase" with "Group A", "Group B"). Only a
 * group the source never had is named fresh, in the request's locale.
 */
describe("POST /api/tournaments/[id]/copy — stage group labels", () => {
  test("copies the source group labels; a missing one is named in the request locale", async () => {
    const { getTranslations } = await import("next-intl/server");
    const { bundleTranslator } = await import("@/test/bundle-translator");
    const en = (await import("../../../../../../../messages/en.json")).default;
    vi.mocked(getTranslations).mockImplementation((async (ns?: string) => {
      const t = bundleTranslator(en as Record<string, unknown>, ns);
      return (key: string, values?: Record<string, string>) => {
        try {
          return t(key, values);
        } catch {
          return key;
        }
      };
    }) as never);
    mockFindUnique.mockResolvedValue({
      ...baseSource,
      type: "ROUND_ROBIN",
      stages: [
        {
          id: "s0",
          index: 0,
          name: "Gruppenphase",
          pairingSystem: "ROUND_ROBIN",
          rounds: 3,
          isPlayoff: false,
          config: { pairingSystem: "ROUND_ROBIN", groupCount: 3 },
          transitionRule: { kind: "TOP_K_PER_GROUP", k: 1, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
          groups: [
            { id: "g0", index: 0, label: "Gruppe A" },
            { id: "g1", index: 1, label: "Gruppe B" },
          ],
        },
        {
          id: "s1",
          index: 1,
          name: "K.o.-Runde",
          pairingSystem: "KNOCKOUT",
          rounds: 2,
          isPlayoff: false,
          config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
          transitionRule: null,
          groups: [],
        },
      ],
    } as never);

    const { POST } = await import("../route");
    const res = (await POST(new Request("http://x"), { params })) as { status: number };
    expect(res.status).toBe(201);

    // The source query loads the groups (Prisma include) so their labels can be copied.
    expect(
      (mockFindUnique.mock.calls[0][0] as { include: { stages: unknown } }).include.stages,
    ).toMatchObject({ include: { groups: expect.anything() } });
    const first = syncStageGroups.mock.calls[0][1] as { groupLabel: (i: number) => string };
    expect([0, 1, 2].map((i) => first.groupLabel(i))).toEqual(["Gruppe A", "Gruppe B", "Group C"]);
    vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
  });
});
