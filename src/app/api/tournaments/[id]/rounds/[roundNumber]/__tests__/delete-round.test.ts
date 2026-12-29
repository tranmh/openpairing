/**
 * DELETE /api/tournaments/[id]/rounds/[roundNumber] — previously ZERO tests.
 * The handler branches per tournament type: Swiss/KO delete only the LATEST
 * round; standard RR / RR_TEAM / WAM drop the WHOLE schedule back to SETUP;
 * manual RR modes delete single rounds. Pins the guards, the per-branch
 * delete scope, the SETUP fallback when no rounds remain, and the
 * ROUND_DELETED audit contract.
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
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));
// Push: the withdrawn messages are read before the delete, sent after it.
const WITHDRAWN = [{ subscriptionId: "s1", tag: "t:t1:r:3:p1" }];
vi.mock("@/lib/push/change", () => ({
  snapshotRoundWithdrawal: vi.fn(async () => WITHDRAWN),
  fireRoundWithdrawn: vi.fn(),
  snapshotRoundPush: vi.fn(async () => null),
  fireRoundChanged: vi.fn(),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const transaction = vi.fn();
const txRoundDelete = vi.fn();
const txRoundDeleteMany = vi.fn();
const txRoundCount = vi.fn();
const txTournamentUpdate = vi.fn();
const onlineGameCount = vi.fn();
const txOnlineGameCount = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
    },
    // Online play: the running games of the rounds to delete.
    onlineGame: { count: (...a: unknown[]) => onlineGameCount(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { fireRoundWithdrawn, snapshotRoundWithdrawal } from "@/lib/push/change";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockAudit = vi.mocked(logAudit);
const mockBackup = vi.mocked(createAutoBackup);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ type: "SWISS", rrMode: null });
  roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED" });
  roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 }); // latest
  txRoundCount.mockResolvedValue(2);
  roundFindMany.mockResolvedValue([]);
  onlineGameCount.mockResolvedValue(0);
  txOnlineGameCount.mockResolvedValue(0);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      // The round lock: lockRoundForDelete (single scope) answers the
      // round's status as the pre-read saw it; lockTournamentRounds (package
      // scope) the rounds it locked.
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join("?").includes('WHERE "id" = ?')
          ? [{ status: (await roundFindUnique())?.status ?? "PAIRED" }]
          : [{ id: "round-1" }, { id: "round-2" }, { id: "round-3" }],
      round: {
        delete: txRoundDelete,
        deleteMany: txRoundDeleteMany,
        findMany: async () => [],
        count: txRoundCount,
        // The guards repeated under the lock read the same state.
        findFirst: (...a: unknown[]) => roundFindFirst(...a),
        findUnique: async () => ({ status: (await roundFindUnique())?.status ?? "PAIRED" }),
      },
      tournament: { update: txTournamentUpdate },
      onlineGame: { count: txOnlineGameCount },
    })
  );
});

function callDelete(roundNumber = "3", opts: { query?: string; body?: unknown } = {}) {
  return import("../route").then(({ DELETE }) =>
    DELETE(
      new Request(`http://x/api/tournaments/t1/rounds/${roundNumber}${opts.query ?? ""}`, {
        method: "DELETE",
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      }),
      { params: Promise.resolve({ id: "t1", roundNumber }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("DELETE round — shared guards", () => {
  test("returns the auth error verbatim", async () => {
    const authError = { body: { error: "unauthorized" }, status: 401 };
    mockAuth.mockResolvedValue({ error: authError } as never);
    const res = await callDelete();
    expect(res).toBe(authError);
  });

  test.each(["0", "abc", "-1"])("invalid round number %s → 400", async (rn) => {
    const res = await callDelete(rn);
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("invalidRoundNumber");
  });

  test("404 roundNotFound when the round does not exist", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await callDelete();
    expect(res.status).toBe(404);
    expect(txRoundDelete).not.toHaveBeenCalled();
  });

  test("COMPLETED Swiss round → 400 cannotDeleteCompletedRound", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "COMPLETED" });
    const res = await callDelete();
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("cannotDeleteCompletedRound");
    expect(txRoundDelete).not.toHaveBeenCalled();
  });

  test("creates a ROUND_DELETION auto-backup", async () => {
    await callDelete();
    expect(mockBackup).toHaveBeenCalledWith("t1", "ROUND_DELETION", 3);
  });
});

describe("DELETE round — Swiss / knockout (latest-only) branch", () => {
  test("deleting the latest round succeeds and deletes exactly that round", async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, scope: "single" });
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-3" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
    // Rounds remain → no SETUP downgrade.
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("deleting a NON-latest round → 400 canOnlyDeleteLatestRound, nothing deleted", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    const res = await callDelete("2");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("canOnlyDeleteLatestRound");
    expect(txRoundDelete).not.toHaveBeenCalled();
  });

  test("KNOCKOUT uses the same latest-only branch", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "KNOCKOUT", rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    const res = await callDelete("2");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("canOnlyDeleteLatestRound");
  });

  test("deleting the last remaining round drops the tournament back to SETUP", async () => {
    txRoundCount.mockResolvedValue(0);
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "SETUP", completedAt: null },
    });
  });

  test("writes a ROUND_DELETED audit entry with the pre-delete status (inside the transaction)", async () => {
    await callDelete();
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tournamentId: "t1",
        type: "ROUND_DELETED",
        entity: { type: "round", id: "3" },
        before: { roundNumber: 3, status: "PAIRED" },
        meta: { tournamentType: "SWISS" },
      }),
      expect.anything(),
    );
  });
});

describe("DELETE round — push (withdrawn)", () => {
  test("single round: read before the transaction, sent after the delete", async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(snapshotRoundWithdrawal).toHaveBeenCalledWith({ tournamentId: "t1", roundId: "round-3", allRounds: false });
    expect(vi.mocked(snapshotRoundWithdrawal).mock.invocationCallOrder[0]).toBeLessThan(transaction.mock.invocationCallOrder[0]);
    expect(fireRoundWithdrawn).toHaveBeenCalledWith(WITHDRAWN);
    expect(vi.mocked(fireRoundWithdrawn).mock.invocationCallOrder[0]).toBeGreaterThan(txRoundDelete.mock.invocationCallOrder[0]);
  });

  test("a package deletion reads every round of the tournament", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED" });
    const res = await callDelete("1");
    expect(res.status).toBe(200);
    expect(snapshotRoundWithdrawal).toHaveBeenCalledWith({ tournamentId: "t1", roundId: "round-1", allRounds: true });
    expect(fireRoundWithdrawn).toHaveBeenCalledWith(WITHDRAWN);
  });

  test("a refused delete sends nothing", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    const res = await callDelete("2");
    expect(res.status).toBe(400);
    expect(fireRoundWithdrawn).not.toHaveBeenCalled();
  });

  test("a delete lost to a concurrent one (404) sends nothing", async () => {
    transaction.mockResolvedValueOnce(false);
    const res = await callDelete();
    expect(res.status).toBe(404);
    expect(fireRoundWithdrawn).not.toHaveBeenCalled();
  });
});

describe("DELETE round — schedule-package branches", () => {
  test("standard ROUND_ROBIN: deletes ALL rounds and resets the tournament to SETUP", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "COMPLETED" });
    const res = await callDelete("1");
    expect(res.status).toBe(200);
    expect(txRoundDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(res.body).toEqual({ success: true, scope: "package" });
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "SETUP", completedAt: null },
    });
    expect(txRoundDelete).not.toHaveBeenCalled();
  });

  test("manual ROUND_ROBIN: deletes only the addressed round (even a COMPLETED one)", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "manual" });
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "COMPLETED" });
    const res = await callDelete("2");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-2" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
  });

  test("WAM: deletes ALL rounds and resets to SETUP", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "WAM", rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "COMPLETED" });
    const res = await callDelete("1");
    expect(res.status).toBe(200);
    expect(txRoundDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "SETUP", completedAt: null },
    });
  });

  test("RR_TEAM standard: deletes ALL rounds; RR_TEAM manual: single round", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "RR_TEAM", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED" });
    await callDelete("1");
    expect(txRoundDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });

    vi.clearAllMocks();
    mockAuth.mockResolvedValue({
      permission: "OWNER",
      session: { user: { id: "u1" } },
    } as never);
    tournamentFindUnique.mockResolvedValue({ type: "RR_TEAM", rrMode: "manual" });
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    txRoundCount.mockResolvedValue(1);
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        // Single scope: lockRoundForDelete answers the round's status.
        $queryRaw: async () => [{ status: "PAIRED" }],
        round: {
          delete: txRoundDelete,
          deleteMany: txRoundDeleteMany,
          count: txRoundCount,
        },
        tournament: { update: txTournamentUpdate },
        onlineGame: { count: txOnlineGameCount },
      })
    );
    await callDelete("2");
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-2" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
  });

  test("SWISS_TEAM: COMPLETED round is rejected, non-latest round is rejected", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "COMPLETED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    let res = await callDelete("3");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("cannotDeleteCompletedRound");

    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    res = await callDelete("2");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("canOnlyDeleteLatestRound");
    expect(txRoundDelete).not.toHaveBeenCalled();
  });
});
describe("DELETE round — online play (ONLINE_GAMES_RUNNING)", () => {
  const RUNNING = { in: ["ACTIVE", "PAUSED"] };

  test("a running or paused game of the round → 409, no backup, no transaction", async () => {
    onlineGameCount.mockResolvedValue(2);
    const res = await callDelete("3");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "ONLINE_GAMES_RUNNING",
      error: "deleteRoundOnlineGamesRunning",
      block: { overridable: false, workarounds: [expect.objectContaining({ id: "openOnline" })] },
    });
    expect(onlineGameCount).toHaveBeenCalledWith({ where: { roundId: "round-3", status: RUNNING } });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("a game started while the delete waited for the round lock → 409, nothing deleted, no audit", async () => {
    txOnlineGameCount.mockResolvedValue(1);
    const res = await callDelete("3");
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ONLINE_GAMES_RUNNING");
    expect(txOnlineGameCount).toHaveBeenCalledWith({ where: { roundId: "round-3", status: RUNNING } });
    expect(txRoundDelete).not.toHaveBeenCalled();
    expect(mockAudit).not.toHaveBeenCalled();
  });

  test("package scope counts the games of every round of the tournament", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    onlineGameCount.mockResolvedValue(1);
    const res = await callDelete("2");
    expect(res.status).toBe(409);
    expect(onlineGameCount).toHaveBeenCalledWith({ where: { tournamentId: "t1", status: RUNNING } });
  });

  test("finished and aborted games do not count: the round goes, its games by cascade", async () => {
    const res = await callDelete("3");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-3" } });
  });
});

describe("DELETE round — audit integrity", () => {
  test("a REJECTED delete (non-latest round) must NOT write a ROUND_DELETED audit row", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    const res = await callDelete("2");
    expect(res.status).toBe(400);
    // Nothing was deleted, so the audit log must not claim a deletion.
    expect(mockAudit).not.toHaveBeenCalled();
  });

  test("a REJECTED SWISS_TEAM delete (completed round) must NOT write a ROUND_DELETED audit row", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "COMPLETED" });
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    const res = await callDelete("3");
    expect(res.status).toBe(400);
    expect(mockAudit).not.toHaveBeenCalled();
  });
});

/** A round row as the deletion reads the tournament's rounds. */
function scheduleRound(
  n: number,
  status: string,
  opts: { manual?: boolean; empty?: boolean; team?: boolean } = {},
) {
  const rows = opts.empty ? [] : [{ isManual: opts.manual === true }, { isManual: opts.manual === true }];
  return {
    id: `round-${n}`,
    roundNumber: n,
    status,
    stageId: "s0",
    pairings: opts.team ? [] : rows,
    teamPairings: opts.team ? rows : [],
  };
}

describe("DELETE round — the schedule with results, a hand-made extra round (Phase 2 leftover)", () => {
  const schedule = [
    scheduleRound(1, "COMPLETED"),
    scheduleRound(2, "COMPLETED"),
    scheduleRound(3, "PAIRED"),
  ];

  test.each([
    ["ROUND_ROBIN", "standard"],
    ["RR_TEAM", "standard"],
    ["WAM", null],
  ])("%s: deleting a schedule that holds results answers an explained, acceptable block", async (type, rrMode) => {
    tournamentFindUnique.mockResolvedValue({ type, rrMode });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED" });
    roundFindMany.mockResolvedValue(schedule);
    const res = await callDelete("3");
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { code: string; overridable: boolean; ack: string } };
    expect(body.code).toBe("DELETE_SCHEDULE_WITH_RESULTS");
    expect(body.block).toMatchObject({
      code: "DELETE_SCHEDULE_WITH_RESULTS",
      overridable: true,
      ack: "DELETE_SCHEDULE_WITH_RESULTS",
    });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
    expect(txRoundDelete).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockAudit).not.toHaveBeenCalled();
  });

  test("accepted with ?ack=: backup first, the whole schedule goes, BLOCK_OVERRIDDEN in the transaction", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED" });
    roundFindMany.mockResolvedValue(schedule);
    const res = await callDelete("3", { query: "?ack=DELETE_SCHEDULE_WITH_RESULTS" });
    expect(res.status).toBe(200);
    expect(mockBackup).toHaveBeenCalledWith("t1", "ROUND_DELETION", 3);
    expect(txRoundDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "BLOCK_OVERRIDDEN",
        meta: expect.objectContaining({
          block: "DELETE_SCHEDULE_WITH_RESULTS",
          action: "deleteRound",
          roundsWithResults: 2,
        }),
      }),
      expect.anything(),
    );
    expect(mockAudit).toHaveBeenCalledWith(expect.objectContaining({ type: "ROUND_DELETED" }), expect.anything());
  });

  test("accepted in the body (acknowledge[])", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "WAM", rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "COMPLETED" });
    roundFindMany.mockResolvedValue(schedule);
    const res = await callDelete("1", { body: { acknowledge: ["DELETE_SCHEDULE_WITH_RESULTS"] } });
    expect(res.status).toBe(200);
    expect(txRoundDeleteMany).toHaveBeenCalled();
  });

  test("a schedule without any result is deleted as before, no block", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED" });
    roundFindMany.mockResolvedValue([scheduleRound(1, "PAIRED"), scheduleRound(2, "PAIRED")]);
    const res = await callDelete("1");
    expect(res.status).toBe(200);
    expect(txRoundDeleteMany).toHaveBeenCalled();
  });

  test.each([
    ["ROUND_ROBIN", "standard", false],
    ["WAM", null, false],
    ["RR_TEAM", "standard", true],
  ])(
    "%s: the hand-made extra round after the schedule is deleted on its own, played rounds stay",
    async (type, rrMode, team) => {
      tournamentFindUnique.mockResolvedValue({ type, rrMode });
      roundFindUnique.mockResolvedValue({ id: "round-4", roundNumber: 4, status: "PAIRED" });
      roundFindFirst.mockResolvedValue({ id: "round-4", roundNumber: 4 });
      roundFindMany.mockResolvedValue([
        scheduleRound(1, "COMPLETED", { team }),
        scheduleRound(2, "COMPLETED", { team }),
        scheduleRound(3, "COMPLETED", { team }),
        scheduleRound(4, "PAIRED", { manual: true, team }),
      ]);
      const res = await callDelete("4");
      expect(res.status).toBe(200);
      expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-4" } });
      expect(txRoundDeleteMany).not.toHaveBeenCalled();
    },
  );

  test("an empty hand-made round is deleted on its own too", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-4", roundNumber: 4, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-4", roundNumber: 4 });
    roundFindMany.mockResolvedValue([scheduleRound(3, "COMPLETED"), scheduleRound(4, "PAIRED", { empty: true })]);
    const res = await callDelete("4");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-4" } });
  });

  test("two hand-made extra rounds: the earlier one is refused (latest first)", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-4", roundNumber: 4, status: "COMPLETED" });
    roundFindFirst.mockResolvedValue({ id: "round-5", roundNumber: 5 });
    roundFindMany.mockResolvedValue([
      scheduleRound(3, "COMPLETED"),
      scheduleRound(4, "COMPLETED", { manual: true }),
      scheduleRound(5, "PAIRED", { manual: true }),
    ]);
    const res = await callDelete("4");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("canOnlyDeleteLatestRound");
    expect(txRoundDelete).not.toHaveBeenCalled();
  });

  test("a pipeline (rounds in two stages) deletes on its own, latest first — never both stages", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindUnique.mockResolvedValue({ id: "round-4", roundNumber: 4, status: "PAIRED" });
    roundFindFirst.mockResolvedValue({ id: "round-4", roundNumber: 4 });
    roundFindMany.mockResolvedValue([scheduleRound(3, "COMPLETED"), { ...scheduleRound(4, "PAIRED"), stageId: "s1" }]);
    const res = await callDelete("4");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-4" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
  });
});

describe("DELETE round — a converted tournament (Phase 3)", () => {
  const stamped = (n: number, status: string, pairingSystem: string | null, stageId = "s0") => ({
    ...scheduleRound(n, status),
    pairingSystem,
    stageId,
  });

  test("Swiss → round robin (manual): any round, but latest first — never a round in the middle", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "manual" });
    roundFindMany.mockResolvedValue([
      stamped(1, "COMPLETED", "SWISS"),
      stamped(2, "COMPLETED", "SWISS"),
      stamped(3, "PAIRED", "ROUND_ROBIN"),
    ]);
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });

    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "COMPLETED" });
    let res = await callDelete("2");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("canOnlyDeleteLatestRound");

    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED" });
    res = await callDelete("3");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-3" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
  });

  test("round robin with an appended knockout stage: a completed bracket round is refused like any knockout round", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindMany.mockResolvedValue([
      stamped(1, "COMPLETED", "ROUND_ROBIN"),
      stamped(2, "COMPLETED", "ROUND_ROBIN"),
      stamped(3, "COMPLETED", "KNOCKOUT", "s1"),
    ]);
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "COMPLETED", pairingSystem: "KNOCKOUT" });
    const res = await callDelete("3");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("cannotDeleteCompletedRound");
  });

  test("…while its paired, unplayed bracket round goes on its own", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "ROUND_ROBIN", rrMode: "standard" });
    roundFindMany.mockResolvedValue([
      stamped(1, "COMPLETED", "ROUND_ROBIN"),
      stamped(2, "COMPLETED", "ROUND_ROBIN"),
      stamped(3, "PAIRED", "KNOCKOUT", "s1"),
    ]);
    roundFindFirst.mockResolvedValue({ id: "round-3", roundNumber: 3 });
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED", pairingSystem: "KNOCKOUT" });
    const res = await callDelete("3");
    expect(res.status).toBe(200);
    expect(txRoundDelete).toHaveBeenCalledWith({ where: { id: "round-3" } });
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
  });
});
