/**
 * POST /copy `{ withRounds, test }` (docs/plans/arbiter-flexibility.md,
 * Phase 6): a test copy is DRAFT, flagged and linked to its original; rounds
 * travel only into a test copy.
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
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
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
  players: [{ id: "p1", name: "A", startingRank: 1, active: true }],
  teams: [],
  stages: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  reportLayouts: [],
  roundSchedules: [],
  forbiddenPairs: [{ player1Id: "p1", player2Id: "p2" }],
  prizeConfigs: [],
};

function txClient() {
  return {
    tournament: { create: tournamentCreate, update: tournamentUpdate },
    player: { create: playerCreate },
    team: { create: vi.fn(async () => ({ id: "nt" })) },
    teamMember: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    categoryConfig: { createMany: vi.fn() },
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

describe("POST /copy — options", () => {
  test("no body: the plain copy as before (not a test copy, no rounds)", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    const data = tournamentCreate.mock.calls[0][0].data;
    expect(data.isTestCopy).toBeUndefined();
    expect(data.testCopyOfId).toBeUndefined();
    expect(data.status).toBe("SETUP");
    expect(writeCopyRows).not.toHaveBeenCalled();
  });

  test("an invalid option answers 400 with the validation details", async () => {
    const res = await post({ test: "yes" });
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("rounds without test: the explained COPY_ROUNDS_NEEDS_TEST block, nothing written", async () => {
    const res = await post({ withRounds: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("COPY_ROUNDS_NEEDS_TEST");
    expect((res.body.block as { overridable: boolean }).overridable).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("test copy without rounds: DRAFT, flagged, linked to the original, no event", async () => {
    const res = await post({ test: true });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: "copy-1", isTestCopy: true });
    const data = tournamentCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      isTestCopy: true,
      testCopyOfId: "orig",
      visibility: "DRAFT",
      status: "SETUP",
      name: "Spring Open (Test)",
    });
    expect(data.eventId).toBeUndefined();
    expect(writeCopyRows).not.toHaveBeenCalled();
  });

  test("test copy with rounds: the state travels (status, bracket size, Chess960 position, host)", async () => {
    const res = await post({ test: true, withRounds: true });
    expect(res.status).toBe(201);
    const data = tournamentCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      isTestCopy: true,
      testCopyOfId: "orig",
      visibility: "DRAFT",
      status: "IN_PROGRESS",
      chess960Sp: 518,
      fideMode: "NONE",
    });
    expect(writeCopyRows).toHaveBeenCalledTimes(1);
    // The players come from the full copier, not the plain loop.
    expect(playerCreate).not.toHaveBeenCalled();
    expect(forbiddenPairCreateMany).toHaveBeenCalledWith({
      data: [{ tournamentId: "copy-1", player1Id: "c1", player2Id: "c2" }],
    });
    expect(tournamentUpdate).toHaveBeenCalledWith({ where: { id: "copy-1" }, data: { rrHostPlayerId: "c2" } });
  });

  test("the audit names the test copy on both tournaments", async () => {
    await post({ test: true, withRounds: true });
    const calls = vi.mocked(logAudit).mock.calls.map((c) => c[0] as { type: string; meta: Record<string, unknown> });
    expect(calls.find((c) => c.type === "TOURNAMENT_COPIED")?.meta).toMatchObject({
      newTournamentId: "copy-1",
      testCopy: true,
      withRounds: true,
    });
    expect(calls.find((c) => c.type === "TOURNAMENT_CREATED")?.meta).toMatchObject({
      copiedFrom: "orig",
      testCopy: true,
      withRounds: true,
    });
  });
});

describe("POST /copy — a league team's club and number (team leagues, review finding 11)", () => {
  const teamSource = {
    ...source,
    type: "RR_TEAM" as const,
    players: [],
    teams: [{ id: "tm1", name: "SV Wernau II", shortName: null, startingRank: 1, active: true, leagueClubId: "wernau", clubTeamNumber: 2, members: [] }],
  };

  test("a plain copy keeps the club but drops the number (one 'Club II' per season)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(teamSource as never);
    const tx = txClient();
    vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
    expect((await post()).status).toBe(201);
    expect((tx.team.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toMatchObject({
      leagueClubId: "wernau",
      clubTeamNumber: null,
    });
  });

  test("a test copy keeps both (it is in no season)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(teamSource as never);
    const tx = txClient();
    vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
    expect((await post({ test: true })).status).toBe(201);
    expect((tx.team.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toMatchObject({
      leagueClubId: "wernau",
      clubTeamNumber: 2,
    });
  });
});
