import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Phase 6 of docs/plans/multi-stage-pipeline.md §Cut-tie semantics: the two
 * remaining `tieAtCut` policies.
 *
 * - **PLAYOFF** — an undecidable cut boundary is not an error but a *plan*: the
 *   entrants sharing the cut rank play a Stichkampf mini-stage for the disputed
 *   seats, while the qualifiers above them are already definite.
 * - **ALL_ADVANCE** — the whole shared-rank block advances, so the next stage's
 *   roster may exceed `k` (the KO generator pads to the next power of two).
 *
 * `computeQualifiers` stays pure for both: it never inserts a stage, it only
 * describes what has to happen (`preview.playoff`).
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  computeQualifiers,
  executeTransition,
  revertTransition,
} from "@/lib/stages/transition";
import type { StageRanking } from "@/lib/stages/types";
import type { TransitionRule } from "@/lib/validations/stage";

function rule(overrides: Partial<TransitionRule> = {}): TransitionRule {
  return {
    kind: "TOP_K",
    k: 4,
    seeding: "PRESERVE_RANK",
    tieAtCut: "TIEBREAK",
    ...overrides,
  } as TransitionRule;
}

/**
 * 8 entrants where p4/p5/p6 are completely inseparable (same rank, same score,
 * same tiebreaks) — the classic "three players for one remaining seat".
 */
function tieAtCutRanking(): StageRanking {
  const rows: StageRanking = [];
  for (let i = 1; i <= 8; i++) {
    rows.push({
      playerId: `p${i}`,
      rank: i,
      score: 9 - i,
      tiebreaks: [{ type: "BUCHHOLZ", value: 50 - i }],
    });
  }
  // p4, p5, p6 share rank 4 with identical score + tiebreaks.
  for (const i of [3, 4, 5]) {
    rows[i] = { ...rows[i], rank: 4, score: 5, tiebreaks: [{ type: "BUCHHOLZ", value: 42 }] };
  }
  return rows;
}

/** Same shape but only two entrants tied at the boundary. */
function twoWayTieRanking(): StageRanking {
  const rows = tieAtCutRanking();
  rows[5] = { ...rows[5], rank: 6, score: 3, tiebreaks: [{ type: "BUCHHOLZ", value: 30 }] };
  return rows;
}

function input(overrides: Partial<Parameters<typeof computeQualifiers>[0]> = {}) {
  return {
    stageId: "stage-0",
    nextStageId: "stage-1",
    kind: "individual" as const,
    rule: rule(),
    ranking: tieAtCutRanking(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("computeQualifiers — tieAtCut PLAYOFF", () => {
  test("no longer NOT_IMPLEMENTED: a clean cut executes exactly like TIEBREAK", () => {
    const clean: StageRanking = Array.from({ length: 8 }, (_, i) => ({
      playerId: `q${i + 1}`,
      rank: i + 1,
      score: 8 - i,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(
      input({ ranking: clean, rule: rule({ tieAtCut: "PLAYOFF" }) }),
    );
    expect(preview.playoff).toBeUndefined();
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["q1", "q2", "q3", "q4"]);
  });

  test("an undecidable boundary produces a playoff plan instead of ARBITER_MUST_RESOLVE", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "PLAYOFF" }) }));

    expect(preview.playoff).toBeDefined();
    expect(preview.playoff!.tiedEntrantIds).toEqual(["p4", "p5", "p6"]);
    // Three entrants fight for the ONE seat that is still open (3 of 4 are
    // already decided).
    expect(preview.playoff!.disputedSeats).toBe(1);
    expect(preview.playoff!.definiteQualifierIds).toEqual(["p1", "p2", "p3"]);
    expect(preview.playoff!.expectedQualifierCount).toBe(4);
    expect(preview.playoff!.cutRank).toBe(4);
  });

  test("3+ tied entrants play a single-cycle ROUND_ROBIN, exactly 2 play a KNOCKOUT", () => {
    expect(
      computeQualifiers(input({ rule: rule({ tieAtCut: "PLAYOFF" }) })).playoff!
        .pairingSystem,
    ).toBe("ROUND_ROBIN");
    expect(
      computeQualifiers(
        input({ ranking: twoWayTieRanking(), rule: rule({ tieAtCut: "PLAYOFF" }) }),
      ).playoff!.pairingSystem,
    ).toBe("KNOCKOUT");
  });

  test("only the DEFINITE qualifiers are reported as qualified and seeded", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "PLAYOFF" }) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p2", "p3"]);
    expect(preview.k).toBe(3);
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 2, playerId: "p2" },
      { seed: 3, entryRank: 3, playerId: "p3" },
    ]);
  });

  test("the tied entrants are NOT eliminated — they are still in contention", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "PLAYOFF" }) }));
    const eliminated = preview.eliminated.map((e) => e.entrantId);
    expect(eliminated).not.toContain("p4");
    expect(eliminated).not.toContain("p5");
    expect(eliminated).not.toContain("p6");
    expect(eliminated).toEqual(["p7", "p8"]);
  });

  test("a whole tied block that would fill the cut exactly still disputes only the open seats", () => {
    // k = 2, ranks 1,1,1 → nobody is definite, all three fight for both seats.
    const ranking: StageRanking = ["a", "b", "c", "d"].map((id, i) => ({
      playerId: id,
      rank: i < 3 ? 1 : 4,
      score: i < 3 ? 3 : 1,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(
      input({ ranking, rule: rule({ k: 2, tieAtCut: "PLAYOFF" }) }),
    );
    expect(preview.playoff!.definiteQualifierIds).toEqual([]);
    expect(preview.playoff!.disputedSeats).toBe(2);
    expect(preview.playoff!.tiedEntrantIds).toEqual(["a", "b", "c"]);
    expect(preview.nextStageSeeding).toEqual([]);
  });

  test("withdrawn entrants never enter a playoff", () => {
    const ranking = tieAtCutRanking();
    ranking[4] = { ...ranking[4], withdrawn: true };
    const preview = computeQualifiers(input({ ranking, rule: rule({ tieAtCut: "PLAYOFF" }) }));
    expect(preview.playoff!.tiedEntrantIds).toEqual(["p4", "p6"]);
    // Two entrants left in the block → knockout, not round-robin.
    expect(preview.playoff!.pairingSystem).toBe("KNOCKOUT");
  });

  test("a two-team tie plays a KNOCKOUT_TEAM match", () => {
    const teams: StageRanking = ["a", "b", "c", "d"].map((id, i) => ({
      teamId: id,
      rank: i === 2 ? 2 : i + 1,
      score: i === 2 ? 3 : 8 - i,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(
      input({ kind: "team", ranking: teams, rule: rule({ k: 2, tieAtCut: "PLAYOFF" }) }),
    );
    expect(preview.playoff!.pairingSystem).toBe("KNOCKOUT_TEAM");
    expect(preview.playoff!.tiedEntrantIds).toEqual(["b", "c"]);
  });

  test("three or more tied TEAMS are refused at preview time, not at round generation", () => {
    const teams: StageRanking = ["a", "b", "c", "d", "e"].map((id, i) => ({
      teamId: id,
      // b, c, d all share rank 2 → the k=2 cut is a 3-way team tie.
      rank: i === 0 ? 1 : i <= 3 ? 2 : 5,
      score: i === 0 ? 9 : i <= 3 ? 5 : 1,
      tiebreaks: [],
    }));
    expect(() =>
      computeQualifiers(
        input({ kind: "team", ranking: teams, rule: rule({ k: 2, tieAtCut: "PLAYOFF" }) }),
      ),
    ).toThrowError(expect.objectContaining({ code: "TEAM_PLAYOFF_UNSUPPORTED" }));
  });

  test("two groups tied at their own cuts refuse a single playoff", () => {
    const grouped: StageRanking = [];
    for (const [gi, label] of [[0, "Gruppe A"], [1, "Gruppe B"]] as const) {
      for (let i = 1; i <= 4; i++) {
        grouped.push({
          playerId: `g${gi}p${i}`,
          // ranks 1, 2, 2, 4 → the cut at k=2 lands inside the shared rank 2.
          rank: i === 3 ? 2 : i,
          score: i === 3 ? 3 : 5 - i,
          tiebreaks: [],
          group: `grp${gi}`,
          groupIndex: gi,
          groupLabel: label,
        });
      }
    }
    expect(() =>
      computeQualifiers(
        input({
          ranking: grouped,
          rule: rule({ kind: "TOP_K_PER_GROUP", k: 2, tieAtCut: "PLAYOFF" }),
        }),
      ),
    ).toThrowError(
      expect.objectContaining({ code: "MULTIPLE_PLAYOFFS_REQUIRED" }),
    );
  });

  test("a single group's tie carries its group provenance", () => {
    const grouped: StageRanking = [];
    for (const [gi, label] of [[0, "Gruppe A"], [1, "Gruppe B"]] as const) {
      for (let i = 1; i <= 4; i++) {
        const tied = gi === 1 && i === 3;
        grouped.push({
          playerId: `g${gi}p${i}`,
          rank: tied ? 2 : i,
          score: tied ? 3 : 5 - i,
          tiebreaks: [],
          group: `grp${gi}`,
          groupIndex: gi,
          groupLabel: label,
        });
      }
    }
    const preview = computeQualifiers(
      input({
        ranking: grouped,
        rule: rule({ kind: "TOP_K_PER_GROUP", k: 2, tieAtCut: "PLAYOFF" }),
      }),
    );
    expect(preview.playoff!.groupIndex).toBe(1);
    expect(preview.playoff!.groupLabel).toBe("Gruppe B");
    expect(preview.playoff!.tiedEntrantIds).toEqual(["g1p2", "g1p3"]);
    // Group A's two qualifiers plus group B's undisputed rank-1 are definite.
    expect(preview.playoff!.definiteQualifierIds).toEqual(["g0p1", "g0p2", "g1p1"]);
    expect(preview.playoff!.expectedQualifierCount).toBe(4);
  });
});

describe("computeQualifiers — tieAtCut ALL_ADVANCE", () => {
  test("the whole shared-rank block advances, so the roster exceeds k", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "ALL_ADVANCE" }) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
      "p6",
    ]);
    expect(preview.k).toBe(6);
    expect(preview.playoff).toBeUndefined();
    expect(preview.eliminated.map((e) => e.entrantId)).toEqual(["p7", "p8"]);
  });

  test("seeds are dense 1..n over the enlarged roster", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "ALL_ADVANCE" }) }));
    expect(preview.nextStageSeeding.map((s) => s.seed)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(preview.nextStageSeeding.map((s) => s.entryRank)).toEqual([1, 2, 3, 4, 4, 4]);
  });

  test("the tie block is reported with nobody eliminated", () => {
    const preview = computeQualifiers(input({ rule: rule({ tieAtCut: "ALL_ADVANCE" }) }));
    expect(preview.tiesAtCut).toHaveLength(1);
    expect(preview.tiesAtCut[0]).toMatchObject({
      entrantIds: ["p4", "p5", "p6"],
      qualifiedEntrantIds: ["p4", "p5", "p6"],
      eliminatedEntrantIds: [],
      decidedBy: null,
    });
  });

  test("a decidable boundary is untouched — ALL_ADVANCE only widens genuine ties", () => {
    const clean: StageRanking = Array.from({ length: 8 }, (_, i) => ({
      playerId: `q${i + 1}`,
      rank: i + 1,
      // p4/p5 share the score but the tiebreak separates them → distinct ranks.
      score: i === 4 ? 5 : 8 - i,
      tiebreaks: [{ type: "BUCHHOLZ" as const, value: 40 - i }],
    }));
    const preview = computeQualifiers(
      input({ ranking: clean, rule: rule({ tieAtCut: "ALL_ADVANCE" }) }),
    );
    expect(preview.qualified).toHaveLength(4);
    expect(preview.tiesAtCut[0]).toMatchObject({ decidedBy: "BUCHHOLZ" });
  });

  test("withdrawn entrants of the block still do not advance", () => {
    const ranking = tieAtCutRanking();
    ranking[5] = { ...ranking[5], withdrawn: true };
    const preview = computeQualifiers(input({ ranking, rule: rule({ tieAtCut: "ALL_ADVANCE" }) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
    ]);
  });

  test("a per-group cut widens only the tied group, and a withdrawn entrant inside that group's own tied block is excluded from the widened roster and from withdrawnSkipped", () => {
    // Group A: a clean top-2 cut, entirely untouched by group B's tie.
    // Group B: B2/B3/B4 share rank 2 (the tied block for the k=2 cut), but B3
    // withdrew — so only B2 and B4 are left to be widened in, and B3's
    // withdrawal sits AFTER the cut position, so it must not count as skipped
    // (mirrors the whole-stage "withdrawal BELOW the cut" rule, just scoped to
    // one group's own block).
    const ranking: StageRanking = [
      { playerId: "A1", rank: 1, score: 4, tiebreaks: [], group: "gA", groupIndex: 0, groupLabel: "Gruppe A" },
      { playerId: "A2", rank: 2, score: 3, tiebreaks: [], group: "gA", groupIndex: 0, groupLabel: "Gruppe A" },
      { playerId: "A3", rank: 3, score: 2, tiebreaks: [], group: "gA", groupIndex: 0, groupLabel: "Gruppe A" },
      { playerId: "A4", rank: 4, score: 1, tiebreaks: [], group: "gA", groupIndex: 0, groupLabel: "Gruppe A" },
      { playerId: "B1", rank: 1, score: 5, tiebreaks: [], group: "gB", groupIndex: 1, groupLabel: "Gruppe B" },
      { playerId: "B2", rank: 2, score: 3, tiebreaks: [], group: "gB", groupIndex: 1, groupLabel: "Gruppe B" },
      {
        playerId: "B3",
        rank: 2,
        score: 3,
        tiebreaks: [],
        group: "gB",
        groupIndex: 1,
        groupLabel: "Gruppe B",
        withdrawn: true,
      },
      { playerId: "B4", rank: 2, score: 3, tiebreaks: [], group: "gB", groupIndex: 1, groupLabel: "Gruppe B" },
      { playerId: "B5", rank: 5, score: 1, tiebreaks: [], group: "gB", groupIndex: 1, groupLabel: "Gruppe B" },
    ];

    const preview = computeQualifiers(
      input({
        ranking,
        rule: rule({ kind: "TOP_K_PER_GROUP", k: 2, tieAtCut: "ALL_ADVANCE" }),
      }),
    );

    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["A1", "A2", "B1", "B2", "B4"]);
    // B3 is withdrawn, never a qualifier, but still reported (flagged) among
    // the eliminated — same contract as the whole-stage case.
    expect(preview.eliminated.map((e) => e.entrantId)).toEqual(["A3", "A4", "B3", "B5"]);
    expect(preview.eliminated.find((e) => e.entrantId === "B3")).toMatchObject({ withdrawn: true });
    expect(preview.withdrawnSkipped).toEqual([]);
    expect(preview.tiesAtCut).toHaveLength(1);
    expect(preview.tiesAtCut[0]).toMatchObject({
      groupIndex: 1,
      groupLabel: "Gruppe B",
      entrantIds: ["B2", "B4"],
      qualifiedEntrantIds: ["B2", "B4"],
      eliminatedEntrantIds: [],
      decidedBy: null,
    });
  });
});

describe("computeQualifiers — remaining NOT_IMPLEMENTED surface", () => {
  test('kind "ALL" is still refused', () => {
    expect(() =>
      computeQualifiers(input({ rule: { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } })),
    ).toThrowError(expect.objectContaining({ code: "NOT_IMPLEMENTED" }));
  });

  test("PLAYOFF and ALL_ADVANCE are no longer refused", () => {
    for (const tieAtCut of ["PLAYOFF", "ALL_ADVANCE"] as const) {
      expect(() =>
        computeQualifiers(input({ rule: rule({ tieAtCut }) })),
      ).not.toThrowError(expect.objectContaining({ code: "NOT_IMPLEMENTED" }));
    }
  });
});

describe("executeTransition — append mode (playoff winners join a seeded stage)", () => {
  function fakeTx(existing: Array<{ seed: number; playerId: string | null; teamId: string | null }>) {
    return {
      stageSlot: {
        count: vi.fn().mockResolvedValue(existing.length),
        findMany: vi.fn().mockResolvedValue(existing),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      stage: { update: vi.fn().mockResolvedValue({}), deleteMany: vi.fn(), findFirst: vi.fn() },
    };
  }

  const seeding = [
    { seed: 1, entryRank: 1, playerId: "w1" },
    { seed: 2, entryRank: 2, playerId: "w2" },
  ];

  test("seeds continue after the highest existing seed", async () => {
    const tx = fakeTx([
      { seed: 1, playerId: "p1", teamId: null },
      { seed: 2, playerId: "p2", teamId: null },
      { seed: 3, playerId: "p3", teamId: null },
    ]);
    const result = await executeTransition(tx as never, {
      stage: { id: "playoff", status: "ACTIVE", rounds: 2 },
      nextStage: { id: "stage-1" },
      seeding,
      append: true,
    });

    expect(result).toMatchObject({ slotsCreated: 2, alreadyApplied: false });
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 4, entryRank: 1, playerId: "w1" },
        { stageId: "stage-1", seed: 5, entryRank: 2, playerId: "w2" },
      ],
    });
  });

  test("append onto an empty stage starts at seed 1", async () => {
    const tx = fakeTx([]);
    await executeTransition(tx as never, {
      stage: { id: "playoff", status: "ACTIVE", rounds: 2 },
      nextStage: { id: "stage-1" },
      seeding,
      append: true,
    });
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "w1" },
        { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "w2" },
      ],
    });
  });

  test("idempotent: re-appending the same winners writes nothing", async () => {
    const tx = fakeTx([
      { seed: 1, playerId: "p1", teamId: null },
      { seed: 2, playerId: "w1", teamId: null },
      { seed: 3, playerId: "w2", teamId: null },
    ]);
    const result = await executeTransition(tx as never, {
      stage: { id: "playoff", status: "ACTIVE", rounds: 2 },
      nextStage: { id: "stage-1" },
      seeding,
      append: true,
    });
    expect(result).toMatchObject({ slotsCreated: 0, alreadyApplied: true });
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
    // The stage flip still heals.
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "playoff" },
      data: { status: "COMPLETED" },
    });
  });

  test("a partially applied append is a hard error, never a merge", async () => {
    const tx = fakeTx([{ seed: 1, playerId: "w1", teamId: null }]);
    await expect(
      executeTransition(tx as never, {
        stage: { id: "playoff", status: "ACTIVE", rounds: 2 },
        nextStage: { id: "stage-1" },
        seeding,
        append: true,
      }),
    ).rejects.toMatchObject({ code: "INVALID_OVERRIDES" });
  });

  test("without append, an already-seeded stage is still left alone", async () => {
    const tx = fakeTx([{ seed: 1, playerId: "p1", teamId: null }]);
    const result = await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });
    expect(result.alreadyApplied).toBe(true);
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
  });
});

describe("revertTransition — with a playoff mini-stage", () => {
  function fakeTx() {
    return {
      stageSlot: { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) },
      stage: {
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([
          { id: "stage-1", index: 2 },
          { id: "stage-2", index: 3 },
        ]),
      },
    };
  }

  test("without a playoff it behaves exactly as before", async () => {
    const tx = fakeTx();
    const result = await revertTransition(tx as never, {
      stage: { id: "stage-0" },
      nextStage: { id: "stage-1" },
    });
    expect(result).toMatchObject({ slotsRemoved: 3, playoffRemoved: false });
    expect(tx.stage.delete).not.toHaveBeenCalled();
  });

  test("with a playoff it deletes the mini-stage and compacts the indexes back", async () => {
    const tx = fakeTx();
    const result = await revertTransition(tx as never, {
      stage: { id: "stage-0" },
      nextStage: { id: "stage-1" },
      playoff: { id: "playoff-1", index: 1, tournamentId: "t1" },
    });

    expect(result.playoffRemoved).toBe(true);
    expect(tx.stage.delete).toHaveBeenCalledWith({ where: { id: "playoff-1" } });
    // Every stage after the playoff moves back down by one, via the negative
    // parking two-phase write (park first, then the final dense index).
    const updates = tx.stage.update.mock.calls.map((c) => c[0]);
    expect(updates).toEqual(
      expect.arrayContaining([
        { where: { id: "stage-1" }, data: { index: -3 } },
        { where: { id: "stage-2" }, data: { index: -4 } },
        { where: { id: "stage-1" }, data: { index: 1 } },
        { where: { id: "stage-2" }, data: { index: 2 } },
      ]),
    );
    // Parking happens before any final index is written.
    const indexWrites = updates
      .map((u) => (u as { data: { index?: number } }).data.index)
      .filter((i): i is number => typeof i === "number");
    expect(Math.max(...indexWrites.slice(0, 2))).toBeLessThan(0);
  });

  test("the next stage's partial roster is dropped too", async () => {
    const tx = fakeTx();
    await revertTransition(tx as never, {
      stage: { id: "stage-0" },
      nextStage: { id: "stage-1" },
      playoff: { id: "playoff-1", index: 1, tournamentId: "t1" },
    });
    expect(tx.stageSlot.deleteMany).toHaveBeenCalledWith({
      where: { stageId: "stage-1" },
    });
  });
});
