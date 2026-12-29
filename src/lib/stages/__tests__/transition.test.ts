import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Transition engine (Phase 4 of docs/plans/multi-stage-pipeline.md §Transition).
 *
 * `computeQualifiers` is pure: it takes a stage ranking plus the stage's
 * `transitionRule` and answers "who advances, who is out, what is undecided,
 * and in which seed order does the next stage start". `executeTransition` is
 * the only part that writes, and it must be safe to run twice.
 *
 * Phase-4 scope is TOP_K + PRESERVE_RANK + tieAtCut TIEBREAK. Every other
 * variant of the (already validated) rule shape must fail loudly with
 * NOT_IMPLEMENTED rather than be silently reinterpreted.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  computePreviewHash,
  computeQualifiers,
  executeTransition,
  type SeedAssignment,
} from "@/lib/stages/transition";
import { StageError } from "@/lib/stages/types";
import type { StageRanking } from "@/lib/stages/types";
import type { TransitionRule } from "@/lib/validations/stage";

const TOP_K_TIEBREAK: TransitionRule = {
  kind: "TOP_K",
  k: 4,
  seeding: "PRESERVE_RANK",
  tieAtCut: "TIEBREAK",
};

/** Ranking where every entrant has a distinct score — a clean cut. */
function cleanRanking(n = 8): StageRanking {
  return Array.from({ length: n }, (_, i) => ({
    playerId: `p${i + 1}`,
    rank: i + 1,
    score: n - i,
    tiebreaks: [{ type: "BUCHHOLZ" as const, value: 100 - i }],
  }));
}

function input(
  overrides: Partial<Parameters<typeof computeQualifiers>[0]> = {},
): Parameters<typeof computeQualifiers>[0] {
  return {
    stageId: "stage-0",
    nextStageId: "stage-1",
    kind: "individual",
    rule: TOP_K_TIEBREAK,
    ranking: cleanRanking(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("computeQualifiers — clean cut", () => {
  test("top k advance in rank order, the rest are eliminated", () => {
    const preview = computeQualifiers(input());

    expect(preview.qualified.map((q) => q.entrantId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
    expect(preview.eliminated.map((e) => e.entrantId)).toEqual([
      "p5",
      "p6",
      "p7",
      "p8",
    ]);
    expect(preview.tiesAtCut).toEqual([]);
    expect(preview.k).toBe(4);
    expect(preview.policy).toBe("TIEBREAK");
  });

  test("PRESERVE_RANK seeding numbers the qualifiers 1..k and records entryRank", () => {
    const preview = computeQualifiers(input());
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 2, playerId: "p2" },
      { seed: 3, entryRank: 3, playerId: "p3" },
      { seed: 4, entryRank: 4, playerId: "p4" },
    ]);
  });

  test("team stages seed teamId instead of playerId", () => {
    const ranking: StageRanking = ["a", "b", "c", "d", "e"].map((id, i) => ({
      teamId: id,
      rank: i + 1,
      score: 10 - i,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(
      input({ kind: "team", ranking, rule: { ...TOP_K_TIEBREAK, k: 2 } }),
    );
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, teamId: "a" },
      { seed: 2, entryRank: 2, teamId: "b" },
    ]);
  });
});

describe("computeQualifiers — ties", () => {
  test("a tie entirely INSIDE the top k is harmless (no tiesAtCut)", () => {
    const ranking = cleanRanking();
    // p1 and p2 fully tied on score AND tiebreak, both well above the cut.
    ranking[1] = { ...ranking[1], score: ranking[0].score, rank: 1, tiebreaks: ranking[0].tiebreaks };
    const preview = computeQualifiers(input({ ranking }));
    expect(preview.tiesAtCut).toEqual([]);
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("a tie entirely BELOW the cut is harmless too", () => {
    const ranking = cleanRanking();
    ranking[5] = { ...ranking[5], score: ranking[6].score, tiebreaks: ranking[6].tiebreaks };
    const preview = computeQualifiers(input({ ranking }));
    expect(preview.tiesAtCut).toEqual([]);
  });

  test("a score tie ACROSS the cut is reported with the deciding tiebreak", () => {
    const ranking = cleanRanking();
    // p4 (last qualifier) and p5 (first eliminated) share the score; BUCHHOLZ
    // separates them.
    ranking[4] = { ...ranking[4], score: ranking[3].score };
    const preview = computeQualifiers(input({ ranking }));

    expect(preview.tiesAtCut).toHaveLength(1);
    expect(preview.tiesAtCut[0]).toMatchObject({
      score: ranking[3].score,
      entrantIds: ["p4", "p5"],
      qualifiedEntrantIds: ["p4"],
      eliminatedEntrantIds: ["p5"],
      decidedBy: "BUCHHOLZ",
    });
    // The cut itself still lands where the ranking put it.
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("the whole tied block is reported, not just the two boundary entrants", () => {
    const ranking = cleanRanking();
    const tiedScore = 4;
    for (const i of [2, 3, 4, 5]) {
      ranking[i] = { ...ranking[i], score: tiedScore };
    }
    const preview = computeQualifiers(input({ ranking }));
    expect(preview.tiesAtCut[0].entrantIds).toEqual(["p3", "p4", "p5", "p6"]);
    expect(preview.tiesAtCut[0].qualifiedEntrantIds).toEqual(["p3", "p4"]);
    expect(preview.tiesAtCut[0].eliminatedEntrantIds).toEqual(["p5", "p6"]);
  });

  test("fully equal after every tiebreak → ARBITER_MUST_RESOLVE, never a coin flip", () => {
    const ranking = cleanRanking();
    // Equal score AND equal tiebreaks means the calculator gave them the SAME
    // rank (see `tiedOnCurrentValues` / shared-rank assignment in
    // src/lib/tiebreak/calculator.ts) — which is exactly what "undecidable cut"
    // means, and what computeQualifiers keys on.
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    try {
      computeQualifiers(input({ ranking }));
      throw new Error("expected computeQualifiers to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({
        code: "ARBITER_MUST_RESOLVE",
        stageId: "stage-0",
      });
      expect((err as StageError).details).toMatchObject({
        tiedEntrantIds: ["p4", "p5"],
      });
    }
  });

  test("no tiebreaks configured at all + equal scores across the cut → ARBITER_MUST_RESOLVE", () => {
    const ranking: StageRanking = Array.from({ length: 6 }, (_, i) => ({
      playerId: `p${i + 1}`,
      rank: 1,
      score: 3,
      tiebreaks: [],
    }));
    expect(() => computeQualifiers(input({ ranking }))).toThrowError(StageError);
  });
});

describe("computeQualifiers — ties defined by shared RANK, not by score+tiebreaks", () => {
  /**
   * A knockout stage ranking (see `createKnockoutStageEngine.rankStage`) reports
   * `score: 0` and no tiebreaks for everyone — elimination depth lives in `rank`
   * alone. Defining "tied" as "equal score and equal tiebreak values" therefore
   * declared the WHOLE field tied and raised ARBITER_MUST_RESOLVE on every
   * KO-as-non-terminal cut. Equal RANK is the correct definition, and for
   * score-based rankings it is equivalent (the calculator assigns a shared rank
   * exactly when score and every tiebreak match).
   */
  function koRanking(n = 8): StageRanking {
    // 8-player bracket: 1 winner, 1 runner-up, 2 semi-finalists (rank 3), 4
    // quarter-finalists (rank 5) — genuinely shared ranks, zero scores.
    const ranks = [1, 2, 3, 3, 5, 5, 5, 5].slice(0, n);
    return ranks.map((rank, i) => ({
      playerId: `p${i + 1}`,
      rank,
      score: 0,
      tiebreaks: [],
    }));
  }

  test("a KO ranking cut on a rank boundary is decided, not refused", () => {
    // k = 4 → the cut falls between rank 3 (semi-finalist) and rank 5: distinct
    // ranks, so nothing is undecided.
    const preview = computeQualifiers(
      input({ ranking: koRanking(), rule: { ...TOP_K_TIEBREAK, k: 4 } }),
    );
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p2", "p3", "p4"]);
    // No tiebreak explains the ordering (KO depth does), so no amber cut block.
    expect(preview.tiesAtCut).toEqual([]);
  });

  test("a KO ranking cut INSIDE a shared elimination rank still needs an arbiter", () => {
    // k = 6 → the cut splits the four rank-5 quarter-finalists.
    try {
      computeQualifiers(input({ ranking: koRanking(), rule: { ...TOP_K_TIEBREAK, k: 6 } }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "ARBITER_MUST_RESOLVE" });
      expect((err as StageError).details).toMatchObject({
        tiedEntrantIds: ["p5", "p6", "p7", "p8"],
      });
    }
  });

  test("equal score across the cut with distinct ranks and no tiebreak is not reported as a tie", () => {
    const ranking: StageRanking = Array.from({ length: 6 }, (_, i) => ({
      playerId: `p${i + 1}`,
      rank: i + 1,
      score: 3,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(
      input({ ranking, rule: { ...TOP_K_TIEBREAK, k: 3 } }),
    );
    expect(preview.tiesAtCut).toEqual([]);
  });
});

describe("computeQualifiers — withdrawn entrants", () => {
  /** cleanRanking, with the given 0-based positions marked withdrawn. */
  function withWithdrawn(...positions: number[]): StageRanking {
    const ranking = cleanRanking();
    for (const i of positions) ranking[i] = { ...ranking[i], withdrawn: true };
    return ranking;
  }

  test("a withdrawn entrant inside the top k is skipped and rank k+1 is promoted", () => {
    // p2 (rank 2) withdrew: the qualifiers become p1, p3, p4, p5.
    const preview = computeQualifiers(input({ ranking: withWithdrawn(1) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p3", "p4", "p5"]);
    expect(preview.withdrawnSkipped).toEqual(["p2"]);
    // Seeding closes the gap: four seeds, provenance keeps the stage rank.
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 3, playerId: "p3" },
      { seed: 3, entryRank: 4, playerId: "p4" },
      { seed: 4, entryRank: 5, playerId: "p5" },
    ]);
  });

  test("the withdrawn entrant still shows up in the preview, flagged", () => {
    const preview = computeQualifiers(input({ ranking: withWithdrawn(1) }));
    const eliminated = preview.eliminated;
    expect(eliminated.map((e) => e.entrantId)).toEqual(["p2", "p6", "p7", "p8"]);
    expect(eliminated.find((e) => e.entrantId === "p2")).toMatchObject({ withdrawn: true });
    expect(eliminated.find((e) => e.entrantId === "p6")?.withdrawn).toBeUndefined();
  });

  test("several withdrawals in the top k all pull up the next active entrants", () => {
    const preview = computeQualifiers(input({ ranking: withWithdrawn(0, 2) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p2", "p4", "p5", "p6"]);
    expect(preview.withdrawnSkipped).toEqual(["p1", "p3"]);
  });

  test("a withdrawal BELOW the cut changes nothing but is not counted as skipped", () => {
    const preview = computeQualifiers(input({ ranking: withWithdrawn(6) }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(preview.withdrawnSkipped).toEqual([]);
  });

  test("tie evaluation happens at the NEW effective boundary", () => {
    // p2 withdraws, so the cut moves down to p5/p6 — and those two share a rank,
    // which is undecidable. The original p4/p5 boundary was clean.
    const ranking = withWithdrawn(1);
    ranking[5] = { ...ranking[5], rank: ranking[4].rank, score: ranking[4].score, tiebreaks: ranking[4].tiebreaks };
    try {
      computeQualifiers(input({ ranking }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "ARBITER_MUST_RESOLVE" });
      expect((err as StageError).details).toMatchObject({
        tiedEntrantIds: ["p5", "p6"],
      });
    }
  });

  test("too few ACTIVE entrants for k is K_EXCEEDS_ROSTER", () => {
    // 8 ranked, 5 withdrawn → only 3 can advance, k = 4 is impossible.
    try {
      computeQualifiers(input({ ranking: withWithdrawn(0, 1, 2, 3, 4) }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "K_EXCEEDS_ROSTER" });
      expect((err as StageError).details).toMatchObject({ k: 4, rosterSize: 3 });
    }
  });

  test("previewHash changes when the active-entrant set changes", () => {
    // Same scores, same ranks, same tiebreaks — only the withdrawal differs. A
    // close() submitted with the earlier hash must be rejected as STALE_PREVIEW.
    const before = computePreviewHash({
      stageId: "stage-0",
      nextStageId: "stage-1",
      rule: TOP_K_TIEBREAK,
      ranking: cleanRanking(),
    });
    const after = computePreviewHash({
      stageId: "stage-0",
      nextStageId: "stage-1",
      rule: TOP_K_TIEBREAK,
      ranking: withWithdrawn(1),
    });
    expect(after).not.toBe(before);
  });
});

describe("computeQualifiers — guard rails", () => {
  test("k equal to the roster size advances everyone (no tie evaluation needed)", () => {
    // A pipeline may legitimately move the whole field on (e.g. an 8-player
    // Swiss qualifier feeding an 8-slot bracket). Erroring out here dead-ended
    // such a pipeline with no valid `k` at all: `kind: "ALL"` is not implemented,
    // and k = n - 1 would silently drop the last player.
    const preview = computeQualifiers(input({ rule: { ...TOP_K_TIEBREAK, k: 8 } }));
    expect(preview.qualified).toHaveLength(8);
    expect(preview.eliminated).toEqual([]);
    expect(preview.tiesAtCut).toEqual([]);
    expect(preview.nextStageSeeding.map((s) => s.seed)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test("k == n advances everyone even when the whole field is fully tied", () => {
    const ranking: StageRanking = Array.from({ length: 4 }, (_, i) => ({
      playerId: `p${i + 1}`,
      rank: 1,
      score: 2,
      tiebreaks: [],
    }));
    const preview = computeQualifiers(input({ ranking, rule: { ...TOP_K_TIEBREAK, k: 4 } }));
    expect(preview.qualified).toHaveLength(4);
  });

  test("k larger than the roster is an error", () => {
    try {
      computeQualifiers(input({ rule: { ...TOP_K_TIEBREAK, k: 99 } }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "K_EXCEEDS_ROSTER" });
    }
  });

  test("an empty ranking is an error, not an empty next stage", () => {
    try {
      computeQualifiers(input({ ranking: [] }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "K_EXCEEDS_ROSTER" });
    }
  });

  // Phase 6 implemented the PLAYOFF / ALL_ADVANCE policies (see
  // transition-playoff.test.ts); `kind: "ALL"` is the only variant left whose
  // entry size is unknowable at authoring time.
  test.each([
    [{ kind: "ALL" as const, seeding: "PRESERVE_RANK" as const, tieAtCut: "TIEBREAK" as const }],
    [{ kind: "ALL" as const, seeding: "MANUAL" as const, tieAtCut: "ALL_ADVANCE" as const }],
  ])("still-unimplemented variant %o fails with NOT_IMPLEMENTED", (rule) => {
    try {
      computeQualifiers(input({ rule: rule as TransitionRule }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "NOT_IMPLEMENTED" });
    }
  });

  test.each([
    [{ kind: "TOP_K" as const, k: 4, seeding: "MANUAL" as const, tieAtCut: "TIEBREAK" as const }],
    [
      {
        kind: "TOP_K" as const,
        k: 4,
        seeding: "SEEDING_MAP" as const,
        seedingMap: [
          [1, 1],
          [2, 2],
          [3, 3],
          [4, 4],
        ] as [number, number][],
        tieAtCut: "TIEBREAK" as const,
      },
    ],
  ])("Phase-5 seeding %o now executes", (rule) => {
    const preview = computeQualifiers(input({ rule: rule as TransitionRule }));
    expect(preview.nextStageSeeding).toHaveLength(4);
  });

  test("a ranking entry of the wrong kind is rejected (team id in an individual stage)", () => {
    const ranking: StageRanking = [
      { teamId: "tm1", rank: 1, score: 3, tiebreaks: [] },
      { teamId: "tm2", rank: 2, score: 2, tiebreaks: [] },
      { teamId: "tm3", rank: 3, score: 1, tiebreaks: [] },
    ];
    expect(() =>
      computeQualifiers(input({ ranking, rule: { ...TOP_K_TIEBREAK, k: 2 } })),
    ).toThrowError(StageError);
  });
});

describe("computeQualifiers — TOP_K_PER_GROUP", () => {
  const PER_GROUP: TransitionRule = {
    kind: "TOP_K_PER_GROUP",
    k: 2,
    seeding: "CROSS_GROUP_SNAKE",
    tieAtCut: "TIEBREAK",
  };

  /**
   * Grouped ranking, group-major (the shape `createScoreStageEngine.rankStage`
   * produces for a grouped stage): each group ranked 1..n on its own.
   * `sizes[i]` is group i's entrant count; ids are `<letter><rank>`.
   */
  function groupedRanking(
    sizes: number[],
    tweak?: (entry: StageRanking[number], groupIndex: number, rank: number) => StageRanking[number],
  ): StageRanking {
    const letters = "ABCDEFGH";
    const out: StageRanking = [];
    sizes.forEach((size, g) => {
      for (let rank = 1; rank <= size; rank++) {
        const base: StageRanking[number] = {
          playerId: `${letters[g]}${rank}`,
          rank,
          groupRank: rank,
          score: size - rank,
          tiebreaks: [{ type: "BUCHHOLZ" as const, value: 100 - rank }],
          group: `g${g}`,
          groupIndex: g,
          groupLabel: `Gruppe ${letters[g]}`,
        };
        out.push(tweak ? tweak(base, g, rank) : base);
      }
    });
    return out;
  }

  test("takes the top k of every group; the qualifier set is the union", () => {
    const preview = computeQualifiers(
      input({ rule: PER_GROUP, ranking: groupedRanking([4, 4]) }),
    );
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["A1", "A2", "B1", "B2"]);
    expect(preview.eliminated.map((e) => e.entrantId)).toEqual(["A3", "A4", "B3", "B4"]);
    // `k` is the TOTAL number of qualifiers (what the next stage's entry size is);
    // the per-group number stays available separately.
    expect(preview.k).toBe(4);
    expect(preview.kPerGroup).toBe(2);
  });

  test("cross-group seeding interleaves the groups: A1, B1, A2, B2", () => {
    const preview = computeQualifiers(
      input({ rule: PER_GROUP, ranking: groupedRanking([4, 4]) }),
    );
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "A1" },
      { seed: 2, entryRank: 1, playerId: "B1" },
      { seed: 3, entryRank: 2, playerId: "A2" },
      { seed: 4, entryRank: 2, playerId: "B2" },
    ]);
  });

  test("four groups, top 2 each → 8 seeds, all four winners ahead of the runners-up", () => {
    const preview = computeQualifiers(
      input({ rule: PER_GROUP, ranking: groupedRanking([4, 4, 4, 4]) }),
    );
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual([
      "A1",
      "B1",
      "C1",
      "D1",
      "A2",
      "B2",
      "C2",
      "D2",
    ]);
  });

  test("uneven groups are fine as long as every group has k active entrants", () => {
    const preview = computeQualifiers(
      input({ rule: PER_GROUP, ranking: groupedRanking([5, 3]) }),
    );
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["A1", "A2", "B1", "B2"]);
  });

  test("a group with fewer than k active entrants is K_EXCEEDS_ROSTER, naming the group", () => {
    try {
      computeQualifiers(input({ rule: PER_GROUP, ranking: groupedRanking([4, 1]) }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "K_EXCEEDS_ROSTER" });
      expect((err as StageError).details).toMatchObject({
        k: 2,
        groupIndex: 1,
        rosterSize: 1,
      });
    }
  });

  test("withdrawals are skipped per group and pull up that group's next active entrant", () => {
    const ranking = groupedRanking([4, 4], (entry, g, rank) =>
      g === 0 && rank === 2 ? { ...entry, withdrawn: true } : entry,
    );
    const preview = computeQualifiers(input({ rule: PER_GROUP, ranking }));
    expect(preview.qualified.map((q) => q.entrantId)).toEqual(["A1", "A3", "B1", "B2"]);
    expect(preview.withdrawnSkipped).toEqual(["A2"]);
    // Group B is untouched by group A's withdrawal.
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual([
      "A1",
      "B1",
      "A3",
      "B2",
    ]);
  });

  test("an undecidable cut in ONE group refuses the whole transition, naming that group", () => {
    // Group B's rank-2 and rank-3 share a rank → the k=2 cut splits them.
    const ranking = groupedRanking([4, 4], (entry, g, rank) =>
      g === 1 && rank === 3 ? { ...entry, rank: 2, score: entry.score + 1 } : entry,
    );
    try {
      computeQualifiers(input({ rule: PER_GROUP, ranking }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "ARBITER_MUST_RESOLVE" });
      expect((err as StageError).details).toMatchObject({
        groupIndex: 1,
        tiedEntrantIds: ["B2", "B3"],
        expectedQualifierCount: 4,
      });
    }
  });

  test("a score tie across a group's cut is reported with the group index", () => {
    const ranking = groupedRanking([4, 4], (entry, g, rank) =>
      g === 0 && rank === 3 ? { ...entry, score: entry.score + 1 } : entry,
    );
    const preview = computeQualifiers(input({ rule: PER_GROUP, ranking }));
    expect(preview.tiesAtCut).toHaveLength(1);
    expect(preview.tiesAtCut[0]).toMatchObject({
      groupIndex: 0,
      entrantIds: ["A2", "A3"],
      qualifiedEntrantIds: ["A2"],
      eliminatedEntrantIds: ["A3"],
      decidedBy: "BUCHHOLZ",
    });
  });

  test("a whole-stage TOP_K over a grouped ranking is refused, never silently sliced", () => {
    // Group A ranks 1..4 then group B ranks 1..4: a plain top-4 would take
    // group A's entire table (its ranks 1..4) and eliminate group B outright,
    // and it would even look like a clean cut because rank 4 and rank 1 differ.
    try {
      computeQualifiers(
        input({ rule: TOP_K_TIEBREAK, ranking: groupedRanking([4, 4]) }),
      );
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "PER_GROUP_CUT_REQUIRED" });
    }
  });

  test("an ungrouped ranking is refused — a per-group cut has nothing to split", () => {
    try {
      computeQualifiers(input({ rule: PER_GROUP, ranking: cleanRanking() }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "GROUPS_REQUIRED" });
    }
  });

  test("a single group is refused — TOP_K_PER_GROUP needs more than one group", () => {
    try {
      computeQualifiers(input({ rule: PER_GROUP, ranking: groupedRanking([6]) }));
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toMatchObject({ code: "GROUPS_REQUIRED" });
    }
  });

  test("team groups seed teamId", () => {
    const ranking: StageRanking = [
      { teamId: "ta1", rank: 1, score: 4, tiebreaks: [], group: "g0", groupIndex: 0 },
      { teamId: "ta2", rank: 2, score: 3, tiebreaks: [], group: "g0", groupIndex: 0 },
      { teamId: "ta3", rank: 3, score: 0, tiebreaks: [], group: "g0", groupIndex: 0 },
      { teamId: "tb1", rank: 1, score: 4, tiebreaks: [], group: "g1", groupIndex: 1 },
      { teamId: "tb2", rank: 2, score: 3, tiebreaks: [], group: "g1", groupIndex: 1 },
      { teamId: "tb3", rank: 3, score: 0, tiebreaks: [], group: "g1", groupIndex: 1 },
    ];
    const preview = computeQualifiers(input({ kind: "team", rule: PER_GROUP, ranking }));
    expect(preview.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, teamId: "ta1" },
      { seed: 2, entryRank: 1, teamId: "tb1" },
      { seed: 3, entryRank: 2, teamId: "ta2" },
      { seed: 4, entryRank: 2, teamId: "tb2" },
    ]);
  });

  test("PRESERVE_RANK over groups produces the same interleaved order", () => {
    const preview = computeQualifiers(
      input({
        rule: { ...PER_GROUP, seeding: "PRESERVE_RANK" },
        ranking: groupedRanking([4, 4]),
      }),
    );
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
  });

  test("SEEDING_MAP over a grouped cut reseeds explicitly", () => {
    const preview = computeQualifiers(
      input({
        rule: {
          ...PER_GROUP,
          seeding: "SEEDING_MAP",
          seedingMap: [
            [1, 1],
            [2, 3],
            [3, 2],
            [4, 4],
          ],
        },
        ranking: groupedRanking([4, 4]),
      }),
    );
    // Default order is A1,B1,A2,B2 → sources 1..4; B1 moves to seed 3.
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual([
      "A1",
      "A2",
      "B1",
      "B2",
    ]);
  });

  test("previewHash separates two rankings that differ only in group membership", () => {
    const a = computeQualifiers(input({ rule: PER_GROUP, ranking: groupedRanking([4, 4]) }));
    const swapped = groupedRanking([4, 4]).map((entry, i) =>
      i === 0 ? { ...entry, group: "g1", groupIndex: 1 } : entry,
    );
    // Same ids, ranks, scores and tiebreaks — only the group differs.
    expect(computePreviewHash({
      stageId: "stage-0",
      nextStageId: "stage-1",
      rule: PER_GROUP,
      ranking: swapped,
    })).not.toBe(a.previewHash);
  });
});

describe("previewHash", () => {
  test("is stable across calls with equal input", () => {
    expect(computeQualifiers(input()).previewHash).toBe(
      computeQualifiers(input()).previewHash,
    );
  });

  test("changes when a score changes", () => {
    const ranking = cleanRanking();
    ranking[2] = { ...ranking[2], score: ranking[2].score - 0.5 };
    expect(computeQualifiers(input({ ranking })).previewHash).not.toBe(
      computeQualifiers(input()).previewHash,
    );
  });

  test("changes when only a tiebreak value changes", () => {
    const ranking = cleanRanking();
    ranking[0] = { ...ranking[0], tiebreaks: [{ type: "BUCHHOLZ", value: 999 }] };
    expect(computeQualifiers(input({ ranking })).previewHash).not.toBe(
      computeQualifiers(input()).previewHash,
    );
  });

  test("changes when the rule changes (different k)", () => {
    expect(
      computeQualifiers(input({ rule: { ...TOP_K_TIEBREAK, k: 2 } })).previewHash,
    ).not.toBe(computeQualifiers(input()).previewHash);
  });

  test("changes when the order of two equal-looking entrants changes", () => {
    const ranking = cleanRanking();
    const swapped = [ranking[1], ranking[0], ...ranking.slice(2)];
    expect(computeQualifiers(input({ ranking: swapped })).previewHash).not.toBe(
      computeQualifiers(input({ ranking })).previewHash,
    );
  });

  test("computePreviewHash is available for the ARBITER_MUST_RESOLVE path (no cut needed)", () => {
    const ranking = cleanRanking();
    const hash = computePreviewHash({
      stageId: "stage-0",
      nextStageId: "stage-1",
      rule: TOP_K_TIEBREAK,
      ranking,
    });
    expect(hash).toBe(computeQualifiers(input({ ranking })).previewHash);
  });

  test("is a hex digest, not the raw payload", () => {
    expect(computeQualifiers(input()).previewHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("executeTransition", () => {
  interface FakeTx {
    stageSlot: {
      count: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    stage: { update: ReturnType<typeof vi.fn> };
  }

  function fakeTx(existingSlots = 0): FakeTx {
    return {
      stageSlot: {
        count: vi.fn().mockResolvedValue(existingSlots),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      stage: { update: vi.fn().mockResolvedValue({}) },
    };
  }

  const seeding = computeQualifiers(input()).nextStageSeeding;

  test("writes one StageSlot per qualifier with seed + entryRank", async () => {
    const tx = fakeTx();
    const result = await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });

    expect(result).toMatchObject({ slotsCreated: 4, alreadyApplied: false });
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "p1" },
        { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "p2" },
        { stageId: "stage-1", seed: 3, entryRank: 3, playerId: "p3" },
        { stageId: "stage-1", seed: 4, entryRank: 4, playerId: "p4" },
      ],
    });
  });

  test("marks the closing stage COMPLETED", async () => {
    const tx = fakeTx();
    await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
  });

  test("leaves the next stage PENDING — it activates when its first round is generated", async () => {
    const tx = fakeTx();
    await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });
    const updatedIds = tx.stage.update.mock.calls.map(
      (c) => (c[0] as { where: { id: string } }).where.id,
    );
    expect(updatedIds).toEqual(["stage-0"]);
  });

  test("idempotent: a second run creates no slots and re-writes nothing", async () => {
    const tx = fakeTx(4); // next stage already holds its roster
    const result = await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "COMPLETED", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });
    expect(result).toMatchObject({ slotsCreated: 0, alreadyApplied: true });
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
    expect(tx.stage.update).not.toHaveBeenCalled();
  });

  test("a half-applied close still completes the stage on re-run", async () => {
    // Slots exist but the stage never flipped (e.g. the process died between
    // the two writes in an older, non-transactional call path).
    const tx = fakeTx(4);
    await executeTransition(tx as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding,
    });
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
  });

  test("empty seeding is refused — a next stage with no entrants is never written", async () => {
    const tx = fakeTx();
    await expect(
      executeTransition(tx as never, {
        stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
        nextStage: { id: "stage-1" },
        seeding: [],
      }),
    ).rejects.toMatchObject({ code: "INVALID_OVERRIDES" });
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
  });
});

/**
 * The slot row a seed assignment becomes (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5 fix round): `executeTransition` (plain and append) and
 * `insertPlayoffStage` (playoff.test.ts) write `teamId` when the seed carries
 * a truthy team id, else `playerId` — team-first, by truthiness, unlike the
 * coalescing `slotEntrantId` (player first, by `??`). Strict equality, so a
 * `playerId: undefined` key is visible.
 */
describe("executeTransition — the entrant of each written slot", () => {
  const SHAPES: [string, SeedAssignment, Record<string, unknown>][] = [
    ["individual", { seed: 1, entryRank: 1, playerId: "p1" }, { playerId: "p1" }],
    ["team", { seed: 1, entryRank: 1, teamId: "t1" }, { teamId: "t1" }],
    ["both ids: the team wins", { seed: 1, entryRank: 1, playerId: "p2", teamId: "t2" }, { teamId: "t2" }],
    ["neither: playerId undefined", { seed: 1, entryRank: 1 }, { playerId: undefined }],
    ["an empty team id is falsy: the player", { seed: 1, entryRank: 1, playerId: "p3", teamId: "" }, { playerId: "p3" }],
  ];

  function tx(existing: { seed: number; playerId: string | null; teamId: string | null }[] = []) {
    return {
      stageSlot: {
        count: vi.fn().mockResolvedValue(existing.length),
        findMany: vi.fn().mockResolvedValue(existing),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      stage: { update: vi.fn().mockResolvedValue({}) },
    };
  }

  test.each(SHAPES)("%s (a fresh roster)", async (_label, seed, ref) => {
    const t = tx();
    await executeTransition(t as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding: [seed],
    });
    expect(t.stageSlot.createMany.mock.calls[0][0].data).toStrictEqual([
      { stageId: "stage-1", seed: 1, entryRank: 1, ...ref },
    ]);
  });

  test.each(SHAPES)("%s (appended after an existing slot)", async (_label, seed, ref) => {
    const t = tx([{ seed: 1, playerId: "px", teamId: null }]);
    await executeTransition(t as never, {
      stage: { id: "stage-0", status: "ACTIVE", rounds: 5 },
      nextStage: { id: "stage-1" },
      seeding: [seed],
      append: true,
    });
    expect(t.stageSlot.createMany.mock.calls[0][0].data).toStrictEqual([
      { stageId: "stage-1", seed: 2, entryRank: 1, ...ref },
    ]);
  });
});

/**
 * Team rankings through the coalescing reads of `computePreviewHash` and the
 * append check (docs/plans/entropy-refactoring-round-2.md, Issue 5 fix round):
 * a team entry has no player id, so a reading forced to the individual kind
 * would make every team the same `""`.
 */
describe("team entrants in the preview hash and the append check", () => {
  function teams(ids: string[], withdrawn: string[] = []): StageRanking {
    return ids.map((teamId, i) => ({
      teamId,
      rank: i + 1,
      score: 6 - i,
      tiebreaks: [],
      ...(withdrawn.includes(teamId) ? { withdrawn: true } : {}),
    }));
  }
  const hash = (ranking: StageRanking) =>
    computePreviewHash({ stageId: "stage-0", nextStageId: "stage-1", rule: TOP_K_TIEBREAK, ranking });

  test("two team rankings differing only in a team id hash differently", () => {
    expect(hash(teams(["t1", "t2", "t3"]))).not.toBe(hash(teams(["t1", "t2", "t9"])));
  });

  test("the ranked ids alone tell them apart (every team withdrawn, so no active list)", () => {
    expect(hash(teams(["t1", "t2"], ["t1", "t2"]))).not.toBe(hash(teams(["t1", "t9"], ["t1", "t9"])));
  });

  test("the active list alone tells them apart (same ranking, another team withdrawn)", () => {
    expect(hash(teams(["t1", "t2", "t3"], ["t2"]))).not.toBe(hash(teams(["t1", "t2", "t3"], ["t3"])));
  });

  function appendTx(existing: { seed: number; playerId: string | null; teamId: string | null }[]) {
    return {
      stageSlot: {
        findMany: vi.fn().mockResolvedValue(existing),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      stage: { update: vi.fn().mockResolvedValue({}) },
    };
  }
  const append = (tx: ReturnType<typeof appendTx>, seeding: SeedAssignment[]) =>
    executeTransition(tx as never, {
      stage: { id: "stage-p", status: "ACTIVE", rounds: 1 },
      nextStage: { id: "stage-1" },
      seeding,
      append: true,
    });

  test("teams appended onto other teams are written after them", async () => {
    const tx = appendTx([{ seed: 1, playerId: null, teamId: "tA" }]);
    const result = await append(tx, [{ seed: 1, entryRank: 2, teamId: "tB" }]);
    expect(result).toEqual({ slotsCreated: 1, alreadyApplied: false });
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [{ stageId: "stage-1", seed: 2, entryRank: 2, teamId: "tB" }],
    });
  });

  test("a retried append of the same team is recognised: nothing written", async () => {
    const tx = appendTx([{ seed: 1, playerId: null, teamId: "tA" }]);
    const result = await append(tx, [{ seed: 1, entryRank: 2, teamId: "tA" }]);
    expect(result).toEqual({ slotsCreated: 0, alreadyApplied: true });
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
  });

  test("a half-seeded team append is refused", async () => {
    const tx = appendTx([{ seed: 1, playerId: null, teamId: "tA" }]);
    await expect(
      append(tx, [
        { seed: 1, entryRank: 2, teamId: "tA" },
        { seed: 2, entryRank: 3, teamId: "tB" },
      ]),
    ).rejects.toMatchObject({ code: "INVALID_OVERRIDES" });
  });
});
