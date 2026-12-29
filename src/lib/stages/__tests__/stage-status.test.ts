import { describe, test, expect, vi } from "vitest";

/**
 * Stage status flips. These run inside the SAME transaction as the round the
 * rounds route creates, so they must be minimal (no Stage write when nothing
 * changes) and must never widen what that transaction touches beyond the
 * Tournament row lock below.
 *
 * `markStageActive` is the Tournament step of every round-creating
 * transaction (global lock order, src/lib/rounds/lock.ts: Tournament row,
 * then Stage rows): it locks the Tournament row and refuses when the
 * tournament's type is no longer the one the generation dispatched on — a
 * type conversion committed while the generation ran (the conversion repeats
 * its "no started round" guard after its own Tournament/Stage writes, so one
 * of the two always refuses).
 */

import { markStageActive, markStageCompleted } from "@/lib/stages/stage-status";

const T = { id: "t1", type: "SWISS" as const, participantIds: null, predecessorRoundId: null };

function tx(
  committedType: string | null = "SWISS",
  /** Player rows as committed: an id (active) or `{ id, active }`. */
  players: (string | { id: string; active: boolean })[] = [],
  rounds: string[] = [],
  status = "IN_PROGRESS",
) {
  const order: string[] = [];
  const t = {
    order,
    tournament: {
      update: vi.fn(async (arg: unknown) => {
        order.push(`tournament.update ${JSON.stringify(arg)}`);
      }),
    },
    player: {
      findMany: vi.fn(async (arg: unknown) => {
        order.push(`player.findMany ${JSON.stringify(arg)}`);
        return players.map((p) => (typeof p === "string" ? { id: p, active: true } : p));
      }),
    },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?").replace(/\s+/g, " ").trim();
      order.push(`$queryRaw ${sql} ${JSON.stringify(values)}`);
      if (sql.includes('FROM "Round"')) return rounds.filter((id) => values.includes(id)).map((id) => ({ id }));
      if (sql.startsWith('SELECT "status" FROM "Tournament"')) return committedType === null ? [] : [{ status }];
      return committedType === null ? [] : [{ type: committedType }];
    }),
    stage: {
      update: vi.fn(async () => {
        order.push("stage.update");
      }),
    },
    // Round-1 rows of a newly withdrawn player (the withdrawn re-check).
    pairing: {
      count: vi.fn(async () => seats.games),
      findMany: vi.fn(async () => seats.byes),
    },
    boardPairing: { count: vi.fn(async () => 0) },
    excludedRound: { count: vi.fn(async () => seats.requested) },
  };
  return t;
}

/** What round 1 gives a newly withdrawn player (`roundOneSeatsAny`). */
const seats = { games: 1, byes: [] as { roundId: string; whitePlayerId: string }[], requested: 0 };

const LOCK = '$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';

describe("markStageActive", () => {
  test("flips PENDING → ACTIVE", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "PENDING", rounds: 5 });
    expect(t.stage.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "ACTIVE" },
    });
  });

  test("flips COMPLETED → ACTIVE (tournament reopened after deleting rounds)", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "COMPLETED", rounds: 5 });
    expect(t.stage.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "ACTIVE" },
    });
  });

  test("no Stage write when already ACTIVE and rounds unchanged (R2+ path)", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.stage.update).not.toHaveBeenCalled();
    await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 5 }, 5);
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  test("syncs the planned round count the RR/WAM generators recompute", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "PENDING", rounds: 9 }, 7);
    expect(t.stage.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "ACTIVE", rounds: 7 },
    });
  });

  test("syncs rounds alone when the stage is already ACTIVE", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 9 }, 7);
    expect(t.stage.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { rounds: 7 },
    });
  });

  test("locks the Tournament row first (its type as committed now), then writes the Stage row", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "PENDING", rounds: 5 });
    expect(t.order).toEqual([LOCK, "stage.update"]);
  });

  test("the R2+ path still takes the Tournament lock (one statement, no write)", async () => {
    const t = tx();
    await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.order).toEqual([LOCK]);
  });

  test("a type converted while the generation ran → 409 typeChangedDuringGeneration, no Stage write", async () => {
    const t = tx("ROUND_ROBIN");
    await expect(
      markStageActive(t as never, T, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      i18nKey: "typeChangedDuringGeneration",
      code: "TOURNAMENT_TYPE_CHANGED",
    });
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  // docs/plans/arbiter-flexibility.md, Phase 3: a conversion that appends a
  // knockout stage keeps the type. It ends the stage after its played rounds
  // (a transition rule) — a generation that dispatched on the stage before
  // must refuse, not add a round to a stage that is over.
  describe("the stage as committed now (read after the Tournament lock)", () => {
    function txWithStage(row: Record<string, unknown> | null) {
      const order: string[] = [];
      let calls = 0;
      return {
        order,
        $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
          calls += 1;
          order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
          if (calls === 1) return [{ type: "SWISS" }];
          return row ? [row] : [];
        }),
        stage: { update: vi.fn(async () => order.push("stage.update")) },
      };
    }
    const STAGE = { id: "s1", status: "ACTIVE" as const, rounds: 7, pairingSystem: "SWISS" as const, transitionRule: null };

    test("reads the stage after the lock", async () => {
      const t = txWithStage({ pairingSystem: "SWISS", hasRule: false });
      await markStageActive(t as never, T, STAGE);
      expect(t.order).toEqual([
        LOCK,
        `$queryRaw SELECT "pairingSystem", COALESCE(jsonb_typeof("transitionRule"), 'null') <> 'null' AS "hasRule" FROM "Stage" WHERE "id" = ? ["s1"]`,
      ]);
    });

    test("a transition rule set meanwhile (a knockout stage appended) → 409, no Stage write", async () => {
      const t = txWithStage({ pairingSystem: "SWISS", hasRule: true });
      await expect(markStageActive(t as never, T, STAGE)).rejects.toMatchObject({
        status: 409,
        i18nKey: "typeChangedDuringGeneration",
      });
      expect(t.stage.update).not.toHaveBeenCalled();
    });

    test("the stage's system changed meanwhile → 409", async () => {
      const t = txWithStage({ pairingSystem: "ROUND_ROBIN", hasRule: false });
      await expect(markStageActive(t as never, T, STAGE)).rejects.toMatchObject({ status: 409 });
    });

    test("a stage that already had its rule (a pipeline) is not a change", async () => {
      const t = txWithStage({ pairingSystem: "SWISS", hasRule: true });
      await markStageActive(t as never, T, { ...STAGE, transitionRule: { kind: "TOP_K" } });
      expect(t.stage.update).not.toHaveBeenCalled();
    });

    test("a caller that passes only id / status / rounds is not judged on the stage", async () => {
      const t = txWithStage({ pairingSystem: "ROUND_ROBIN", hasRule: true });
      await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 7 });
      expect(t.order).toEqual([LOCK]);
    });
  });

  test("the tournament deleted meanwhile → the same refusal", async () => {
    const t = tx(null);
    await expect(
      markStageActive(t as never, T, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({ status: 409, i18nKey: "typeChangedDuringGeneration" });
  });
});

// R2: round-1 generation snapshots the participant ids before building its
// engine input; a player move that committed meanwhile (the move takes the
// Tournament row last, so it has committed once the lock is granted) changes
// the set the round was paired from.
describe("markStageActive — participants re-read under the Tournament lock", () => {
  // The ids and, in the same statement, the active flags (a withdrawal meanwhile refuses too).
  const READ = 'player.findMany {"where":{"tournamentId":"t1"},"select":{"id":true,"active":true}}';
  const STATUS = '$queryRaw SELECT "status" FROM "Tournament" WHERE "id" = ? ["t1"]';
  const round1 = { ...T, participantIds: ["p1", "p2", "p3"] };

  test("same set (any order) → proceeds; the read follows the Tournament lock", async () => {
    const t = tx("SWISS", ["p3", "p1", "p2"]);
    await markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 });
    expect(t.order).toEqual([LOCK, READ, STATUS, "stage.update"]);
  });

  // L1: a reset that committed while round-1 generation waited at this lock
  // set SETUP; a generator that pre-read IN_PROGRESS (set by hand without a
  // round) writes no status itself. Round 1 must not commit into SETUP.
  test("round 1, committed status SETUP (a reset committed meanwhile) → moved to IN_PROGRESS before the Stage write", async () => {
    const t = tx("SWISS", ["p1", "p2", "p3"], [], "SETUP");
    await markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 });
    expect(t.order).toEqual([
      LOCK,
      READ,
      STATUS,
      'tournament.update {"where":{"id":"t1"},"data":{"status":"IN_PROGRESS"}}',
      "stage.update",
    ]);
  });

  test("round 2+ never reads or writes the status", async () => {
    const t = tx("SWISS", [], ["r1"], "SETUP");
    await markStageActive(t as never, { ...T, predecessorRoundId: "r1" }, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.order.some((e) => e.includes('"status"'))).toBe(false);
    expect(t.tournament.update).not.toHaveBeenCalled();
  });

  test("a player moved out (or deleted) meanwhile → 409 participantsChangedDuringGeneration, no Stage write", async () => {
    const t = tx("SWISS", ["p1", "p2"]);
    await expect(
      markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      i18nKey: "participantsChangedDuringGeneration",
      code: "PARTICIPANTS_CHANGED_DURING_GENERATION",
    });
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  test("a player moved in meanwhile → the same refusal", async () => {
    const t = tx("SWISS", ["p1", "p2", "p3", "p4"]);
    await expect(
      markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({ status: 409, code: "PARTICIPANTS_CHANGED_DURING_GENERATION" });
  });

  test("no snapshot (round 2+) → no player read", async () => {
    const t = tx("SWISS", ["p1"]);
    await markStageActive(t as never, { ...T, participantIds: null }, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.order).toEqual([LOCK]);
  });

  test("the type check wins: a converted type refuses before the player read", async () => {
    const t = tx("ROUND_ROBIN", ["p1"]);
    await expect(
      markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({ code: "TOURNAMENT_TYPE_CHANGED" });
    expect(t.order).toEqual([LOCK]);
  });
});

// Open item of docs/plans/arbiter-flexibility.md ("Generation and moves"):
// the individual round-robin / WAM / knockout first rounds did not re-check
// players withdrawn while the round was generated (only Swiss did, per row).
// Round 1 of every type now re-reads the field's active flags with its ids
// under the Tournament lock: a withdrawal (portal, player PATCH, bulk
// toggle) or a reinstatement committed meanwhile refuses like a changed
// field — the arbiter generates again on the current field.
describe("markStageActive — a player withdrawn or reinstated during round-1 generation", () => {
  const round1 = { ...T, participantIds: ["p1", "p2", "p3"], withdrawnParticipantIds: [] as string[] };
  const reinstatedTarget = { ...round1, type: "KNOCKOUT" as const, withdrawnParticipantIds: ["p3"] };
  const unchangedTarget = { ...round1, type: "WAM" as const, withdrawnParticipantIds: ["p3"] };

  test("withdrawn meanwhile (same ids) → 409 entrantsChangedDuringGeneration, no Stage write", async () => {
    const t = tx("ROUND_ROBIN", ["p1", "p2", { id: "p3", active: false }]);
    await expect(
      markStageActive(t as never, { ...round1, type: "ROUND_ROBIN" }, { id: "s1", status: "PENDING", rounds: 3 }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      i18nKey: "entrantsChangedDuringGeneration",
      code: "ENTRANTS_CHANGED_DURING_GENERATION",
    });
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  test("reinstated meanwhile → the same refusal", async () => {
    const t = tx("KNOCKOUT", ["p1", "p2", "p3"]);
    await expect(
      markStageActive(t as never, reinstatedTarget, { id: "s1", status: "PENDING", rounds: 0 }),
    ).rejects.toMatchObject({ status: 409, code: "ENTRANTS_CHANGED_DURING_GENERATION" });
  });

  test("withdrawn meanwhile, but round 1 gives them only their requested bye → proceeds (final review finding 7)", async () => {
    seats.games = 0;
    seats.byes = [{ roundId: "r1", whitePlayerId: "p3" }];
    seats.requested = 1;
    try {
      const t = tx("SWISS", ["p1", "p2", { id: "p3", active: false }]);
      await markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 });
      expect(t.stage.update).toHaveBeenCalled();
    } finally {
      Object.assign(seats, { games: 1, byes: [], requested: 0 });
    }
  });

  test("withdrawn meanwhile and given an allocated bye → 409", async () => {
    seats.games = 0;
    seats.byes = [{ roundId: "r1", whitePlayerId: "p3" }];
    try {
      const t = tx("SWISS", ["p1", "p2", { id: "p3", active: false }]);
      await expect(
        markStageActive(t as never, round1, { id: "s1", status: "PENDING", rounds: 5 }),
      ).rejects.toMatchObject({ status: 409, code: "ENTRANTS_CHANGED_DURING_GENERATION" });
    } finally {
      Object.assign(seats, { games: 1, byes: [], requested: 0 });
    }
  });

  test("the same flags (withdrawn before the generation started) → proceeds", async () => {
    const t = tx("WAM", ["p1", "p2", { id: "p3", active: false }]);
    await markStageActive(t as never, unchangedTarget, { id: "s1", status: "PENDING", rounds: 3 });
    expect(t.stage.update).toHaveBeenCalled();
  });
});

// Altbach FINDING-13: from round 2 on a reinstatement during the generation
// left the player out of the new round with a 201.
describe("markStageActive — a player reinstated during the generation of a later round", () => {
  const round3 = { ...T, predecessorRoundId: "r2", withdrawnParticipantIds: ["p3"] };

  test("reinstated meanwhile → 409 entrantsChangedDuringGeneration, no Stage write", async () => {
    const t = tx("SWISS", ["p1", "p2", "p3"], ["r2"]);
    await expect(
      markStageActive(t as never, round3, { id: "s1", status: "ACTIVE", rounds: 5 }),
    ).rejects.toMatchObject({ status: 409, code: "ENTRANTS_CHANGED_DURING_GENERATION" });
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  test("still withdrawn, or deleted meanwhile → proceeds", async () => {
    await markStageActive(tx("SWISS", ["p1", "p2", { id: "p3", active: false }], ["r2"]) as never, round3, {
      id: "s1",
      status: "ACTIVE",
      rounds: 5,
    });
    await markStageActive(tx("SWISS", ["p1", "p2"], ["r2"]) as never, round3, { id: "s1", status: "ACTIVE", rounds: 5 });
  });

  test("newly withdrawn → not this check's (the Swiss generators check the new round's rows)", async () => {
    const t = tx("SWISS", ["p1", { id: "p2", active: false }, { id: "p3", active: false }], ["r2"]);
    await markStageActive(t as never, round3, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.pairing.count).not.toHaveBeenCalled();
  });

  test("nobody withdrawn at the prelude's read → no player read", async () => {
    const t = tx("SWISS", ["p1"], ["r2"]);
    await markStageActive(t as never, { ...round3, withdrawnParticipantIds: [] }, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.player.findMany).not.toHaveBeenCalled();
  });
});

// P4: a round deletion takes the Tournament row after its round lock and
// re-reads the latest round there. A generation of round N+1 that created
// its round before that lock but reaches its Tournament step after the
// deletion committed re-reads its predecessor round (a new statement under
// the lock) and refuses when it is gone.
describe("markStageActive — predecessor round re-read under the Tournament lock", () => {
  const PRED = '$queryRaw SELECT "id" FROM "Round" WHERE "id" = ? ["r1"]';
  const round2 = { ...T, predecessorRoundId: "r1" };

  test("predecessor still there → proceeds; the read follows the Tournament lock", async () => {
    const t = tx("SWISS", [], ["r1"]);
    await markStageActive(t as never, round2, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.order).toEqual([LOCK, PRED]);
  });

  test("predecessor deleted meanwhile → 409 roundsChangedDuringGeneration, no Stage write", async () => {
    const t = tx("SWISS", [], []);
    await expect(
      markStageActive(t as never, round2, { id: "s1", status: "PENDING", rounds: 5 }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      i18nKey: "roundsChangedDuringGeneration",
      code: "ROUNDS_CHANGED_DURING_GENERATION",
    });
    expect(t.order).toEqual([LOCK, PRED]);
    expect(t.stage.update).not.toHaveBeenCalled();
  });

  test("round 1 (no predecessor) → no round read", async () => {
    const t = tx("SWISS");
    await markStageActive(t as never, T, { id: "s1", status: "ACTIVE", rounds: 5 });
    expect(t.order).toEqual([LOCK]);
  });
});

describe("markStageCompleted", () => {
  test("flips ACTIVE → COMPLETED", async () => {
    const t = tx();
    await markStageCompleted(t as never, { id: "s1", status: "ACTIVE", rounds: 0 });
    expect(t.stage.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "COMPLETED" },
    });
  });

  test("idempotent — no write when already COMPLETED", async () => {
    const t = tx();
    await markStageCompleted(t as never, { id: "s1", status: "COMPLETED", rounds: 0 });
    expect(t.stage.update).not.toHaveBeenCalled();
  });
});
