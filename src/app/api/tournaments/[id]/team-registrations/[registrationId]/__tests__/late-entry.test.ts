/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Approving a team registration after the start
 * (docs/plans/arbiter-flexibility.md, Phase 4), like `POST …/teams`: Swiss
 * team — the missed rounds as team byes (BYE / ZERO_POINT_BYE only) in the
 * approval's transaction, the new roster seated on the bye boards; a team
 * round robin / knockout answers the not-paired notice.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    teamRegistration: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    team: { aggregate: vi.fn() },
    player: { aggregate: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ kind: "USER", id: "u1" })) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock("@/lib/email-templates", () => ({
  registrationApprovedEmail: vi.fn(async () => "<html/>"),
  registrationRejectedEmail: vi.fn(async () => "<html/>"),
}));
vi.mock("@/lib/url/server-base-url", () => ({ getServerBaseUrl: vi.fn(() => "https://example.test") }));
vi.mock("@/lib/registration/approve-team", () => ({
  parseTeamRegistrationData: vi.fn((_id: string, data: unknown) => data),
  approveTeamRegistration: vi.fn(),
}));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  applyTeamMissedRounds: vi.fn(),
  // The first statement of the transaction (src/lib/late-entry/apply.ts); the rounds lock is a no-op here.
  lockMissedRounds: vi.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { approveTeamRegistration } from "@/lib/registration/approve-team";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { applyTeamMissedRounds, LateEntryConflict } from "@/lib/late-entry/apply";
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

// The next ranks are read in the transaction under the Tournament row (F-A1).
const tx = {
  marker: "tx",
  $queryRaw: vi.fn(async () => [{ type: "SWISS_TEAM" }]),
  team: { aggregate: (a: never) => db.team.aggregate(a) },
  player: { aggregate: (a: never) => db.player.aggregate(a) },
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(db.teamRegistration.findUnique).mockResolvedValue({
    id: "treg-1",
    tournamentId: "t1",
    status: "PENDING",
    email: "captain@example.com",
    teamData: { name: "Late Knights", players: [{ name: "A" }, { name: "B" }] },
  } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({
    id: "t1",
    name: "Team Open",
    publicSlug: "team-open",
    defaultFeeStatus: "UNPAID",
    boardCount: 4,
    pointsForBye: 1,
  } as never);
  vi.mocked(db.team.aggregate).mockResolvedValue({ _max: { startingRank: 3 } } as never);
  vi.mocked(db.player.aggregate).mockResolvedValue({ _max: { startingRank: 12 } } as never);
  vi.mocked(db.round.count).mockResolvedValue(2 as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(approveTeamRegistration).mockResolvedValue({ teamId: "T", teamName: "Late Knights", playerIds: ["pa", "pb"] });
  vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS_TEAM"));
  vi.mocked(applyTeamMissedRounds).mockImplementation(async (_tx, { changes }) =>
    changes.map((c) => ({ roundNumber: c.roundNumber, before: null, after: c.result === "BYE" ? "BYE" : null })),
  );
});

type Res = { body: Record<string, unknown>; status: number };
async function review(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", registrationId: "treg-1" }),
  }) as unknown as Promise<Res>;
}

describe("approving a late team registration", () => {
  test("F-A1: the next team and player ranks are read in the transaction, under the Tournament row", async () => {
    await review({ status: "APPROVED" });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(db.team.aggregate).mock.invocationCallOrder[0]);
    expect(vi.mocked(approveTeamRegistration).mock.calls[0][3]).toMatchObject({ nextTeamRank: 4, nextPlayerRank: 13 });
  });

  test("Swiss team: team byes in the approval's transaction, the roster on the bye boards; audited; answered", async () => {
    const missedRounds = [
      { roundNumber: 1, result: "BYE" },
      { roundNumber: 2, result: "ZERO_POINT_BYE" },
    ];
    const res = await review({ status: "APPROVED", missedRounds });
    expect(res.status).toBe(200);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(applyTeamMissedRounds).toHaveBeenCalledWith(tx, {
      tournament: { id: "t1", boardCount: 4, pointsForBye: 1 },
      teamId: "T",
      lineup: [
        { playerId: "pa", boardNumber: 1, active: true },
        { playerId: "pb", boardNumber: 2, active: true },
      ],
      changes: missedRounds,
    });
    expect(res.body).toEqual({
      status: "APPROVED",
      teamId: "T",
      missedRounds: [
        { roundNumber: 1, before: null, after: "BYE" },
        { roundNumber: 2, before: null, after: null },
      ],
      notice: null,
    });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({
      type: "TEAM_REGISTRATION_APPROVED",
      meta: { teamName: "Late Knights", lateEntry: true, missedRounds: res.body.missedRounds },
    });
  });

  test("a half-point bye for a team: 400 MISSED_ROUNDS_INVALID before anything is created", async () => {
    const res = await review({ status: "APPROVED", missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.missedRoundHalfByeTeam", code: "MISSED_ROUNDS_INVALID" });
    expect(approveTeamRegistration).not.toHaveBeenCalled();
  });

  test("a round reopened meanwhile: 409 MISSED_ROUNDS_CONFLICT, no e-mail", async () => {
    vi.mocked(applyTeamMissedRounds).mockRejectedValue(new LateEntryConflict("missedRoundNotCompleted", { round: 1 }));
    const res = await review({ status: "APPROVED", missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("MISSED_ROUNDS_CONFLICT");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  test.each(["RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: approved, the not-paired notice", async (system) => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx(system));
    const res = await review({ status: "APPROVED" });
    expect(res.status).toBe(200);
    expect(res.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
  });

  test("before round 1: the answer is unchanged; missed rounds refused", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      ...ctx("SWISS_TEAM"),
      situation: { kind: "before-start", completedRounds: [], openRound: null },
    });
    const res = await review({ status: "APPROVED" });
    expect(res.body).toEqual({ status: "APPROVED", teamId: "T" });

    const refused = await review({ status: "APPROVED", missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("MISSED_ROUNDS_INVALID");
  });
});
