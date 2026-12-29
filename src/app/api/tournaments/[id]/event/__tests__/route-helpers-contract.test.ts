/**
 * PUT /event after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): a malformed JSON body is a
 * 400 (was a 500) and an unexpected failure answers 500 with an admin alert
 * keyed by the route label.
 */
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
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const tournamentUpdate = vi.fn();
const tournamentFindUnique = vi.fn();

const eventFindUnique = vi.fn();
const roundCount = vi.fn(async () => 0);
const tiebreakDeleteMany = vi.fn();
const tiebreakCreateMany = vi.fn();

vi.mock("@/lib/db", () => {
  const db = {
    tournament: {
      update: (...a: unknown[]) => tournamentUpdate(...a),
      findUnique: (...a: unknown[]) => tournamentFindUnique(...a),
    },
    event: { findUnique: (...a: unknown[]) => eventFindUnique(...a) },
    round: { count: (...a: unknown[]) => roundCount(...(a as [])) },
    tiebreakConfig: {
      deleteMany: (...a: unknown[]) => tiebreakDeleteMany(...a),
      createMany: (...a: unknown[]) => tiebreakCreateMany(...a),
    },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return { db };
});

import { requireTournamentAccess, assertEventAttachable } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    role: "ARBITER",
    session: { user: { id: "u1" } },
  } as never);
});

function callPutRaw(raw: string) {
  return import("../route").then(({ PUT }) =>
    PUT(
      new Request("http://x/api/tournaments/t1/event", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1" }) },
    ) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("PUT event — route helper contract", () => {
  test("malformed JSON body → 400 invalidJson, nothing attached", async () => {
    const res = await callPutRaw("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(assertEventAttachable).not.toHaveBeenCalled();
    expect(tournamentUpdate).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    tournamentUpdate.mockRejectedValue(new Error("db down"));
    const res = await callPutRaw(JSON.stringify({ eventId: null }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "PUT /api/tournaments/[id]/event", status: 500 },
    });
  });
});

// docs/plans/arbiter-flexibility.md, Phase 6: the event hub is public, so a
// test copy is never attached to an event; detaching stays allowed.
describe("PUT event — test copy", () => {
  test("attaching a test copy answers 409 TEST_COPY_NOT_PUBLIC, nothing attached", async () => {
    tournamentFindUnique.mockResolvedValue({ isTestCopy: true });
    const res = await callPutRaw(JSON.stringify({ eventId: "ev1" }));
    expect(res.status).toBe(409);
    expect((res.body as unknown as { code: string }).code).toBe("TEST_COPY_NOT_PUBLIC");
    expect(tournamentUpdate).not.toHaveBeenCalled();
  });

  test("detaching a test copy is allowed", async () => {
    tournamentFindUnique.mockResolvedValue({ isTestCopy: true });
    tournamentUpdate.mockResolvedValue({ id: "t1", eventId: null });
    const res = await callPutRaw(JSON.stringify({ eventId: null }));
    expect(res.status).toBe(200);
  });

  test("a real tournament attaches as before", async () => {
    tournamentFindUnique.mockResolvedValue({ isTestCopy: false });
    tournamentUpdate.mockResolvedValue({ id: "t1", eventId: "ev1" });
    const res = await callPutRaw(JSON.stringify({ eventId: "ev1" }));
    expect(res.status).toBe(200);
  });
});

// League WTO port, phase 1: a team tournament attached to a league season
// without a league setting gets the SVW WTO defaults in the same transaction.
describe("PUT event — the SVW WTO default of a league division", () => {
  const division = {
    type: "RR_TEAM", boardCount: 8, matchPointsForBye: 2, isTestCopy: false, eventId: "s1",
    leagueMatchPointsWin: null, leagueMatchPointsDraw: null, leagueMatchPointsLoss: null, leagueMatchPointsForfeitLoss: null,
    leagueOutcomeHalfBoards: false, leagueWithdrawnLast: false, leagueForfeitDeduction: false, leagueDeductionTitle: false,
    leagueStrikeWithdrawnPercent: null, leagueReportEntrySide: "EITHER", leagueLineupRules: null, leagueSquadRules: null,
  };

  test("attached to a LEAGUE_SEASON: the SVW preset's columns and tiebreaks are written", async () => {
    tournamentFindUnique.mockResolvedValue(division);
    eventFindUnique.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    tournamentUpdate.mockResolvedValue({ id: "t1", eventId: "s1" });
    const res = await callPutRaw(JSON.stringify({ eventId: "s1" }));
    expect(res.status).toBe(200);
    expect(tournamentUpdate).toHaveBeenCalledTimes(2);
    expect(tournamentUpdate.mock.calls[1][0].data).toMatchObject({
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      leagueForfeitDeduction: true,
      leagueDeductionTitle: true,
      leagueStrikeWithdrawnPercent: 50,
      leagueWithdrawnLast: true,
      leagueReportEntrySide: "HOME",
      leagueReportMode: "DIRECT",
      matchPointsForBye: 2,
    });
    expect(tiebreakCreateMany.mock.calls[0][0].data.map((t: { tiebreakType: string }) => t.tiebreakType)).toEqual([
      "TEAM_GAME_POINTS",
      "TEAM_DIRECT_ENCOUNTER",
      "TEAM_BERLIN",
    ]);
  });

  test("a division with a league setting of its own, a standard event, a started division: nothing more", async () => {
    eventFindUnique.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    tournamentUpdate.mockResolvedValue({ id: "t1", eventId: "s1" });
    tournamentFindUnique.mockResolvedValue({ ...division, leagueForfeitDeduction: true });
    await callPutRaw(JSON.stringify({ eventId: "s1" }));
    expect(tournamentUpdate).toHaveBeenCalledTimes(1);

    tournamentUpdate.mockClear();
    tournamentFindUnique.mockResolvedValue(division);
    eventFindUnique.mockResolvedValue({ kind: "STANDARD" });
    await callPutRaw(JSON.stringify({ eventId: "s1" }));
    expect(tournamentUpdate).toHaveBeenCalledTimes(1);

    tournamentUpdate.mockClear();
    eventFindUnique.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    roundCount.mockResolvedValueOnce(1);
    await callPutRaw(JSON.stringify({ eventId: "s1" }));
    expect(tournamentUpdate).toHaveBeenCalledTimes(1);
    expect(tiebreakCreateMany).not.toHaveBeenCalled();
  });
});
