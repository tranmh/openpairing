/**
 * Arbiter cases: the category prizes (D6.3) on a duplicate and a test copy
 * (with and without rounds): every category travels with its prize amounts,
 * and the plain copy keeps the players' school grade a GRADE category reads.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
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
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns ?? ""}.${key}`),
}));

const loadCopySource = vi.fn();
const writeCopyRows = vi.fn();
vi.mock("@/lib/test-copy/copy-with-rounds", () => ({
  loadCopySource: (...a: unknown[]) => loadCopySource(...a),
  writeCopyRows: (...a: unknown[]) => writeCopyRows(...a),
}));

const tournamentCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "copy-1", ...data }));
const tournamentUpdate = vi.fn();
const playerCreate = vi.fn(async () => ({ id: "np" }));
const forbiddenPairCreateMany = vi.fn();
const categoryCreateMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { POST } from "../route";

const source = {
  id: "orig",
  name: "Spring Open",
  type: "SWISS" as const,
  status: "IN_PROGRESS" as const,
  visibility: "PUBLISHED" as const,
  publicSlug: "spring-open",
  rounds: 7,
  koTotalRounds: null,
  chess960Sp: 518,
  fideMode: "NONE" as const,
  fideModeRevokedAt: null,
  rrHostPlayerId: "p2",
  eventId: "ev1",
  isTestCopy: false,
  testCopyOfId: null,
  players: [{ id: "p1", name: "A", startingRank: 1, active: true, klassenstufe: "3b" }],
  teams: [],
  stages: [],
  tiebreakConfigs: [],
  categoryConfigs: [
    { id: "c1", tournamentId: "orig", type: "AGE", name: "U10", maxValue: 2017, minValue: null, priority: 1, genderFilter: null, prizeAmounts: [50, 30] },
    { id: "c2", tournamentId: "orig", type: "GRADE", name: "Kl 3-4", maxValue: 4, minValue: 3, priority: 2, genderFilter: null, prizeAmounts: [] },
  ],
  reportLayouts: [],
  roundSchedules: [],
  forbiddenPairs: [{ player1Id: "p1", player2Id: "p2" }],
  prizeConfigs: [],
};

function txClient() {
  return {
    tournament: { create: tournamentCreate, update: tournamentUpdate },
    player: { create: playerCreate },
    team: { create: vi.fn() },
    teamMember: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    categoryConfig: { createMany: categoryCreateMany },
    reportLayout: { createMany: vi.fn() },
    roundSchedule: { createMany: vi.fn() },
    forbiddenPair: { createMany: forbiddenPairCreateMany },
    prizeConfig: { createMany: vi.fn() },
    stage: { create: vi.fn() },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(source as never);
  loadCopySource.mockResolvedValue({ ...source, subgroups: [], roundsList: [] });
  writeCopyRows.mockResolvedValue({
    player: new Map([
      ["p1", "c1"],
      ["p2", "c2"],
    ]),
    team: new Map(),
  });
  vi.mocked(db.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) => cb(txClient())) as never);
});

type Res = { status: number; body: Record<string, unknown> };
const params = Promise.resolve({ id: "orig" });
const post = (body?: unknown) =>
  POST(
    new Request("http://x/api/tournaments/orig/copy", {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params },
  ) as unknown as Promise<Res>;

const expectedCategories = [
  { tournamentId: "copy-1", type: "AGE", name: "U10", maxValue: 2017, minValue: null, priority: 1, genderFilter: null, prizeAmounts: [50, 30] },
  { tournamentId: "copy-1", type: "GRADE", name: "Kl 3-4", maxValue: 4, minValue: 3, priority: 2, genderFilter: null, prizeAmounts: [] },
];

describe.each([
  ["duplicate", undefined],
  ["test copy", { test: true }],
  ["test copy with rounds", { test: true, withRounds: true }],
])("%s", (_label, body) => {
  test("every category is copied with its prize amounts", async () => {
    expect((await post(body)).status).toBe(201);
    expect(categoryCreateMany).toHaveBeenCalledWith({ data: expectedCategories });
  });
});

describe("the school grade", () => {
  test("a plain copy keeps the player's school grade", async () => {
    await post();
    expect(playerCreate.mock.calls[0]).toBeDefined();
    expect((playerCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toMatchObject({ klassenstufe: "3b" });
  });
  test("a test copy with rounds copies the players through the full copier", async () => {
    await post({ test: true, withRounds: true });
    expect(playerCreate).not.toHaveBeenCalled();
    expect(writeCopyRows).toHaveBeenCalledTimes(1);
  });
});
