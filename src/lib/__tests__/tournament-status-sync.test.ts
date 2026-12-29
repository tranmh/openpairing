import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * syncTournamentStatus previously had zero tests — only the pure
 * decideTournamentStatus half was covered. Pins:
 *  - knockout types are a no-op (they manage COMPLETED themselves) unless a
 *    decided bracket has an open round again (the reopen direction;
 *    route-characterization/round-reopen-force pins it end to end),
 *  - missing tournament → null, nothing written,
 *  - unchanged status → NO update and NO audit row (idempotence),
 *  - changed status → update + SYSTEM-actor audit row with before/after,
 *  - the provided transaction client is used for every db call.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    round: { count: vi.fn() },
    stage: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {}),
  systemActor: vi.fn((label: string) => ({ kind: "SYSTEM", label })),
}));

vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { syncTournamentStatus } from "../tournament-status";

const findUnique = vi.mocked(db.tournament.findUnique);
const update = vi.mocked(db.tournament.update);
const count = vi.mocked(db.round.count);
const stageFindMany = vi.mocked(db.stage.findMany);
const mockLogAudit = vi.mocked(logAudit);

beforeEach(() => {
  vi.clearAllMocks();
  // Default: single implicit stage → legacy round-count semantics apply.
  stageFindMany.mockResolvedValue([{ status: "ACTIVE" }] as never);
});

function tournament(over: Partial<{ type: string; rounds: number; status: string }> = {}) {
  return { type: "SWISS", rounds: 5, status: "IN_PROGRESS", ...over } as never;
}

describe("syncTournamentStatus", () => {
  test("returns null and touches nothing when the tournament is missing", async () => {
    findUnique.mockResolvedValue(null as never);
    expect(await syncTournamentStatus("ghost")).toBeNull();
    expect(count).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])(
    "no-ops for knockout type %s (they manage COMPLETED themselves)",
    async (type) => {
      findUnique.mockResolvedValue(tournament({ type }));
      expect(await syncTournamentStatus("t1")).toBeNull();
      expect(count).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(mockLogAudit).not.toHaveBeenCalled();
    },
  );

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])(
    "a COMPLETED %s without an open round stays COMPLETED (the generation completed it)",
    async (type) => {
      findUnique.mockResolvedValue(tournament({ type, status: "COMPLETED" }));
      stageFindMany.mockResolvedValue([{ id: "s0", status: "COMPLETED", pairingSystem: type }] as never);
      count.mockResolvedValue(0 as never);
      expect(await syncTournamentStatus("t1")).toBeNull();
      expect(update).not.toHaveBeenCalled();
      expect(mockLogAudit).not.toHaveBeenCalled();
    },
  );

  // Final review, finding 8: decided by the lone stage's system in effect.
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"])(
    "a lone %s stage under type SWISS is a bracket: no round-count completion",
    async (pairingSystem) => {
      findUnique.mockResolvedValue(tournament({ type: "SWISS", rounds: 2, status: "IN_PROGRESS" }));
      stageFindMany.mockResolvedValue([{ status: "ACTIVE", pairingSystem }] as never);
      count.mockResolvedValue(2 as never);
      expect(await syncTournamentStatus("t1")).toBeNull();
      expect(update).not.toHaveBeenCalled();
    },
  );

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "processes non-knockout type %s",
    async (type) => {
      findUnique.mockResolvedValue(tournament({ type, rounds: 2, status: "IN_PROGRESS" }));
      count.mockResolvedValue(2 as never);
      update.mockResolvedValue({} as never);
      expect(await syncTournamentStatus("t1")).toBe("COMPLETED");
    },
  );

  test("counts only COMPLETED rounds of THIS tournament", async () => {
    findUnique.mockResolvedValue(tournament());
    count.mockResolvedValue(3 as never);
    await syncTournamentStatus("t1");
    expect(count).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
    });
  });

  test("unchanged status: returns it WITHOUT writing an update or an audit row", async () => {
    findUnique.mockResolvedValue(tournament({ rounds: 5, status: "IN_PROGRESS" }));
    count.mockResolvedValue(3 as never);
    expect(await syncTournamentStatus("t1")).toBe("IN_PROGRESS");
    expect(update).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test("transition to COMPLETED persists and writes a SYSTEM audit row with before/after", async () => {
    findUnique.mockResolvedValue(tournament({ rounds: 5, status: "IN_PROGRESS" }));
    count.mockResolvedValue(5 as never);
    update.mockResolvedValue({} as never);

    expect(await syncTournamentStatus("t1")).toBe("COMPLETED");

    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const [event, client] = mockLogAudit.mock.calls[0];
    expect(event).toMatchObject({
      tournamentId: "t1",
      actor: { kind: "SYSTEM", label: "auto-status" },
      type: "TOURNAMENT_STATUS_CHANGED",
      entity: { type: "tournament", id: "t1" },
      before: { status: "IN_PROGRESS" },
      after: { status: "COMPLETED" },
      meta: { auto: true, completedRounds: 5, totalRounds: 5 },
    });
    expect(client).toBe(db);
  });

  test("reopening a round reverts COMPLETED → IN_PROGRESS and audits it", async () => {
    findUnique.mockResolvedValue(tournament({ rounds: 5, status: "COMPLETED" }));
    count.mockResolvedValue(4 as never);
    update.mockResolvedValue({} as never);

    expect(await syncTournamentStatus("t1")).toBe("IN_PROGRESS");
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", completedAt: null },
    });
    expect(mockLogAudit.mock.calls[0][0]).toMatchObject({
      before: { status: "COMPLETED" },
      after: { status: "IN_PROGRESS" },
    });
  });

  describe("multi-stage pipelines (stage statuses are the source of truth)", () => {
    test("does NOT complete the tournament when the qualifier's rounds are done but a later stage is open (e2e repro)", async () => {
      findUnique.mockResolvedValue(tournament({ rounds: 4, status: "IN_PROGRESS" }));
      stageFindMany.mockResolvedValue([
        { status: "COMPLETED" },
        { status: "PENDING" },
      ] as never);
      // Tournament-wide completed rounds >= tournament.rounds — the exact
      // premature-COMPLETED condition the e2e run caught.
      count.mockResolvedValue(4 as never);

      expect(await syncTournamentStatus("t1")).toBe("IN_PROGRESS");
      expect(update).not.toHaveBeenCalled();
      expect(mockLogAudit).not.toHaveBeenCalled();
    });

    test("completes the tournament once every stage is COMPLETED", async () => {
      findUnique.mockResolvedValue(tournament({ rounds: 4, status: "IN_PROGRESS" }));
      stageFindMany.mockResolvedValue([
        { status: "COMPLETED" },
        { status: "COMPLETED" },
      ] as never);
      update.mockResolvedValue({} as never);

      expect(await syncTournamentStatus("t1")).toBe("COMPLETED");
      expect(update).toHaveBeenCalledWith({
        where: { id: "t1" },
        data: { status: "COMPLETED", completedAt: expect.any(Date) },
      });
      expect(mockLogAudit.mock.calls[0][0]).toMatchObject({
        before: { status: "IN_PROGRESS" },
        after: { status: "COMPLETED" },
        meta: { auto: true, multiStage: true },
      });
    });

    test("reverts COMPLETED → IN_PROGRESS when a stage is reopened", async () => {
      findUnique.mockResolvedValue(tournament({ rounds: 4, status: "COMPLETED" }));
      stageFindMany.mockResolvedValue([
        { status: "COMPLETED" },
        { status: "ACTIVE" },
      ] as never);
      update.mockResolvedValue({} as never);

      expect(await syncTournamentStatus("t1")).toBe("IN_PROGRESS");
    });

    test("multi-stage path never counts rounds (stage statuses decide alone)", async () => {
      findUnique.mockResolvedValue(tournament({ rounds: 4, status: "IN_PROGRESS" }));
      stageFindMany.mockResolvedValue([
        { status: "ACTIVE" },
        { status: "PENDING" },
      ] as never);

      await syncTournamentStatus("t1");
      expect(count).not.toHaveBeenCalled();
    });

    test("multi-stage KO-typed tournaments still no-op (KO manages itself)", async () => {
      findUnique.mockResolvedValue(tournament({ type: "KNOCKOUT", status: "IN_PROGRESS" }));
      stageFindMany.mockResolvedValue([
        { status: "COMPLETED" },
        { status: "ACTIVE" },
      ] as never);
      expect(await syncTournamentStatus("t1")).toBeNull();
      expect(update).not.toHaveBeenCalled();
    });
  });

  test("uses the provided transaction client for every call (atomicity)", async () => {
    const tx = {
      tournament: {
        findUnique: vi.fn().mockResolvedValue(tournament({ rounds: 1, status: "IN_PROGRESS" })),
        update: vi.fn().mockResolvedValue({}),
      },
      round: { count: vi.fn().mockResolvedValue(1) },
      stage: { findMany: vi.fn().mockResolvedValue([{ status: "ACTIVE" }]) },
    };

    expect(await syncTournamentStatus("t1", tx as never)).toBe("COMPLETED");

    expect(tx.tournament.findUnique).toHaveBeenCalledTimes(1);
    expect(tx.round.count).toHaveBeenCalledTimes(1);
    expect(tx.tournament.update).toHaveBeenCalledTimes(1);
    // The default db client must be untouched.
    expect(findUnique).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    // And the audit row is written through the SAME tx client.
    expect(mockLogAudit.mock.calls[0][1]).toBe(tx);
  });

  test("SETUP with no completed rounds stays SETUP without writes", async () => {
    findUnique.mockResolvedValue(tournament({ status: "SETUP" }));
    count.mockResolvedValue(0 as never);
    expect(await syncTournamentStatus("t1")).toBe("SETUP");
    expect(update).not.toHaveBeenCalled();
  });
});

// docs/plans/player-journey-bundle.md, D2: reaching COMPLETED syncs the
// players' badges (fire-and-forget, after the write) — only when this call
// runs on `db`: a caller that passes its transaction fires after its commit.
describe("syncTournamentStatus — the completion hook", () => {
  test.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s: a transition to COMPLETED on db fires it once",
    async (type) => {
      findUnique.mockResolvedValue(tournament({ type, status: "IN_PROGRESS", rounds: 5 }));
      count.mockResolvedValue(5 as never);
      expect(await syncTournamentStatus("t1")).toBe("COMPLETED");
      expect(fireTournamentCompleted).toHaveBeenCalledWith("t1");
      expect(fireTournamentCompleted).toHaveBeenCalledTimes(1);
    },
  );

  test("a multi-stage pipeline completing fires it", async () => {
    findUnique.mockResolvedValue(tournament({ status: "IN_PROGRESS" }));
    stageFindMany.mockResolvedValue([{ status: "COMPLETED" }, { status: "COMPLETED" }] as never);
    await syncTournamentStatus("t1");
    expect(fireTournamentCompleted).toHaveBeenCalledWith("t1");
  });

  test("already COMPLETED, or reopened: nothing fires", async () => {
    findUnique.mockResolvedValue(tournament({ status: "COMPLETED" }));
    count.mockResolvedValue(5 as never);
    await syncTournamentStatus("t1");
    count.mockResolvedValue(4 as never);
    await syncTournamentStatus("t1");
    expect(fireTournamentCompleted).not.toHaveBeenCalled();
  });

  test("inside a caller's transaction: not fired (the caller fires after its commit)", async () => {
    const tx = {
      tournament: { findUnique: vi.fn(async () => tournament({ status: "IN_PROGRESS" })), update: vi.fn() },
      round: { count: vi.fn(async () => 5) },
      stage: { findMany: vi.fn(async () => [{ status: "ACTIVE" }]) },
    };
    expect(await syncTournamentStatus("t1", tx as never)).toBe("COMPLETED");
    expect(fireTournamentCompleted).not.toHaveBeenCalled();
  });

  test("imported: true (an import) fires nothing", async () => {
    findUnique.mockResolvedValue(tournament({ status: "IN_PROGRESS" }));
    count.mockResolvedValue(5 as never);
    await syncTournamentStatus("t1", db, { imported: true });
    expect(fireTournamentCompleted).not.toHaveBeenCalled();
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])(
    "%s does not complete here (its hook is completeDecidedBracketStage's)",
    async (type) => {
      findUnique.mockResolvedValue(tournament({ type }));
      await syncTournamentStatus("t1");
      expect(fireTournamentCompleted).not.toHaveBeenCalled();
    },
  );
});

// The completion clock (Tournament.completedAt): the mail cron selects on it.
describe("syncTournamentStatus — completedAt", () => {
  test("reaching COMPLETED stamps completedAt in the same write", async () => {
    findUnique.mockResolvedValue(tournament({ status: "IN_PROGRESS" }));
    count.mockResolvedValue(5 as never);
    await syncTournamentStatus("t1");
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
  });

  test("leaving COMPLETED clears it", async () => {
    findUnique.mockResolvedValue(tournament({ status: "COMPLETED" }));
    count.mockResolvedValue(4 as never);
    await syncTournamentStatus("t1");
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", completedAt: null },
    });
  });

  test("an import that lands on COMPLETED does not stamp it (an import is not a finish) and clears a stale one", async () => {
    // Final review, finding 3: a stale stamp (a restore that left COMPLETED
    // without clearing it) would make the cron mail for the import.
    findUnique.mockResolvedValue(tournament({ status: "IN_PROGRESS" }));
    count.mockResolvedValue(5 as never);
    await syncTournamentStatus("t1", db, { imported: true });
    expect(update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "COMPLETED", completedAt: null } });
  });
});
