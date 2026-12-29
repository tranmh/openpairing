/// <reference types="vitest/globals" />
/**
 * DELETE /api/tournaments/[id]/teams/[teamId] — a team that was paired is
 * never deleted (its matches would vanish from its opponents' results): the
 * explained DELETE_TEAM_WITH_GAMES block (class ii, workaround withdrawTeam;
 * docs/plans/arbiter-flexibility.md, Phase 4). The check runs inside the
 * deleting transaction, after its locks (src/lib/rounds/team-deletion.ts;
 * the statement order is pinned in ../../__tests__/team-delete-lock-order.test.ts),
 * so a round generated meanwhile cannot slip between the check and the delete.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

const txTeamFindUnique = vi.fn();
const txTeamDelete = vi.fn();
const txTeamPairingFindMany = vi.fn();
const txTeamPairingDeleteMany = vi.fn();
const outsideTeamPairingCount = vi.fn();
/** The deletion's locks: the team row answers its id (it exists), the rest nothing. */
const txTeamLock = vi.fn(async (strings: TemplateStringsArray) =>
  strings.join("?").includes('FROM "Team"') ? [{ id: "team1" }] : [],
);
const transaction = vi.fn(async (cb: (tx: unknown) => unknown) =>
  cb({
    $queryRaw: txTeamLock,
    team: { findUnique: txTeamFindUnique, delete: txTeamDelete },
    teamPairing: { findMany: txTeamPairingFindMany, deleteMany: txTeamPairingDeleteMany },
  }),
);
vi.mock("@/lib/db", () => ({
  db: {
    teamPairing: { count: (...a: unknown[]) => outsideTeamPairingCount(...a) },
    $transaction: (cb: (tx: unknown) => unknown) => transaction(cb),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  txTeamFindUnique.mockResolvedValue({ name: "SK Alpha", shortName: null, startingRank: 1 });
  txTeamPairingFindMany.mockResolvedValue([]);
  outsideTeamPairingCount.mockResolvedValue(0);
});

async function callDelete() {
  const { DELETE } = await import("../route");
  return DELETE({} as Request, {
    params: Promise.resolve({ id: "t1", teamId: "team1" }),
  }) as Promise<{ body: unknown; status: number }>;
}

describe("DELETE team", () => {
  test("a team without matches is deleted and audited", async () => {
    const res = await callDelete();
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(txTeamDelete).toHaveBeenCalledWith({ where: { id: "team1", tournamentId: "t1" } });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({ type: "TEAM_REMOVED" }),
      expect.anything(),
    );
  });

  test("a paired team → 409 DELETE_TEAM_WITH_GAMES naming the team and its rounds, nothing deleted", async () => {
    txTeamPairingFindMany.mockResolvedValue([
      { round: { roundNumber: 2 } },
      { round: { roundNumber: 1 } },
    ]);
    const res = await callDelete();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "cannotDeleteTeamWithPairings",
      code: "DELETE_TEAM_WITH_GAMES",
      block: {
        code: "DELETE_TEAM_WITH_GAMES",
        reason: 'reason.DELETE_TEAM_WITH_GAMES {"name":"SK Alpha","rounds":"1, 2"}',
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [{ id: "withdrawTeam", kind: "action", label: "workaround.withdrawTeam" }],
      },
    });
    expect(txTeamDelete).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });

  test("the matches are looked up inside the transaction, home OR away", async () => {
    await callDelete();
    expect(outsideTeamPairingCount).not.toHaveBeenCalled();
    expect(txTeamPairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ homeTeamId: "team1", awayTeamId: { not: null } }, { awayTeamId: "team1" }] },
      }),
    );
    expect(txTeamPairingFindMany.mock.invocationCallOrder[0]).toBeLessThan(
      txTeamDelete.mock.invocationCallOrder[0],
    );
  });

  test("only matches count: a late team whose rows are all byes is deleted, its bye rows (and their boards) first", async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(txTeamPairingDeleteMany).toHaveBeenCalledWith({ where: { homeTeamId: "team1", awayTeamId: null } });
    expect(txTeamPairingDeleteMany.mock.invocationCallOrder[0]).toBeLessThan(txTeamDelete.mock.invocationCallOrder[0]);
  });

  test("the Team row is locked (FOR UPDATE) before the matches are read: a match being inserted for it, home or away, is seen or waits", async () => {
    await callDelete();
    const calls = txTeamLock.mock.calls as unknown as [TemplateStringsArray, ...unknown[]][];
    const teamLock = calls.findIndex(([sql]) => sql.join("?").includes('FROM "Team"'));
    expect(calls[teamLock][0].join("?")).toBe('SELECT "id" FROM "Team" WHERE "tournamentId" = ? AND "id" = ? FOR UPDATE');
    expect(calls[teamLock].slice(1)).toEqual(["t1", "team1"]);
    expect(txTeamLock.mock.invocationCallOrder[teamLock]).toBeLessThan(txTeamPairingFindMany.mock.invocationCallOrder[0]);
  });
});
