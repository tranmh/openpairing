/**
 * The point deductions of a league division's teams (`TeamPenalty`, team
 * leagues Phase 2b, finding P5): add, change, remove — each audited; a team
 * table only; a removed team / deduction answers 404.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn(), requireTournamentReadAccess: vi.fn() }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/league/penalties", () => ({ loadTeamPenalties: vi.fn(async () => []) }));
vi.mock("@/lib/db", () => {
  const db = {
    tournament: { findUnique: vi.fn() },
    round: { findFirst: vi.fn(async () => ({ roundNumber: 7 })) },
    teamPenalty: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    $queryRaw: vi.fn(async () => [{ id: "x" }]),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { POST } from "../route";
import { DELETE, PUT } from "../[penaltyId]/route";

const body = { teamId: "t1", matchPoints: 2, boardPoints: 0, reason: "Nichtantreten", decidedOn: "2026-11-02", fromRound: 5 };
const req = (method: string, b?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) });
const one = { params: Promise.resolve({ id: "d1", penaltyId: "p1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    session: { user: { id: "u1", role: "ARBITER" } },
    tournament: { id: "d1" },
    permission: "OWNER",
  } as never);
  vi.mocked(db.$queryRaw).mockResolvedValue([{ id: "x" }] as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ type: "RR_TEAM", pairingsAccordingTo: "MATCH_POINTS_2_1_0", rounds: 9 } as never);
  vi.mocked(db.teamPenalty.create).mockResolvedValue({ id: "p1" } as never);
  vi.mocked(db.teamPenalty.findUnique).mockResolvedValue({ id: "p1", teamId: "t1", matchPoints: 1, boardPoints: 0 } as never);
  vi.mocked(db.teamPenalty.update).mockImplementation((async (a: { data: object }) => ({ id: "p1", ...a.data })) as never);
});

describe("team penalties routes", () => {
  it("POST adds a deduction under the team's lock, audited as TEAM_UPDATED", async () => {
    const res = await POST(req("POST", body), { params: Promise.resolve({ id: "d1" }) });
    expect(res.status).toBe(201);
    expect(vi.mocked(db.teamPenalty.create).mock.calls[0][0].data).toMatchObject({
      tournamentId: "d1",
      teamId: "t1",
      matchPoints: 2,
      reason: "Nichtantreten",
      decidedOn: new Date("2026-11-02T00:00:00Z"),
      fromRound: 5,
    });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ type: "TEAM_UPDATED", entity: { type: "team", id: "t1" }, meta: { penalty: "added" } });
  });

  it("POST refuses an empty deduction (400), an individual or knockout tournament (400), a team gone (404)", async () => {
    expect((await POST(req("POST", { ...body, matchPoints: 0 }), { params: Promise.resolve({ id: "d1" }) })).status).toBe(400);
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "KNOCKOUT_TEAM", pairingsAccordingTo: "MATCH_POINTS_2_1_0", rounds: 3 } as never);
    expect((await POST(req("POST", body), { params: Promise.resolve({ id: "d1" }) })).status).toBe(400);
    vi.mocked(db.$queryRaw).mockResolvedValueOnce([] as never);
    expect((await POST(req("POST", body), { params: Promise.resolve({ id: "d1" }) })).status).toBe(404);
    expect(db.teamPenalty.create).not.toHaveBeenCalled();
  });

  it("PUT changes it with before / after in the log; DELETE removes it; a deduction gone: 404", async () => {
    expect((await PUT(req("PUT", body), one)).status).toBe(200);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ meta: { penalty: "updated" }, before: { penalty: { matchPoints: 1 } } });
    expect((await DELETE(req("DELETE"), one)).status).toBe(200);
    expect(db.teamPenalty.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    vi.mocked(db.$queryRaw).mockResolvedValueOnce([] as never);
    expect((await DELETE(req("DELETE"), one)).status).toBe(404);
  });

  it("PUT is held to the POST's rules (review finding 17): a team table, no match points under 1-½-0, a round of the tournament; DELETE of a leftover stays possible", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "KNOCKOUT_TEAM", pairingsAccordingTo: "MATCH_POINTS_2_1_0", rounds: 3 } as never);
    expect((await PUT(req("PUT", body), one)).status).toBe(400);
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "RR_TEAM", pairingsAccordingTo: "GAME_POINTS_1_HALF_0", rounds: 9 } as never);
    const boardScoring = await PUT(req("PUT", body), one);
    expect(boardScoring.status).toBe(400);
    // Board points only: allowed under 1-½-0 (they lower the primary score).
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "RR_TEAM", pairingsAccordingTo: "GAME_POINTS_1_HALF_0", rounds: 9 } as never);
    expect((await PUT(req("PUT", { ...body, matchPoints: 0, boardPoints: 2 }), one)).status).toBe(200);
    // Round 10 of a nine-round division with seven rounds there: refused.
    expect((await POST(req("POST", { ...body, fromRound: 10 }), { params: Promise.resolve({ id: "d1" }) })).status).toBe(400);
    expect((await POST(req("POST", { ...body, fromRound: 9 }), { params: Promise.resolve({ id: "d1" }) })).status).toBe(201);
    expect(db.teamPenalty.update).toHaveBeenCalledTimes(1);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ type: "KNOCKOUT_TEAM", pairingsAccordingTo: "MATCH_POINTS_2_1_0", rounds: 3 } as never);
    expect((await DELETE(req("DELETE"), one)).status).toBe(200);
  });
});
