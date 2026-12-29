/**
 * DELETE /api/tournaments/[id]/rounds/[roundNumber] — two deletions of the
 * same round at once (double click, two tabs), a writer that changes the
 * round while the delete waits for it, and the global round lock order
 * (src/lib/rounds/lock.ts).
 *
 * - The loser of the race answers the route's existing 404 `roundNotFound`
 *   (not a P2025 500) and writes nothing.
 * - The ROUND_DELETED audit entry is written inside the deletion
 *   transaction, after the deletion succeeded: a lost race leaves no entry
 *   for a deletion that did not happen.
 * - The round lock comes first (single scope: the round row FOR UPDATE;
 *   package scope: every round ascending), the guards are repeated on what
 *   it shows, then the deletion; the FIDE break-glass revoke (Tournament
 *   row) comes last.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/backup", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return { createAutoBackup: vi.fn(async (...a: unknown[]) => recorder.record("createAutoBackup", a)) };
});
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, tx?: unknown) => recorder.recordAudit(args, tx)),
    userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
  };
});
vi.mock("@/lib/tournament-status", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    syncTournamentStatus: vi.fn(async (...a: unknown[]) => {
      recorder.record("syncTournamentStatus", a);
      return null;
    }),
  };
});
vi.mock("@/lib/fide-mode", async (importOriginal) => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    ...(await importOriginal<typeof import("@/lib/fide-mode")>()),
    revokeFideMode: vi.fn(async (tx: unknown, ...rest: unknown[]) =>
      recorder.record("revokeFideMode", [recorder.isTx(tx) ? "tx" : "no tx", ...rest]),
    ),
  };
});

import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

type Res = { body: Record<string, unknown>; status: number };

function setup(opts: {
  type: string;
  rrMode?: string;
  fideMode?: string;
  recorded?: number;
  lockedRoundIds?: string[];
  /** What the single-scope round lock returns; `null` = the row is gone. */
  lockedStatus?: string | null;
}) {
  recorder.reset();
  recorder.on("db.round.findUnique", () => ({ id: "round-3", roundNumber: 3, status: "PAIRED" }));
  recorder.on("db.tournament.findUnique", () => ({
    type: opts.type,
    rrMode: opts.rrMode ?? "standard",
    fideMode: opts.fideMode ?? "NONE",
  }));
  recorder.on("db.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));
  recorder.on("db.pairing.count", () => opts.recorded ?? 0);
  recorder.on("tx.round.count", () => 2);
  recorder.on("round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));
  recorder.on("tx.round.findUnique", () => ({ status: "PAIRED" }));
  recorder.on("tx.$queryRaw", (sql: unknown) =>
    String(sql).includes('WHERE "id" = ?')
      ? opts.lockedStatus === null
        ? []
        : [{ status: opts.lockedStatus ?? "PAIRED" }]
      : (opts.lockedRoundIds ?? ["round-1", "round-2", "round-3"]).map((id) => ({ id })),
  );
}

async function del(body?: unknown): Promise<Res> {
  const { DELETE } = await import("../route");
  return (await DELETE(
    { json: () => (body === undefined ? Promise.reject(new SyntaxError("no body")) : Promise.resolve(body)) } as unknown as Request,
    { params: Promise.resolve({ id: "t1", roundNumber: "3" }) },
  )) as unknown as Res;
}

beforeEach(() => vi.clearAllMocks());

describe("DELETE round — the loser of a concurrent double delete", () => {
  test("single scope (SWISS): the round is already gone → 404 roundNotFound, no audit entry, no status sync", async () => {
    setup({ type: "SWISS", lockedStatus: null });

    const res = await del();

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => l.startsWith("logAudit"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("syncTournamentStatus"))).toBe(false);
  });

  test("package scope (ROUND_ROBIN): the round is no longer among the locked rounds → 404, nothing deleted, no audit", async () => {
    setup({ type: "ROUND_ROBIN", lockedRoundIds: [] });

    const res = await del();

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => l.startsWith("tx.round.deleteMany"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("tx.tournament.update"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("logAudit"))).toBe(false);
  });

  test("break-glass: the round is already gone → 404, FIDE mode not revoked", async () => {
    setup({ type: "SWISS", fideMode: "ACTIVE", recorded: 3, lockedStatus: null });

    const res = await del({ breakGlass: true });

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => l.startsWith("revokeFideMode"))).toBe(false);
  });
});

describe("DELETE round — the winner", () => {
  test("ROUND_DELETED is written inside the transaction, after the deletion", async () => {
    setup({ type: "SWISS" });

    const res = await del();

    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    const commit = recorder.log.indexOf("db.$transaction:commit");
    const audit = recorder.log.indexOf("logAudit ROUND_DELETED (tx)");
    expect(audit).toBeGreaterThan(recorder.log.indexOf('tx.round.delete {"where":{"id":"round-3"}}'));
    expect(audit).toBeGreaterThan(begin);
    expect(audit).toBeLessThan(commit);
  });

  test("break-glass: the round row is locked first, deleted, the revoke (Tournament row) last", async () => {
    setup({ type: "SWISS", fideMode: "ACTIVE", recorded: 3 });

    const res = await del({ breakGlass: true });

    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log[begin + 1]).toBe('tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]');
    const deletion = recorder.log.indexOf('tx.round.delete {"where":{"id":"round-3"}}');
    expect(deletion).toBeGreaterThan(begin + 1);
    expect(recorder.log.findIndex((l) => l.startsWith("revokeFideMode"))).toBeGreaterThan(deletion);
  });
});

/**
 * R1: the guards ran on the pre-transaction read only. A result that
 * completed the round (or a first recorded result in FIDE mode, or a newer
 * round) committed while the delete waited for the round would not be seen:
 * the delete removed a round the pre-check would have refused. The round is
 * now locked first (single scope: its own row FOR UPDATE; package scope:
 * every round ascending), the guards run again on what the lock shows, and a
 * changed verdict answers the pre-check's own 4xx with nothing deleted.
 */
describe("DELETE round — guards repeated under the round lock", () => {
  const LOCK_ONE = 'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]';

  function lockAnswers(lockedStatus: string | null) {
    recorder.on("tx.$queryRaw", (sql: unknown) =>
      String(sql).includes('WHERE "id" = ?')
        ? lockedStatus === null
          ? []
          : [{ status: lockedStatus }]
        : [{ id: "round-1" }, { id: "round-2" }, { id: "round-3" }],
    );
  }
  const deletedSomething = () =>
    recorder.log.some((l) => l.startsWith("tx.round.delete") || l.startsWith("tx.round.deleteMany"));

  test("single scope: the round row is locked (FOR UPDATE) before anything else in the transaction", async () => {
    setup({ type: "SWISS" });
    lockAnswers("PAIRED");
    recorder.on("tx.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));

    const res = await del();

    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log[begin + 1]).toBe(LOCK_ONE);
    expect(recorder.log.indexOf('tx.round.delete {"where":{"id":"round-3"}}')).toBeGreaterThan(begin + 1);
  });

  test("SWISS: the round was completed while the delete waited → 400 cannotDeleteCompletedRound, nothing deleted", async () => {
    setup({ type: "SWISS" });
    lockAnswers("COMPLETED");

    const res = await del();

    expect(res).toEqual({ status: 400, body: { error: "cannotDeleteCompletedRound" } });
    expect(deletedSomething()).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("logAudit"))).toBe(false);
    expect(recorder.log).toContain("db.$transaction:rollback");
    expect(recorder.log.some((l) => l.startsWith("syncTournamentStatus"))).toBe(false);
  });

  test("SWISS: a newer round exists under the lock → 400 canOnlyDeleteLatestRound, read on the transaction", async () => {
    setup({ type: "SWISS" });
    lockAnswers("PAIRED");
    recorder.on("tx.round.findFirst", () => ({ id: "round-4", roundNumber: 4 }));

    const res = await del();

    expect(res).toEqual({ status: 400, body: { error: "canOnlyDeleteLatestRound" } });
    expect(deletedSomething()).toBe(false);
    const lock = recorder.log.indexOf(LOCK_ONE);
    const latest = recorder.log.findIndex((l) => l.startsWith("tx.round.findFirst"));
    expect(lock).toBeGreaterThan(-1);
    expect(latest).toBeGreaterThan(lock);
    expect(recorder.log[latest]).toBe(
      'tx.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}',
    );
  });

  test("SWISS_TEAM: completed under the lock → 400 cannotDeleteCompletedRound", async () => {
    setup({ type: "SWISS_TEAM" });
    lockAnswers("COMPLETED");
    recorder.on("tx.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));

    const res = await del();

    expect(res).toEqual({ status: 400, body: { error: "cannotDeleteCompletedRound" } });
    expect(deletedSomething()).toBe(false);
  });

  test("FIDE mode: the pre-read saw no recorded result, the lock shows one → 409 FIDE_MODE_LOCKED, nothing deleted, not revoked", async () => {
    setup({ type: "SWISS", fideMode: "ACTIVE", recorded: 0 });
    lockAnswers("IN_PROGRESS");
    recorder.on("tx.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));
    recorder.on("tx.pairing.count", () => 1);

    const res = await del();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "fideModeActionBlocked", code: "FIDE_MODE_LOCKED" });
    expect(deletedSomething()).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("revokeFideMode"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("logAudit"))).toBe(false);
    const lock = recorder.log.indexOf(LOCK_ONE);
    const count = recorder.log.findIndex((l) => l.startsWith("tx.pairing.count"));
    expect(lock).toBeGreaterThan(-1);
    expect(count).toBeGreaterThan(lock);
  });

  test("FIDE mode with a confirmed break-glass: no second count, the revoke follows the deletion", async () => {
    setup({ type: "SWISS", fideMode: "ACTIVE", recorded: 2 });
    lockAnswers("IN_PROGRESS");
    recorder.on("tx.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));

    const res = await del({ breakGlass: true });

    expect(res.status).toBe(200);
    expect(recorder.log.some((l) => l.startsWith("tx.pairing.count"))).toBe(false);
    expect(recorder.log.findIndex((l) => l.startsWith("revokeFideMode"))).toBeGreaterThan(
      recorder.log.indexOf('tx.round.delete {"where":{"id":"round-3"}}'),
    );
  });

  test("single scope: the lock finds no row (deleted meanwhile) → 404 roundNotFound, nothing written", async () => {
    setup({ type: "SWISS" });
    lockAnswers(null);

    const res = await del();

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(deletedSomething()).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("logAudit"))).toBe(false);
  });

  test("package scope: every round locked, then the Tournament row, then the addressed round's status read on the transaction, then the guards", async () => {
    setup({ type: "ROUND_ROBIN" });
    recorder.on("tx.round.findUnique", () => ({ status: "COMPLETED" }));

    const res = await del();

    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log.slice(begin + 1, begin + 7)).toEqual([
      'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]',
      'tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]',
      'tx.round.findUnique {"select":["status"],"where":{"id":"round-3"}}',
      // Online play: the running games of every round, under the locks (ONLINE_GAMES_RUNNING).
      'tx.onlineGame.count {"where":{"status":{"in":["ACTIVE","PAUSED"]},"tournamentId":"t1"}}',
      // The package deletion's DELETE_SCHEDULE_WITH_RESULTS re-check on the
      // locked rounds (docs/plans/arbiter-flexibility.md, Phase 3).
      'tx.round.findMany {"select":["id"],"where":{"status":{"in":["IN_PROGRESS","COMPLETED"]},"tournamentId":"t1"}}',
      'tx.round.deleteMany {"where":{"tournamentId":"t1"}}',
    ]);
  });

  test("the audit entry records the status as locked", async () => {
    setup({ type: "SWISS" });
    lockAnswers("IN_PROGRESS");
    recorder.on("tx.round.findFirst", () => ({ id: "round-3", roundNumber: 3 }));
    const { logAudit } = await import("@/lib/audit");

    await del();

    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ before: { roundNumber: 3, status: "IN_PROGRESS" } });
  });
});
