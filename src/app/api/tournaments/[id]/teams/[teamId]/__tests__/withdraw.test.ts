/// <reference types="vitest/globals" />
/**
 * PATCH /api/tournaments/[id]/teams/[teamId] { active } — withdraw and
 * reinstate a team (docs/plans/arbiter-flexibility.md, Phase 2). A withdrawn
 * team is never paired again; its played matches stay. Audited as
 * TEAM_UPDATED with the active flag before and after.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

// A team reinstated while a Swiss team round is paired without it: the notice (F-A3).
vi.mock("@/lib/late-entry/reinstated", () => ({ loadReinstatedTeamNotice: vi.fn(async () => null) }));

const txTeamFindUnique = vi.fn();
const txTeamUpdate = vi.fn();
// The Tournament-row lock a reinstatement takes last (FINDING-13, team twin).
const txQueryRaw = vi.fn(async () => [{ type: "SWISS_TEAM" }]);
// The last round written, the bound of a named withdrawal round (P7).
const txRoundFindFirst = vi.fn(async () => ({ roundNumber: 6 }) as { roundNumber: number } | null);
const txTournamentFindUnique = vi.fn(async () => ({ rounds: 7 }) as { rounds: number } | null);
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (cb: (tx: unknown) => unknown) =>
      cb({
        team: { findUnique: txTeamFindUnique, update: txTeamUpdate },
        round: { findFirst: txRoundFindFirst },
        tournament: { findUnique: txTournamentFindUnique },
        $queryRaw: txQueryRaw,
      }),
    ),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { loadReinstatedTeamNotice } from "@/lib/late-entry/reinstated";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  txTeamFindUnique.mockResolvedValue({ name: "A", shortName: null, startingRank: 1, active: true });
  txTeamUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "team1",
    name: "A",
    shortName: null,
    startingRank: 1,
    active: true,
    ...data,
  }));
});

async function callPatch(body: unknown) {
  const { PATCH } = await import("../route");
  return PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", teamId: "team1" }),
  }) as Promise<{ body: unknown; status: number }>;
}

describe("PATCH team — withdraw / reinstate", () => {
  test("active: false withdraws the team and audits the change", async () => {
    const res = await callPatch({ active: false });
    expect(res.status).toBe(200);
    // Review finding 2: no round named → nothing stored; the tables infer the
    // cutoff from the team's last appearance, as before the column (a team
    // Swiss keeps the bye / forfeit win of the round it was withdrawn in).
    expect(txTeamUpdate).toHaveBeenCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { active: false } });
    expect(txRoundFindFirst).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "TEAM_UPDATED",
        before: expect.objectContaining({ active: true }),
        after: expect.objectContaining({ active: false }),
        meta: { withdrawn: true },
      }),
      expect.anything(),
    );
    // A withdrawal stays a single statement outside the order (the team
    // generators refuse a withdrawn team in their new rows).
    expect(txQueryRaw).not.toHaveBeenCalled();
  });

  test("active: true reinstates a withdrawn team", async () => {
    txTeamFindUnique.mockResolvedValue({ name: "A", shortName: null, startingRank: 1, active: false });
    const res = await callPatch({ active: true });
    expect(res.status).toBe(200);
    // P7: a reinstatement clears the stored withdrawal round.
    expect(txTeamUpdate).toHaveBeenCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { active: true, withdrawnAfterRound: null } });
    // The Tournament row after the Team write (before the audit entry): a
    // team round generation in flight either sees the reinstatement or is
    // waited for.
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    expect(txQueryRaw.mock.invocationCallOrder[0]).toBeGreaterThan(txTeamUpdate.mock.invocationCallOrder[0]);
    expect(txQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(logAudit).mock.invocationCallOrder[0]);
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { reinstated: true } }),
      expect.anything(),
    );
  });

  test("F-A3: reinstated while a Swiss team round is paired without it → the answer carries REINSTATED_OPEN_ROUND", async () => {
    txTeamFindUnique.mockResolvedValue({ name: "A", shortName: null, startingRank: 1, active: false });
    vi.mocked(loadReinstatedTeamNotice).mockResolvedValueOnce({ code: "REINSTATED_OPEN_ROUND", params: { round: 2 }, workarounds: ["openPairings"] });
    const res = (await callPatch({ active: true })) as { status: number; body: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(loadReinstatedTeamNotice).toHaveBeenCalledWith("t1", "team1");
    expect(res.body.notice).toMatchObject({ code: "REINSTATED_OPEN_ROUND" });
  });

  test("withdrawing asks for no notice", async () => {
    await callPatch({ active: false });
    expect(loadReinstatedTeamNotice).not.toHaveBeenCalled();
  });

  test("a name edit is still audited without a withdraw marker", async () => {
    const res = await callPatch({ name: "B" });
    expect(res.status).toBe(200);
    const entry = vi.mocked(logAudit).mock.calls[0][0] as { meta?: unknown };
    expect(entry.meta).toBeUndefined();
  });

  test("P7: a named round is stored as given (a league whose rounds complete out of order: the director's round, not the latest completed one)", async () => {
    await callPatch({ active: false, withdrawnAfterRound: 3 });
    expect(txTeamUpdate).toHaveBeenLastCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { active: false, withdrawnAfterRound: 3 } });
    // 0 = no result stands (withdrawn before round 1).
    await callPatch({ active: false, withdrawnAfterRound: 0 });
    expect(txTeamUpdate).toHaveBeenLastCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { active: false, withdrawnAfterRound: 0 } });
  });

  test("P7: a withdrawn team's round is corrected later, or cleared back to the inference", async () => {
    txTeamFindUnique.mockResolvedValue({ name: "A", shortName: null, startingRank: 1, active: false, withdrawnAfterRound: 4 });
    await callPatch({ withdrawnAfterRound: 5 });
    expect(txTeamUpdate).toHaveBeenLastCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { withdrawnAfterRound: 5 } });
    await callPatch({ withdrawnAfterRound: null });
    expect(txTeamUpdate).toHaveBeenLastCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { withdrawnAfterRound: null } });
  });

  test("P7: a round beyond the tournament's rounds, or for a team that stays active, is a 400; nothing written", async () => {
    const beyond = await callPatch({ active: false, withdrawnAfterRound: 8 });
    expect(beyond).toMatchObject({ status: 400, body: { error: "withdrawnAfterRoundOutOfRange" } });
    const active = await callPatch({ withdrawnAfterRound: 2 });
    expect(active).toMatchObject({ status: 400, body: { error: "withdrawnAfterRoundActiveTeam" } });
    expect(txTeamUpdate).not.toHaveBeenCalled();
  });

  test("P7: a name edit of a withdrawn team keeps its stored round", async () => {
    txTeamFindUnique.mockResolvedValue({ name: "A", shortName: null, startingRank: 1, active: false, withdrawnAfterRound: 4 });
    await callPatch({ name: "B" });
    expect(txTeamUpdate).toHaveBeenCalledWith({ where: { id: "team1", tournamentId: "t1" }, data: { name: "B" } });
  });

  test("a non-boolean active is a validation error", async () => {
    const res = await callPatch({ active: "no" });
    expect(res.status).toBe(400);
    expect(txTeamUpdate).not.toHaveBeenCalled();
  });
});
