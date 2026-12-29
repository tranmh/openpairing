/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * A late team (docs/plans/arbiter-flexibility.md, Phase 4): POST teams with
 * `missedRounds` and GET / PUT …/teams/[teamId]/missed-rounds.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { aggregate: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b1") }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  applyTeamMissedRounds: vi.fn(),
  // The first statement of the transaction (src/lib/late-entry/apply.ts); the rounds lock is a no-op here.
  lockMissedRounds: vi.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { applyTeamMissedRounds } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
];
function ctx(system: LateEntryContext["system"]): LateEntryContext {
  return {
    system,
    situation: lateEntrySituation({ entity: "team", system, rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
  };
}

type Res = { body: Record<string, unknown>; status: number };
async function postTeam(body: unknown): Promise<Res> {
  const { POST } = await import("../route");
  return POST({ json: () => Promise.resolve(body) } as Request, { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<Res>;
}
const teamParams = Promise.resolve({ id: "t1", teamId: "T" });
async function getMissed(): Promise<Res> {
  const { GET } = await import("../[teamId]/missed-rounds/route");
  return GET({} as Request, { params: teamParams }) as unknown as Promise<Res>;
}
async function putMissed(body: unknown): Promise<Res> {
  const { PUT } = await import("../[teamId]/missed-rounds/route");
  return PUT({ json: () => Promise.resolve(body) } as Request, { params: teamParams }) as unknown as Promise<Res>;
}

// The next rank is read in the transaction under the Tournament row (F-A1).
const tx = {
  $queryRaw: vi.fn(async () => [{ type: "SWISS_TEAM" }]),
  team: { create: vi.mocked(db.team.create), aggregate: vi.mocked(db.team.aggregate) },
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({ access: "FULL" } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "t1", type: "SWISS_TEAM", boardCount: 4, pointsForBye: 1 } as never);
  vi.mocked(db.team.aggregate).mockResolvedValue({ _max: { startingRank: 3 } } as never);
  vi.mocked(db.team.create).mockImplementation(((a: { data: Record<string, unknown> }) => Promise.resolve({ id: "T", ...a.data })) as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS_TEAM"));
  vi.mocked(applyTeamMissedRounds).mockImplementation(async (_tx, { changes }) =>
    changes.map((c) => ({ roundNumber: c.roundNumber, before: null, after: c.result === "BYE" ? "BYE" : null })),
  );
  vi.mocked(db.team.findUnique).mockResolvedValue({
    id: "T",
    name: "Late Knights",
    members: [{ boardNumber: 1, player: { id: "a", active: true } }],
  } as never);
  vi.mocked(db.teamPairing.findMany).mockResolvedValue([
    { awayTeamId: null, round: { roundNumber: 1 } },
  ] as never);
});

describe("POST teams — a late team", () => {
  test("F-A1: the next starting rank is read in the transaction, under the Tournament row", async () => {
    const res = await postTeam({ name: "Late Knights" });
    expect(res.status).toBe(201);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(db.team.aggregate).mock.invocationCallOrder[0]);
    expect(vi.mocked(db.team.create).mock.calls[0][0]).toMatchObject({ data: { startingRank: 4 } });
  });

  test("Swiss team: team byes in the same transaction; the stored result is named", async () => {
    const res = await postTeam({
      name: "Late Knights",
      missedRounds: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(res.status).toBe(201);
    expect(applyTeamMissedRounds).toHaveBeenCalledWith(tx, {
      tournament: { id: "t1", boardCount: 4, pointsForBye: 1 },
      teamId: "T",
      lineup: [],
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(vi.mocked(db.team.create).mock.calls[0]![0]).not.toHaveProperty("data.missedRounds");
    expect(res.body.missedRounds).toEqual([
      { roundNumber: 1, before: null, after: "BYE" },
      { roundNumber: 2, before: null, after: null },
    ]);
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({ type: "TEAM_ADDED", meta: { lateEntry: true } });
  });

  test("a half-point bye for a team: 400", async () => {
    const res = await postTeam({ name: "X", missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("tournamentApi.missedRoundHalfByeTeam");
  });

  test.each(["RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: added, the not-paired notice", async (system) => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "t1", type: system, boardCount: 4, pointsForBye: 1 } as never);
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx(system));
    const res = await postTeam({ name: "Late" });
    expect(res.status).toBe(201);
    expect(res.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
  });

  test("before round 1: plain create, no late-entry fields", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      ...ctx("SWISS_TEAM"),
      situation: { kind: "before-start", completedRounds: [], openRound: null },
    });
    const res = await postTeam({ name: "Early" });
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("notice");
  });
});

describe("…/teams/[teamId]/missed-rounds", () => {
  test("GET: the completed rounds, a bye or nothing", async () => {
    const res = await getMissed();
    expect(res.body).toEqual({
      kind: "team-byes",
      editable: true,
      allowedResults: ["ZERO_POINT_BYE", "BYE"],
      rounds: [
        { roundNumber: 1, result: "BYE", hasGame: false },
        { roundNumber: 2, result: null, hasGame: false },
      ],
    });
  });

  test("PUT: the team's lineup feeds the board bye rows; audited", async () => {
    const res = await putMissed({ missedRounds: [{ roundNumber: 2, result: "BYE" }] });
    expect(res.status).toBe(200);
    expect(vi.mocked(applyTeamMissedRounds).mock.calls[0]![1]).toMatchObject({
      teamId: "T",
      lineup: [{ playerId: "a", boardNumber: 1, active: true }],
    });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({ type: "TEAM_UPDATED" });
  });

  test("PUT on a round where the team played: 400", async () => {
    vi.mocked(db.teamPairing.findMany).mockResolvedValue([{ awayTeamId: "U", round: { roundNumber: 2 } }] as never);
    const res = await putMissed({ missedRounds: [{ roundNumber: 2, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("tournamentApi.missedRoundHasGame");
  });
});
