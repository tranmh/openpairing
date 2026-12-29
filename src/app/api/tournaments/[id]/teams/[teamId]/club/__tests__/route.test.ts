/**
 * PUT /api/tournaments/[id]/teams/[teamId]/club (team leagues, Phase 2): the
 * club a team plays for and its number, unique per club and season.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/db", () => {
  const db = {
    tournament: { findUnique: vi.fn(), findMany: vi.fn() },
    team: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    leagueClub: { findUnique: vi.fn() },
    $queryRaw: vi.fn(async () => [{ id: "t1" }]),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { PUT } from "../route";

const params = { params: Promise.resolve({ id: "d1", teamId: "t1" }) };
const put = (body: unknown) =>
  PUT(new Request("http://localhost/x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), params);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    session: { user: { id: "u1", role: "ARBITER" } },
    tournament: { id: "d1" },
    permission: "OWNER",
  } as never);
  vi.mocked(db.$queryRaw).mockResolvedValue([{ id: "t1" }] as never);
  // The division d1 (RR_TEAM) of season s1, with d2 beside it.
  vi.mocked(db.tournament.findUnique).mockImplementation((async (args: { select: Record<string, boolean> }) =>
    args.select.type ? { type: "RR_TEAM" } : { eventId: "s1" }) as never);
  vi.mocked(db.tournament.findMany).mockResolvedValue([
    { id: "d1", type: "RR_TEAM" },
    { id: "d2", type: "RR_TEAM" },
  ] as never);
  vi.mocked(db.team.findUnique).mockImplementation((async (args: { where: { id: string } }) =>
    args.where.id === "t1" ? { name: "Team A", leagueClubId: null, clubTeamNumber: null } : { name: "SV Stuttgart II" }) as never);
  vi.mocked(db.leagueClub.findUnique).mockResolvedValue({ id: "c1", name: "SV Stuttgart", shortName: "SVS" } as never);
  vi.mocked(db.team.update).mockImplementation((async (args: { data: Record<string, unknown> }) => ({ id: "t1", name: "Team A", ...args.data })) as never);
});

describe("PUT /api/tournaments/[id]/teams/[teamId]/club", () => {
  it("sets the club and number, audited", async () => {
    vi.mocked(db.team.findMany).mockResolvedValue([] as never);
    const res = await put({ leagueClubId: "c1", clubTeamNumber: 2 });
    expect(res.status).toBe(200);
    expect(vi.mocked(db.team.update).mock.calls[0][0].data).toEqual({ leagueClubId: "c1", clubTeamNumber: 2, clubAdminsDelegated: false, secondLeagueClubId: null });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "TEAM_UPDATED",
      before: { leagueClubId: null, clubTeamNumber: null, clubAdminsDelegated: false },
      after: { leagueClubId: "c1", clubTeamNumber: 2, clubAdminsDelegated: false },
    });
  });

  it("locks the club row also for a club without a number, before reading it (review finding 10)", async () => {
    vi.mocked(db.team.findMany).mockResolvedValue([] as never);
    const res = await put({ leagueClubId: "c1", clubTeamNumber: null });
    expect(res.status).toBe(200);
    const sql = vi.mocked(db.$queryRaw).mock.calls.map((c) => (c[0] as unknown as string[]).join("?"));
    expect(sql.some((q) => q.includes('FROM "LeagueClub"') && q.includes("FOR UPDATE"))).toBe(true);
    const lockOrder = vi.mocked(db.$queryRaw).mock.invocationCallOrder[1];
    expect(lockOrder).toBeLessThan(vi.mocked(db.leagueClub.findUnique).mock.invocationCallOrder[0]);
  });

  it("a club deleted meanwhile (its row gone under the lock): 404, no foreign-key 500", async () => {
    vi.mocked(db.leagueClub.findUnique).mockResolvedValueOnce(null as never);
    const res = await put({ leagueClubId: "c1", clubTeamNumber: null });
    expect(res.status).toBe(404);
    expect(db.team.update).not.toHaveBeenCalled();
  });

  it("refuses a number the club already fields in the season (409, another division)", async () => {
    vi.mocked(db.team.findMany).mockResolvedValue([{ id: "t7", tournamentId: "d2", leagueClubId: "c1", clubTeamNumber: 2 }] as never);
    const res = await put({ leagueClubId: "c1", clubTeamNumber: 2 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("leagueApi.clubTeamNumberTaken");
    expect(db.team.update).not.toHaveBeenCalled();
  });

  it("unlinks with null / null; a number without a club is refused (400)", async () => {
    expect((await put({ leagueClubId: null, clubTeamNumber: null })).status).toBe(200);
    expect((await put({ leagueClubId: null, clubTeamNumber: 1 })).status).toBe(400);
    // Final review B3: a delegation to the club's admins needs a club.
    expect((await put({ leagueClubId: null, clubTeamNumber: null, clubAdminsDelegated: true })).status).toBe(400);
  });

  it("an individual tournament: 400; an unknown club: 404; an unknown team: 404", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ type: "SWISS" } as never);
    expect((await put({ leagueClubId: "c1", clubTeamNumber: 1 })).status).toBe(400);

    vi.mocked(db.leagueClub.findUnique).mockResolvedValueOnce(null as never);
    expect((await put({ leagueClubId: "zz", clubTeamNumber: 1 })).status).toBe(404);

    vi.mocked(db.$queryRaw).mockResolvedValueOnce([] as never);
    expect((await put({ leagueClubId: "c1", clubTeamNumber: 1 })).status).toBe(404);
  });
});
