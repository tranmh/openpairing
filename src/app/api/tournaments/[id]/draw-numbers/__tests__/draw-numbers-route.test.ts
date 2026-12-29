/**
 * The draw numbers of a team round robin (team leagues, Phase 3): a team
 * round robin only, fixed once the schedule exists, a number outside the
 * table or taken twice refused, drawn by lot = a permutation, audited.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentTeams: vi.fn(async () => undefined) }));
vi.mock("@/lib/db", () => {
  const db = {
    tournament: { findUnique: vi.fn() },
    round: { count: vi.fn() },
    team: { findMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { PUT } from "../route";

const put = (body: unknown) =>
  PUT(new Request("http://localhost/x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "d1" }),
  });

let teams: { id: string; name: string; startingRank: number; drawNumber: number | null; active: boolean }[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    session: { user: { id: "u1", role: "ARBITER" } },
    permission: "OWNER",
  } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ type: "RR_TEAM" } as never);
  vi.mocked(db.round.count).mockResolvedValue(0);
  teams = ["a", "b", "c", "d"].map((id, i) => ({ id, name: `Team ${id}`, startingRank: i + 1, drawNumber: null, active: true }));
  vi.mocked(db.team.findMany).mockImplementation((async () => teams) as never);
  vi.mocked(db.team.update).mockImplementation((async ({ where, data }: { where: { id: string }; data: { drawNumber: number | null } }) => {
    teams = teams.map((t) => (t.id === where.id ? { ...t, drawNumber: data.drawNumber } : t));
  }) as never);
});

describe("PUT draw numbers", () => {
  it.each(["SWISS_TEAM", "KNOCKOUT_TEAM", "SWISS", "ROUND_ROBIN"])("%s has no draw numbers: 400", async (type) => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ type } as never);
    expect((await put({ mode: "lot" })).status).toBe(400);
  });

  it("by lot: every team one of 1..4, audited as TEAM_UPDATED", async () => {
    const res = await put({ mode: "lot" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { size: number; teams: { drawNumber: number }[] };
    expect(body.size).toBe(4);
    expect(body.teams.map((t) => t.drawNumber).sort()).toEqual([1, 2, 3, 4]);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ type: "TEAM_UPDATED", meta: { drawNumbers: "lot" } }), expect.anything());
  });

  it("a number taken twice or outside the table: 400, nothing written", async () => {
    const twice = await put({ mode: "set", drawNumbers: [{ teamId: "a", drawNumber: 2 }, { teamId: "b", drawNumber: 2 }] });
    expect(twice.status).toBe(400);
    expect(((await twice.json()) as { code: string }).code).toBe("DRAW_NUMBER_TAKEN");
    const outside = await put({ mode: "set", drawNumbers: [{ teamId: "a", drawNumber: 9 }] });
    expect(outside.status).toBe(400);
    expect(db.team.update).not.toHaveBeenCalled();
  });

  it("after the schedule is generated: 409", async () => {
    vi.mocked(db.round.count).mockResolvedValue(3);
    expect((await put({ mode: "lot" })).status).toBe(409);
    expect(db.team.update).not.toHaveBeenCalled();
  });

  it("an unknown team: 404", async () => {
    expect((await put({ mode: "set", drawNumbers: [{ teamId: "zz", drawNumber: 1 }] })).status).toBe(404);
  });
});
