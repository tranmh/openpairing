import { describe, it, expect, vi } from "vitest";
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import {
  checkRoundDeletable,
  countRecordedResults,
  deleteRoundTx,
  describeRoundsForDeletion,
  lockRoundForDeletion,
  roundDeletionPolicy,
  type RoundDeletionPolicy,
} from "../delete-round";

describe("roundDeletionPolicy — all seven types × rrMode", () => {
  const single = (latestOnly: boolean, revokesFideMode: boolean): RoundDeletionPolicy => ({
    scope: "single",
    latestOnly,
    revokesFideMode,
  });
  const pkg: RoundDeletionPolicy = { scope: "package", latestOnly: false, revokesFideMode: false };

  const expected: Record<string, { standard: RoundDeletionPolicy; manual: RoundDeletionPolicy }> = {
    SWISS: { standard: single(true, true), manual: single(true, true) },
    ROUND_ROBIN: { standard: pkg, manual: single(false, false) },
    SWISS_TEAM: { standard: single(true, false), manual: single(true, false) },
    RR_TEAM: { standard: pkg, manual: single(false, false) },
    // WAM ignores rrMode: even "manual" deletes the whole schedule.
    WAM: { standard: pkg, manual: pkg },
    KNOCKOUT: { standard: single(true, true), manual: single(true, true) },
    KNOCKOUT_TEAM: { standard: single(true, true), manual: single(true, true) },
  };

  it("covers every tournament type", () => {
    expect(Object.keys(expected).sort()).toEqual([...TOURNAMENT_TYPES].sort());
  });

  for (const type of TOURNAMENT_TYPES) {
    it(`${type} standard`, () => {
      expect(roundDeletionPolicy(type, "standard")).toEqual(expected[type].standard);
    });
    it(`${type} manual`, () => {
      expect(roundDeletionPolicy(type, "manual")).toEqual(expected[type].manual);
    });
  }

  it("a missing rrMode means standard", () => {
    expect(roundDeletionPolicy("ROUND_ROBIN", null)).toEqual(pkg);
    expect(roundDeletionPolicy("RR_TEAM", undefined)).toEqual(pkg);
  });

  it("other rrMode values (scheveningen, simultaneous) delete the package", () => {
    expect(roundDeletionPolicy("ROUND_ROBIN", "scheveningen")).toEqual(pkg);
  });

  it("a missing tournament takes the Swiss/knockout branch", () => {
    expect(roundDeletionPolicy(undefined, undefined)).toEqual(single(true, true));
    expect(roundDeletionPolicy(null, null)).toEqual(single(true, true));
  });
});

describe("checkRoundDeletable", () => {
  const latest = (roundNumber: number | null) =>
    vi.fn(async () => (roundNumber === null ? null : { roundNumber }));

  /** The guard input as the route builds it: `latestOnly` from the type's policy. */
  const input = (type: TournamentType | undefined, status: RoundStatus, roundNumber: number) => ({
    type,
    status,
    roundNumber,
    latestOnly: roundDeletionPolicy(type, "standard").latestOnly,
  });

  const STATUSES = ["PENDING", "PAIRED", "IN_PROGRESS", "COMPLETED"] as const;

  for (const type of ["SWISS", "KNOCKOUT", "KNOCKOUT_TEAM"] as const) {
    it(`${type}: COMPLETED is refused before the latest-round lookup`, async () => {
      const load = latest(9);
      expect(await checkRoundDeletable(input(type, "COMPLETED", 3), load)).toEqual({
        code: "cannotDeleteCompletedRound",
      });
      expect(load).not.toHaveBeenCalled();
    });

    for (const status of STATUSES.filter((s) => s !== "COMPLETED")) {
      it(`${type} ${status}: latest round may be deleted, an older one may not`, async () => {
        const ok = latest(3);
        expect(await checkRoundDeletable(input(type, status, 3), ok)).toBeNull();
        expect(ok).toHaveBeenCalledTimes(1);
        expect(await checkRoundDeletable(input(type, status, 2), latest(3))).toEqual({
          code: "canOnlyDeleteLatestRound",
        });
      });
    }

    it(`${type}: no non-PENDING round at all passes`, async () => {
      expect(await checkRoundDeletable(input(type, "PENDING", 1), latest(null))).toBeNull();
    });
  }

  it("SWISS_TEAM: COMPLETED non-latest answers canOnlyDeleteLatestRound (latest check first)", async () => {
    expect(await checkRoundDeletable(input("SWISS_TEAM", "COMPLETED", 2), latest(3))).toEqual({
      code: "canOnlyDeleteLatestRound",
    });
  });

  it("SWISS_TEAM: COMPLETED latest answers cannotDeleteCompletedRound after the lookup", async () => {
    const load = latest(3);
    expect(await checkRoundDeletable(input("SWISS_TEAM", "COMPLETED", 3), load)).toEqual({
      code: "cannotDeleteCompletedRound",
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("SWISS_TEAM: a non-COMPLETED latest round passes, an older one does not", async () => {
    expect(await checkRoundDeletable(input("SWISS_TEAM", "PAIRED", 3), latest(3))).toBeNull();
    expect(await checkRoundDeletable(input("SWISS_TEAM", "PAIRED", 1), latest(3))).toEqual({
      code: "canOnlyDeleteLatestRound",
    });
  });

  for (const type of ["ROUND_ROBIN", "RR_TEAM", "WAM"] as const) {
    for (const status of STATUSES) {
      it(`${type} ${status}: always deletable, never looks up the latest round`, async () => {
        const load = latest(9);
        expect(await checkRoundDeletable(input(type, status, 2), load)).toBeNull();
        expect(load).not.toHaveBeenCalled();
      });
    }
  }

  it("the latest-round guard follows the policy's latestOnly, not the type", async () => {
    // A policy that is not latest-only never runs the lookup, whatever the type.
    const skipped = latest(3);
    expect(
      await checkRoundDeletable({ type: "SWISS", status: "PAIRED", roundNumber: 2, latestOnly: false }, skipped),
    ).toBeNull();
    expect(skipped).not.toHaveBeenCalled();

    // A latest-only policy runs it, even for a type that would not derive it.
    const looked = latest(3);
    expect(
      await checkRoundDeletable({ type: "ROUND_ROBIN", status: "PAIRED", roundNumber: 2, latestOnly: true }, looked),
    ).toEqual({ code: "canOnlyDeleteLatestRound" });
    expect(looked).toHaveBeenCalledTimes(1);
  });

  it("a missing tournament refuses COMPLETED and checks the latest round", async () => {
    expect(await checkRoundDeletable(input(undefined, "COMPLETED", 1), latest(1))).toEqual({
      code: "cannotDeleteCompletedRound",
    });
    expect(await checkRoundDeletable(input(undefined, "PAIRED", 1), latest(2))).toEqual({
      code: "canOnlyDeleteLatestRound",
    });
  });
});

describe("deleteRoundTx", () => {
  function mockTx(remaining: number) {
    const calls: string[] = [];
    const op = (name: string, answer?: unknown) => async (arg: unknown) => {
      calls.push(`${name} ${JSON.stringify(arg)}`);
      return answer;
    };
    const tx = {
      $queryRaw: async (strings: TemplateStringsArray) => {
        calls.push(`$queryRaw ${strings.join("?")}`);
        return [];
      },
      round: { delete: op("round.delete"), count: op("round.count", remaining), deleteMany: op("round.deleteMany") },
      tournament: { update: op("tournament.update") },
    } as unknown as Prisma.TransactionClient;
    return { tx, calls };
  }
  const target = { tournamentId: "t1", roundId: "r1" };

  // The rounds are already locked (lockRoundForDeletion): no lock statement
  // here.
  it("single, rounds remain: delete then count", async () => {
    const { tx, calls } = mockTx(2);
    await deleteRoundTx(tx, "single", target);
    expect(calls).toEqual([
      'round.delete {"where":{"id":"r1"}}',
      'round.count {"where":{"tournamentId":"t1","status":{"not":"PENDING"}}}',
    ]);
  });

  it("single, last round: delete, count, reset to SETUP (the Tournament row last)", async () => {
    const { tx, calls } = mockTx(0);
    await deleteRoundTx(tx, "single", target);
    expect(calls).toEqual([
      'round.delete {"where":{"id":"r1"}}',
      'round.count {"where":{"tournamentId":"t1","status":{"not":"PENDING"}}}',
      'tournament.update {"where":{"id":"t1"},"data":{"status":"SETUP","completedAt":null}}',
    ]);
  });

  it("package: delete every round, reset to SETUP", async () => {
    const { tx, calls } = mockTx(5);
    await deleteRoundTx(tx, "package", target);
    expect(calls).toEqual([
      'round.deleteMany {"where":{"tournamentId":"t1"}}',
      'tournament.update {"where":{"id":"t1"},"data":{"status":"SETUP","completedAt":null}}',
    ]);
  });

  it("a database error propagates", async () => {
    const { tx } = mockTx(2);
    (tx.round as unknown as { delete: unknown }).delete = async () => {
      throw new Error("connection lost");
    };
    await expect(deleteRoundTx(tx, "single", target)).rejects.toThrow("connection lost");
  });
});

// R1: the deletion locks first and the route repeats its guards on what the
// lock returns (src/lib/rounds/lock.ts, "Guards").
describe("lockRoundForDeletion", () => {
  function mockTx(rows: unknown[], status: RoundStatus | null = "PAIRED") {
    const calls: string[] = [];
    const tx = {
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
        return rows;
      },
      round: {
        findUnique: async (arg: unknown) => {
          calls.push(`round.findUnique ${JSON.stringify(arg)}`);
          return status === null ? null : { status };
        },
      },
    } as unknown as Prisma.TransactionClient;
    return { tx, calls };
  }
  const target = { tournamentId: "t1", roundId: "r1" };

  // P4: then the Tournament row (a generation of the next round holds it
  // from its Tournament step until commit), so the latest-round re-read
  // that follows sees a round that generation committed meanwhile.
  const TOURNAMENT_LOCK = '$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';

  it("single: locks the round row FOR UPDATE (the lock its deletion takes), then the Tournament row, and returns its status", async () => {
    const { tx, calls } = mockTx([{ status: "IN_PROGRESS" }]);
    await expect(lockRoundForDeletion(tx, "single", target)).resolves.toBe("IN_PROGRESS");
    expect(calls).toEqual(['$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["r1"]', TOURNAMENT_LOCK]);
  });

  it("single: the round is gone → null, no Tournament lock", async () => {
    const { tx, calls } = mockTx([]);
    await expect(lockRoundForDeletion(tx, "single", target)).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("package: locks every round ascending, then the Tournament row, then reads the addressed round's status", async () => {
    const { tx, calls } = mockTx([{ id: "r0" }, { id: "r1" }], "COMPLETED");
    await expect(lockRoundForDeletion(tx, "package", target)).resolves.toBe("COMPLETED");
    expect(calls).toEqual([
      '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]',
      TOURNAMENT_LOCK,
      'round.findUnique {"where":{"id":"r1"},"select":{"status":true}}',
    ]);
  });

  it("package: the addressed round is not among the locked ones → null, no status read", async () => {
    const { tx, calls } = mockTx([{ id: "r0" }]);
    await expect(lockRoundForDeletion(tx, "package", target)).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe("countRecordedResults", () => {
  it("counts the round's games with an arbiter-recorded result (bye results and NOT_PLAYED excluded)", async () => {
    const count = vi.fn(async () => 2);
    await expect(countRecordedResults({ pairing: { count } } as never, "r1")).resolves.toBe(2);
    expect(count).toHaveBeenCalledWith({
      where: { roundId: "r1", result: { notIn: ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] } },
    });
  });
});

describe("roundDeletionPolicy — a hand-made round after the schedule, a mixed tournament", () => {
  const singleLatest: RoundDeletionPolicy = { scope: "single", latestOnly: true, revokesFideMode: false };

  for (const [type, rrMode] of [
    ["ROUND_ROBIN", "standard"],
    ["ROUND_ROBIN", "scheveningen"],
    ["RR_TEAM", "standard"],
    ["WAM", null],
  ] as const) {
    it(`${type} ${rrMode ?? ""}: a hand-made extra round is deleted on its own, latest first`, () => {
      expect(roundDeletionPolicy(type, rrMode, { handMade: true })).toEqual(singleLatest);
    });
    it(`${type} ${rrMode ?? ""}: a schedule round still deletes the package`, () => {
      expect(roundDeletionPolicy(type, rrMode, { handMade: false }).scope).toBe("package");
    });
    it(`${type} ${rrMode ?? ""}: in a mixed tournament every round goes on its own, latest first`, () => {
      expect(roundDeletionPolicy(type, rrMode, { mixed: true })).toEqual(singleLatest);
    });
  }

  it("a manual round robin of a mixed tournament deletes latest first", () => {
    expect(roundDeletionPolicy("ROUND_ROBIN", "manual", { mixed: true })).toEqual(singleLatest);
    expect(roundDeletionPolicy("RR_TEAM", "manual", { mixed: true })).toEqual(singleLatest);
  });

  it("the other types do not change", () => {
    for (const type of ["SWISS", "SWISS_TEAM", "KNOCKOUT", "KNOCKOUT_TEAM"] as const) {
      expect(roundDeletionPolicy(type, null, { handMade: true, mixed: true })).toEqual(
        roundDeletionPolicy(type, null),
      );
    }
  });
});

describe("describeRoundsForDeletion", () => {
  const r = (
    id: string,
    status: RoundStatus,
    opts: { pairings?: boolean[]; teamPairings?: boolean[]; stageId?: string; pairingSystem?: string | null } = {},
  ) => ({
    id,
    status,
    stageId: opts.stageId ?? "s0",
    pairingSystem: opts.pairingSystem ?? null,
    pairings: (opts.pairings ?? [false]).map((isManual) => ({ isManual })),
    teamPairings: (opts.teamPairings ?? []).map((isManual) => ({ isManual })),
  });

  it("a Berger round is not hand-made; an empty round or one paired entirely by hand is", () => {
    const rounds = [
      r("r1", "COMPLETED"),
      r("r2", "PAIRED", { pairings: [] }),
      r("r3", "PAIRED", { pairings: [true, true] }),
    ];
    expect(describeRoundsForDeletion(rounds, "r1", "ROUND_ROBIN").handMade).toBe(false);
    expect(describeRoundsForDeletion(rounds, "r2", "ROUND_ROBIN").handMade).toBe(true);
    expect(describeRoundsForDeletion(rounds, "r3", "ROUND_ROBIN").handMade).toBe(true);
  });

  it("a round with one pairing edited by hand is still a schedule round", () => {
    const rounds = [r("r1", "PAIRED", { pairings: [true, false] })];
    expect(describeRoundsForDeletion(rounds, "r1", "ROUND_ROBIN").handMade).toBe(false);
  });

  it("team rounds read the team matches", () => {
    const rounds = [
      r("r1", "PAIRED", { pairings: [], teamPairings: [false, false] }),
      r("r2", "PAIRED", { pairings: [], teamPairings: [true] }),
    ];
    expect(describeRoundsForDeletion(rounds, "r1", "RR_TEAM").handMade).toBe(false);
    expect(describeRoundsForDeletion(rounds, "r2", "RR_TEAM").handMade).toBe(true);
  });

  it("counts the rounds that carry results (in progress or completed), PENDING placeholders aside", () => {
    const rounds = [r("r1", "COMPLETED"), r("r2", "IN_PROGRESS"), r("r3", "PAIRED"), r("r4", "PENDING")];
    const d = describeRoundsForDeletion(rounds, "r3", "ROUND_ROBIN");
    expect(d.roundsWithResults).toBe(2);
    expect(d.rounds).toBe(3);
  });

  it("several stages, or a round paired by another system, make the tournament mixed", () => {
    expect(describeRoundsForDeletion([r("r1", "COMPLETED"), r("r2", "PAIRED")], "r2", "ROUND_ROBIN").mixed).toBe(false);
    expect(
      describeRoundsForDeletion([r("r1", "COMPLETED"), r("r2", "PAIRED", { stageId: "s1" })], "r2", "ROUND_ROBIN").mixed,
    ).toBe(true);
    expect(
      describeRoundsForDeletion(
        [r("r1", "COMPLETED", { pairingSystem: "SWISS" }), r("r2", "PAIRED")],
        "r2",
        "ROUND_ROBIN",
      ).mixed,
    ).toBe(true);
    // A round stamped with the current system is not "another system".
    expect(
      describeRoundsForDeletion(
        [r("r1", "COMPLETED", { pairingSystem: "ROUND_ROBIN" }), r("r2", "PAIRED")],
        "r2",
        "ROUND_ROBIN",
      ).mixed,
    ).toBe(false);
  });
});
