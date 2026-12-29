import { describe, test, expect, vi } from "vitest";

/**
 * The cut at a stage transition, as the arbiter meets it in the transition
 * dialog (docs/plans/multi-stage-pipeline.md §Transition, §Cut-tie semantics):
 * who advances, who is out, which tie straddles the line and what the policy
 * does with it. Expected values are worked out by hand from the rules:
 *
 *  - the cut takes the first k ACTIVE entrants in ranking order;
 *  - two entrants are tied iff the ranking gave them the same rank;
 *  - TIEBREAK refuses an undecidable cut, PLAYOFF plans a Stichkampf for the
 *    disputed seats, ALL_ADVANCE takes the whole tied block;
 *  - a per-group cut is the same cut in every group.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  computePreviewHash,
  computeQualifiers,
  effectiveTransitionRule,
  executeTransition,
  findNextStage,
  seedingFromQualifiers,
  toQualifierEntry,
  type ComputeQualifiersInput,
  type QualifierPreview,
} from "../transition";
import { StageError, type StageExecutor, type StageRanking, type StageRankingEntry } from "../types";
import type { Stage } from "@/generated/prisma/client";
import type { TransitionRule } from "@/lib/validations/stage";

type Policy = TransitionRule["tieAtCut"];

function rule(k: number, tieAtCut: Policy = "TIEBREAK", over: Partial<TransitionRule> = {}): TransitionRule {
  return { kind: "TOP_K", k, seeding: "PRESERVE_RANK", tieAtCut, ...over } as TransitionRule;
}

function perGroup(k: number, tieAtCut: Policy = "TIEBREAK", over: Partial<TransitionRule> = {}): TransitionRule {
  return { kind: "TOP_K_PER_GROUP", k, seeding: "CROSS_GROUP_SNAKE", tieAtCut, ...over } as TransitionRule;
}

/**
 * A ranking from a compact spec: `[id, rank, score, buchholz?, extras?]`.
 * Buchholz omitted → no tiebreak values at all.
 */
type Spec = [string, number, number, number?, Partial<StageRankingEntry>?];
function ranking(rows: Spec[]): StageRanking {
  return rows.map(([id, rank, score, bh, extra]) => ({
    playerId: id,
    rank,
    score,
    tiebreaks: bh === undefined ? [] : [{ type: "BUCHHOLZ" as const, value: bh }],
    ...(extra ?? {}),
  }));
}

function group(label: string, index: number, rows: Spec[]): StageRanking {
  return ranking(rows).map((row) => ({ ...row, groupIndex: index, groupLabel: label, group: `g${index}` }));
}

function cut(r: TransitionRule, rows: StageRanking, over: Partial<ComputeQualifiersInput> = {}): QualifierPreview {
  return computeQualifiers({ stageId: "s0", nextStageId: "s1", kind: "individual", rule: r, ranking: rows, ...over });
}

function cutError(r: TransitionRule, rows: StageRanking, over: Partial<ComputeQualifiersInput> = {}): StageError {
  try {
    cut(r, rows, over);
  } catch (err) {
    if (err instanceof StageError) return err;
    throw err;
  }
  throw new Error("expected a StageError");
}

const q = (preview: QualifierPreview) => preview.qualified.map((e) => e.entrantId);
const out = (preview: QualifierPreview) => preview.eliminated.map((e) => e.entrantId);
const seeds = (preview: QualifierPreview) => preview.nextStageSeeding.map((s) => s.playerId ?? s.teamId);

/** Ten players, ranks 1..10, scores 10..1, Buchholz 50..41 — no ties. */
const TEN: Spec[] = Array.from({ length: 10 }, (_, i) => [`p${i + 1}`, i + 1, 10 - i, 50 - i] as Spec);

// ─── Plain cuts ───────────────────────────────────────────────────────────

describe("whole-field cut, all ranks distinct", () => {
  test.each([1, 2, 3, 5, 8, 9, 10])("top %i of 10 takes p1..p%i", (k) => {
    const preview = cut(rule(k), ranking(TEN));
    expect(q(preview)).toEqual(TEN.slice(0, k).map((s) => s[0]));
    expect(out(preview)).toEqual(TEN.slice(k).map((s) => s[0]));
    expect(preview.k).toBe(k);
    expect(preview.tiesAtCut).toEqual([]);
  });

  test("k = 11 of 10 is K_EXCEEDS_ROSTER with the active and ranked sizes", () => {
    const err = cutError(rule(11), ranking(TEN));
    expect(err.code).toBe("K_EXCEEDS_ROSTER");
    expect(err.details).toEqual({ k: 11, rosterSize: 10, rankedSize: 10 });
  });

  test("qualified and eliminated together are the whole table, nobody twice", () => {
    const preview = cut(rule(4), ranking(TEN));
    const all = [...q(preview), ...out(preview)];
    expect(new Set(all).size).toBe(10);
    expect(all.sort()).toEqual(TEN.map((s) => s[0]).sort());
  });

  test("the preview echoes the policy and seeding it cut with", () => {
    const preview = cut(rule(2, "ALL_ADVANCE", { seeding: "MANUAL" }), ranking(TEN));
    expect(preview.policy).toBe("ALL_ADVANCE");
    expect(preview.seeding).toBe("MANUAL");
    expect(preview.kPerGroup).toBeUndefined();
  });

  test("a single-player stage with k = 1: the player advances", () => {
    const preview = cut(rule(1), ranking([["solo", 1, 0]]));
    expect(q(preview)).toEqual(["solo"]);
    expect(out(preview)).toEqual([]);
  });

  test("a qualifier entry carries rank, score and tiebreaks unchanged", () => {
    const preview = cut(rule(1), ranking([["a", 1, 4.5, 17.5], ["b", 2, 3, 12]]));
    expect(preview.qualified[0]).toEqual({
      entrantId: "a",
      playerId: "a",
      rank: 1,
      score: 4.5,
      tiebreaks: [{ type: "BUCHHOLZ", value: 17.5 }],
    });
  });
});

// ─── Tie exactly at the cut ───────────────────────────────────────────────

/** p3 and p4 share rank 3 on 6 points with no tiebreak to split them. */
const TIED_3_4: Spec[] = [
  ["p1", 1, 8, 30],
  ["p2", 2, 7, 29],
  ["p3", 3, 6, 28],
  ["p4", 3, 6, 28],
  ["p5", 5, 5, 27],
  ["p6", 6, 4, 26],
];

describe("an undecidable tie straddling the cut", () => {
  test("TIEBREAK: ARBITER_MUST_RESOLVE with the tied pair, the rank and the score", () => {
    const err = cutError(rule(3), ranking(TIED_3_4));
    expect(err.code).toBe("ARBITER_MUST_RESOLVE");
    expect(err.details).toMatchObject({ tiedEntrantIds: ["p3", "p4"], cutRank: 3, score: 6, expectedQualifierCount: 3 });
    expect(typeof err.details?.previewHash).toBe("string");
  });

  test("TIEBREAK: the refusal carries the same hash a preview of that ranking would", () => {
    const err = cutError(rule(3), ranking(TIED_3_4));
    expect(err.details?.previewHash).toBe(
      computePreviewHash({ stageId: "s0", nextStageId: "s1", rule: rule(3), ranking: ranking(TIED_3_4) }),
    );
  });

  test("the cut on the far side of the tied block is clean: top 2 and top 4", () => {
    expect(q(cut(rule(2), ranking(TIED_3_4)))).toEqual(["p1", "p2"]);
    expect(q(cut(rule(4), ranking(TIED_3_4)))).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("PLAYOFF: a knockout Stichkampf for one seat; nobody of the pair is eliminated yet", () => {
    const preview = cut(rule(3, "PLAYOFF"), ranking(TIED_3_4));
    expect(q(preview)).toEqual(["p1", "p2"]);
    expect(out(preview)).toEqual(["p5", "p6"]);
    expect(preview.k).toBe(2);
    expect(preview.playoff).toEqual({
      tiedEntrantIds: ["p3", "p4"],
      disputedSeats: 1,
      definiteQualifierIds: ["p1", "p2"],
      expectedQualifierCount: 3,
      pairingSystem: "KNOCKOUT",
      cutRank: 3,
      score: 6,
    });
  });

  test("ALL_ADVANCE: both advance, the roster grows to 4", () => {
    const preview = cut(rule(3, "ALL_ADVANCE"), ranking(TIED_3_4));
    expect(q(preview)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(preview.k).toBe(4);
    expect(preview.tiesAtCut).toEqual([
      { score: 6, entrantIds: ["p3", "p4"], qualifiedEntrantIds: ["p3", "p4"], eliminatedEntrantIds: [], decidedBy: null },
    ]);
    expect(preview.nextStageSeeding.map((s) => s.entryRank)).toEqual([1, 2, 3, 3]);
  });

  test("k = 1 with a shared first place: TIEBREAK refuses, PLAYOFF plans a final for the title seat", () => {
    const rows = ranking([["a", 1, 5], ["b", 1, 5], ["c", 3, 1]]);
    expect(cutError(rule(1), rows).details).toMatchObject({ tiedEntrantIds: ["a", "b"], cutRank: 1 });
    expect(cut(rule(1, "PLAYOFF"), rows).playoff).toMatchObject({ disputedSeats: 1, definiteQualifierIds: [] });
  });

  test("a five-way tie for two seats under PLAYOFF: a round robin of five, two seats", () => {
    const rows = ranking([
      ["a", 1, 6],
      ["b", 2, 4],
      ["c", 2, 4],
      ["d", 2, 4],
      ["e", 2, 4],
      ["f", 2, 4],
      ["g", 7, 0],
    ]);
    const preview = cut(rule(3, "PLAYOFF"), rows);
    expect(preview.playoff).toMatchObject({
      tiedEntrantIds: ["b", "c", "d", "e", "f"],
      disputedSeats: 2,
      pairingSystem: "ROUND_ROBIN",
      definiteQualifierIds: ["a"],
    });
    expect(out(preview)).toEqual(["g"]);
  });

  test("ALL_ADVANCE over a five-way tie for two seats takes all five", () => {
    const rows = ranking([["a", 1, 6], ["b", 2, 4], ["c", 2, 4], ["d", 2, 4], ["e", 2, 4], ["f", 2, 4], ["g", 7, 0]]);
    expect(q(cut(rule(3, "ALL_ADVANCE"), rows))).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  test("equal score but a Buchholz difference is decided, and reported with BUCHHOLZ", () => {
    const rows = ranking([["a", 1, 5, 20], ["b", 2, 4, 18], ["c", 3, 4, 15], ["d", 4, 2, 10]]);
    for (const policy of ["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"] as const) {
      const preview = cut(rule(2, policy), rows);
      expect(q(preview)).toEqual(["a", "b"]);
      expect(preview.playoff).toBeUndefined();
      expect(preview.tiesAtCut).toEqual([
        { score: 4, entrantIds: ["b", "c"], qualifiedEntrantIds: ["b"], eliminatedEntrantIds: ["c"], decidedBy: "BUCHHOLZ" },
      ]);
    }
  });

  test("the deciding tiebreak is the FIRST that differs: equal Buchholz, different Sonneborn-Berger", () => {
    const rows: StageRanking = [
      { playerId: "a", rank: 1, score: 3, tiebreaks: [{ type: "BUCHHOLZ", value: 9 }, { type: "SONNEBORN_BERGER", value: 7 }] },
      { playerId: "b", rank: 2, score: 3, tiebreaks: [{ type: "BUCHHOLZ", value: 9 }, { type: "SONNEBORN_BERGER", value: 5 }] },
    ];
    expect(cut(rule(1), rows).tiesAtCut[0].decidedBy).toBe("SONNEBORN_BERGER");
  });

  test("a block of three on equal points split 2-1 by Buchholz lists the whole score block", () => {
    const rows = ranking([["a", 1, 4, 20], ["b", 2, 4, 19], ["c", 3, 4, 18], ["d", 4, 1, 5]]);
    expect(cut(rule(2), rows).tiesAtCut[0]).toEqual({
      score: 4,
      entrantIds: ["a", "b", "c"],
      qualifiedEntrantIds: ["a", "b"],
      eliminatedEntrantIds: ["c"],
      decidedBy: "BUCHHOLZ",
    });
  });

  test("all draws, nobody separable: any cut short of the field refuses", () => {
    const rows = ranking(["a", "b", "c", "d"].map((id) => [id, 1, 1.5] as Spec));
    for (const k of [1, 2, 3]) expect(cutError(rule(k), rows).code).toBe("ARBITER_MUST_RESOLVE");
    expect(q(cut(rule(4), rows))).toEqual(["a", "b", "c", "d"]);
  });
});

// ─── Withdrawals ──────────────────────────────────────────────────────────

describe("withdrawn players around the cut", () => {
  const withdrawn = (ids: string[]) => ranking(TEN.map(([id, r, s, b]) => [id, r, s, b, ids.includes(id) ? { withdrawn: true } : {}]));

  test("the withdrawn leader is out, flagged, and counted as skipped", () => {
    const preview = cut(rule(3), withdrawn(["p1"]));
    expect(q(preview)).toEqual(["p2", "p3", "p4"]);
    expect(preview.withdrawnSkipped).toEqual(["p1"]);
    expect(preview.eliminated[0]).toMatchObject({ entrantId: "p1", withdrawn: true });
  });

  test("the whole top three withdrawn: p4..p6 advance and all three are skipped", () => {
    const preview = cut(rule(3), withdrawn(["p1", "p2", "p3"]));
    expect(q(preview)).toEqual(["p4", "p5", "p6"]);
    expect(preview.withdrawnSkipped).toEqual(["p1", "p2", "p3"]);
  });

  test("a withdrawal right below the cut skips nobody", () => {
    const preview = cut(rule(3), withdrawn(["p4"]));
    expect(q(preview)).toEqual(["p1", "p2", "p3"]);
    expect(preview.withdrawnSkipped).toEqual([]);
  });

  test("withdrawals leave exactly k active: they all advance", () => {
    const preview = cut(rule(3), withdrawn(["p4", "p5", "p6", "p7", "p8", "p9", "p10"]));
    expect(q(preview)).toEqual(["p1", "p2", "p3"]);
  });

  test("withdrawals leave fewer than k active: K_EXCEEDS_ROSTER counts the active ones", () => {
    const err = cutError(rule(3), withdrawn(["p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"]));
    expect(err.details).toMatchObject({ rosterSize: 2, rankedSize: 10 });
  });

  test("a withdrawn player tied at the new boundary does not make it undecidable", () => {
    // p3 withdraws; the cut of 3 is now between p4 (rank 3) and p5 (rank 5): clean.
    const rows = ranking(TIED_3_4.map(([id, r, s, b]) => [id, r, s, b, id === "p3" ? { withdrawn: true } : {}]));
    const preview = cut(rule(3), rows);
    expect(q(preview)).toEqual(["p1", "p2", "p4"]);
    expect(preview.withdrawnSkipped).toEqual(["p3"]);
  });

  test("a withdrawal above an undecidable tie moves the cut INTO it", () => {
    // p1 withdraws; the cut of 2 now falls between p3 and p4 (both rank 3).
    const rows = ranking(TIED_3_4.map(([id, r, s, b]) => [id, r, s, b, id === "p1" ? { withdrawn: true } : {}]));
    expect(cutError(rule(2), rows).details).toMatchObject({ tiedEntrantIds: ["p3", "p4"] });
  });

  test("ALL_ADVANCE never takes the withdrawn member of a tied block", () => {
    const rows = ranking([["a", 1, 5], ["b", 2, 3], ["c", 2, 3, undefined, { withdrawn: true }], ["d", 2, 3], ["e", 5, 0]]);
    const preview = cut(rule(2, "ALL_ADVANCE"), rows);
    expect(q(preview)).toEqual(["a", "b", "d"]);
    expect(preview.tiesAtCut[0].entrantIds).toEqual(["b", "d"]);
  });

  test("PLAYOFF never seats the withdrawn member of a tied block in the Stichkampf", () => {
    const rows = ranking([["a", 1, 5], ["b", 2, 3], ["c", 2, 3, undefined, { withdrawn: true }], ["d", 2, 3], ["e", 5, 0]]);
    const preview = cut(rule(2, "PLAYOFF"), rows);
    expect(preview.playoff?.tiedEntrantIds).toEqual(["b", "d"]);
    expect(out(preview)).toEqual(["c", "e"]);
  });

  test("the hash moves when a player withdraws even though no rank, score or tiebreak moved", () => {
    const before = computePreviewHash({ stageId: "s0", nextStageId: "s1", rule: rule(3), ranking: ranking(TEN) });
    const after = computePreviewHash({ stageId: "s0", nextStageId: "s1", rule: rule(3), ranking: withdrawn(["p9"]) });
    expect(after).not.toBe(before);
  });
});

// ─── Per-group cuts ───────────────────────────────────────────────────────

describe("TOP_K_PER_GROUP", () => {
  const A = (rows: Spec[]) => group("A", 0, rows);
  const B = (rows: Spec[]) => group("B", 1, rows);
  const C = (rows: Spec[]) => group("C", 2, rows);

  test("three groups of 4, top 1 each: the three group winners, seeded in group order", () => {
    const rows = [
      ...A([["a1", 1, 3], ["a2", 2, 2], ["a3", 3, 1], ["a4", 4, 0]]),
      ...B([["b1", 1, 3], ["b2", 2, 2], ["b3", 3, 1], ["b4", 4, 0]]),
      ...C([["c1", 1, 3], ["c2", 2, 2], ["c3", 3, 1], ["c4", 4, 0]]),
    ];
    const preview = cut(perGroup(1), rows);
    expect(seeds(preview)).toEqual(["a1", "b1", "c1"]);
    expect(preview.k).toBe(3);
    expect(preview.kPerGroup).toBe(1);
  });

  test("the groups are taken in groupIndex order even when the ranking lists B first", () => {
    const rows = [...B([["b1", 1, 2], ["b2", 2, 0]]), ...A([["a1", 1, 2], ["a2", 2, 0]])];
    expect(seeds(cut(perGroup(1), rows))).toEqual(["a1", "b1"]);
  });

  test("qualified stays in ranking order (group-major) while the seeds interleave", () => {
    const rows = [...A([["a1", 1, 2], ["a2", 2, 1], ["a3", 3, 0]]), ...B([["b1", 1, 2], ["b2", 2, 1], ["b3", 3, 0]])];
    const preview = cut(perGroup(2), rows);
    expect(q(preview)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(seeds(preview)).toEqual(["a1", "b1", "a2", "b2"]);
  });

  test("a group of exactly k plays for nothing: all its players advance", () => {
    const rows = [...A([["a1", 1, 1], ["a2", 2, 0]]), ...B([["b1", 1, 3], ["b2", 2, 2], ["b3", 3, 1]])];
    expect(q(cut(perGroup(2), rows))).toEqual(["a1", "a2", "b1", "b2"]);
  });

  test("a group with every player withdrawn: K_EXCEEDS_ROSTER naming that group", () => {
    const rows = [
      ...A([["a1", 1, 1], ["a2", 2, 0]]),
      ...B([["b1", 1, 1, undefined, { withdrawn: true }], ["b2", 2, 0, undefined, { withdrawn: true }]]),
    ];
    const err = cutError(perGroup(1), rows);
    expect(err.code).toBe("K_EXCEEDS_ROSTER");
    expect(err.details).toMatchObject({ groupIndex: 1, rosterSize: 0 });
  });

  test("an undecidable tie in group B refuses the whole close and names B", () => {
    const rows = [...A([["a1", 1, 2], ["a2", 2, 0]]), ...B([["b1", 1, 1], ["b2", 1, 1], ["b3", 3, 0]])];
    const err = cutError(perGroup(1), rows);
    expect(err.details).toMatchObject({ groupIndex: 1, groupLabel: "B", tiedEntrantIds: ["b1", "b2"], expectedQualifierCount: 2 });
  });

  test("ALL_ADVANCE widens only the tied group", () => {
    const rows = [...A([["a1", 1, 2], ["a2", 2, 0], ["a3", 3, 0]]), ...B([["b1", 1, 1], ["b2", 1, 1], ["b3", 3, 0]])];
    const preview = cut(perGroup(1, "ALL_ADVANCE"), rows);
    expect(q(preview)).toEqual(["a1", "b1", "b2"]);
    expect(preview.k).toBe(3);
    expect(preview.tiesAtCut[0]).toMatchObject({ groupIndex: 1, groupLabel: "B" });
  });

  test("PLAYOFF in one group keeps the other group's winner definite", () => {
    const rows = [...A([["a1", 1, 2], ["a2", 2, 0]]), ...B([["b1", 1, 1], ["b2", 1, 1], ["b3", 3, 0]])];
    const preview = cut(perGroup(1, "PLAYOFF"), rows);
    expect(preview.playoff).toMatchObject({ groupIndex: 1, tiedEntrantIds: ["b1", "b2"], definiteQualifierIds: ["a1"], expectedQualifierCount: 2 });
    expect(out(preview)).toEqual(["a2", "b3"]);
  });

  test("PLAYOFF ties in two groups: MULTIPLE_PLAYOFFS_REQUIRED listing both", () => {
    const rows = [...A([["a1", 1, 1], ["a2", 1, 1]]), ...B([["b1", 1, 1], ["b2", 1, 1], ["b3", 3, 0]])];
    const err = cutError(perGroup(1, "PLAYOFF"), rows);
    expect(err.code).toBe("MULTIPLE_PLAYOFFS_REQUIRED");
    expect((err.details?.playoffs as unknown[]).length).toBe(2);
    expect(err.details?.expectedQualifierCount).toBe(2);
  });

  test("a row without a group in a per-group cut: GROUPS_REQUIRED naming that entrant", () => {
    const rows = [...A([["a1", 1, 1], ["a2", 2, 0]]), ...ranking([["x", 1, 0]])];
    const err = cutError(perGroup(1), rows);
    expect(err.code).toBe("GROUPS_REQUIRED");
    expect(err.details).toEqual({ entrantId: "x" });
  });

  test("uneven groups 5 and 3, top 2: the 5-group's 3rd is out though it scored more than the 3-group's 2nd", () => {
    const rows = [
      ...A([["a1", 1, 4], ["a2", 2, 3], ["a3", 3, 2.5], ["a4", 4, 0.5], ["a5", 5, 0]]),
      ...B([["b1", 1, 2], ["b2", 2, 1], ["b3", 3, 0]]),
    ];
    const preview = cut(perGroup(2), rows);
    expect(q(preview)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(out(preview)).toContain("a3");
  });

  test("group label travels with every qualifier and eliminated entry", () => {
    const rows = [...A([["a1", 1, 1], ["a2", 2, 0]]), ...B([["b1", 1, 1], ["b2", 2, 0]])];
    const preview = cut(perGroup(1), rows);
    expect(preview.qualified.map((e) => e.groupLabel)).toEqual(["A", "B"]);
    expect(preview.eliminated.map((e) => e.groupIndex)).toEqual([0, 1]);
  });
});

// ─── WAM outsideGroups and the effective rule ─────────────────────────────

describe("effectiveTransitionRule", () => {
  const oneGroup = ranking([["a", 1, 2, undefined, { groupIndex: null }], ["b", 2, 1, undefined, { groupIndex: null }]]);
  const twoGroups = [...group("A", 0, [["a", 1, 1]]), ...group("B", 1, [["b", 1, 1]])];

  test("a WAM of one group reads a per-group rule as TOP_K and drops the cross-group seeding", () => {
    expect(effectiveTransitionRule(perGroup(1), oneGroup, "WAM")).toEqual({
      kind: "TOP_K",
      k: 1,
      seeding: "PRESERVE_RANK",
      tieAtCut: "TIEBREAK",
    });
  });

  test("…but keeps an explicit SEEDING_MAP", () => {
    const r = perGroup(2, "TIEBREAK", { seeding: "SEEDING_MAP", seedingMap: [[1, 2], [2, 1]] });
    expect(effectiveTransitionRule(r, oneGroup, "WAM")).toMatchObject({ kind: "TOP_K", seeding: "SEEDING_MAP" });
  });

  test("a WAM of two groups keeps the stored rule", () => {
    const r = perGroup(1);
    expect(effectiveTransitionRule(r, twoGroups, "WAM")).toBe(r);
  });

  test("rows of a dead group outside the cut do not count as a group", () => {
    const rows = [
      ...ranking([["a", 1, 2, undefined, { groupIndex: null }]]),
      ...group("C", 1, [["c", 1, 0, undefined, { outsideGroups: true }]]),
    ];
    expect(effectiveTransitionRule(perGroup(1), rows, "WAM").kind).toBe("TOP_K");
  });

  test.each(["ROUND_ROBIN", "SWISS", undefined])("never for a %s stage", (system) => {
    const r = perGroup(1);
    expect(effectiveTransitionRule(r, oneGroup, system)).toBe(r);
  });

  test("a whole-field rule of a WAM is returned untouched", () => {
    const r = rule(2);
    expect(effectiveTransitionRule(r, oneGroup, "WAM")).toBe(r);
  });
});

describe("entrants outside the WAM cut groups", () => {
  test("they are listed as eliminated and never fill a seat, even ranked first", () => {
    const rows = ranking([
      ["u", 1, 9, undefined, { outsideGroups: true }],
      ["a", 1, 3],
      ["b", 2, 2],
      ["c", 3, 1],
    ]);
    const preview = cut(rule(2), rows);
    expect(q(preview)).toEqual(["a", "b"]);
    expect(out(preview)).toEqual(["u", "c"]);
    expect(preview.withdrawnSkipped).toEqual([]);
  });

  test("they do not count toward the roster: k over the grouped players is K_EXCEEDS_ROSTER", () => {
    const rows = ranking([["a", 1, 3], ["u", 2, 0, undefined, { outsideGroups: true }]]);
    expect(cutError(rule(2), rows).details).toMatchObject({ rosterSize: 1, rankedSize: 1 });
  });
});

// ─── Guard rails ──────────────────────────────────────────────────────────

describe("guard rails", () => {
  test('kind "ALL" refuses with NOT_IMPLEMENTED before looking at the ranking', () => {
    const err = cutError({ kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" }, []);
    expect(err.code).toBe("NOT_IMPLEMENTED");
  });

  test("a team stage needs team ids", () => {
    const err = cutError(rule(1), ranking([["p", 1, 1]]), { kind: "team" });
    expect(err.code).toBe("INVALID_OVERRIDES");
  });

  test("a TEAM stage's qualifiers and seeds carry teamId only", () => {
    const rows: StageRanking = [
      { teamId: "t1", rank: 1, score: 10, tiebreaks: [] },
      { teamId: "t2", rank: 2, score: 8, tiebreaks: [] },
    ];
    const preview = cut(rule(1), rows, { kind: "team" });
    expect(preview.qualified[0]).toEqual({ entrantId: "t1", teamId: "t1", rank: 1, score: 10, tiebreaks: [] });
    expect(preview.nextStageSeeding).toEqual([{ seed: 1, entryRank: 1, teamId: "t1" }]);
  });

  test("a team stage cut between two teams sharing rank under ALL_ADVANCE takes both", () => {
    const rows: StageRanking = [
      { teamId: "t1", rank: 1, score: 10, tiebreaks: [] },
      { teamId: "t2", rank: 2, score: 8, tiebreaks: [] },
      { teamId: "t3", rank: 2, score: 8, tiebreaks: [] },
      { teamId: "t4", rank: 2, score: 8, tiebreaks: [] },
    ];
    expect(cut(rule(2, "ALL_ADVANCE"), rows, { kind: "team" }).qualified.map((e) => e.entrantId)).toEqual(["t1", "t2", "t3", "t4"]);
  });

  test("toQualifierEntry flags a withdrawn entrant and copies a null group", () => {
    const entry = toQualifierEntry({ playerId: "x", rank: 3, score: 1, tiebreaks: [], withdrawn: true, group: null, groupIndex: null }, "individual", "x");
    expect(entry).toEqual({ entrantId: "x", playerId: "x", rank: 3, score: 1, tiebreaks: [], withdrawn: true, group: null, groupIndex: null });
  });
});

// ─── The preview hash ─────────────────────────────────────────────────────

describe("previewHash: what a confirmed preview depends on", () => {
  const base = { stageId: "s0", nextStageId: "s1", rule: rule(3), ranking: ranking(TEN) };
  const h = (over: Partial<typeof base>) => computePreviewHash({ ...base, ...over });

  test.each([
    ["another stage", { stageId: "s9" }],
    ["another next stage", { nextStageId: "s9" }],
    ["another tie policy", { rule: rule(3, "PLAYOFF") }],
    ["another seeding", { rule: rule(3, "TIEBREAK", { seeding: "MANUAL" }) }],
    ["per group instead of whole field", { rule: perGroup(3, "TIEBREAK", { seeding: "PRESERVE_RANK" }) }],
    ["a re-ranked pair (rank 2 and 3 swapped)", { ranking: ranking([TEN[0], TEN[2], TEN[1], ...TEN.slice(3)]) }],
    ["a half point corrected", { ranking: ranking([[TEN[0][0], 1, 9.5, 50], ...TEN.slice(1)]) }],
  ])("changes for %s", (_label, over) => {
    expect(h(over as Partial<typeof base>)).not.toBe(h({}));
  });

  test("a different seeding map changes it", () => {
    const m1 = rule(2, "TIEBREAK", { seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 2]] });
    const m2 = rule(2, "TIEBREAK", { seeding: "SEEDING_MAP", seedingMap: [[1, 2], [2, 1]] });
    expect(h({ rule: m1 })).not.toBe(h({ rule: m2 }));
  });

  test("moving a player into another group changes it", () => {
    const g1 = [...group("A", 0, [["a", 1, 1], ["b", 2, 0]]), ...group("B", 1, [["c", 1, 1]])];
    const g2 = [...group("A", 0, [["a", 1, 1]]), ...group("B", 1, [["b", 2, 0], ["c", 1, 1]])];
    expect(h({ ranking: g1 })).not.toBe(h({ ranking: g2 }));
  });

  test("a renamed group label does not invalidate a still-correct preview", () => {
    const g1 = group("A", 0, [["a", 1, 1]]);
    const g2 = g1.map((row) => ({ ...row, groupLabel: "Gruppe A" }));
    expect(h({ ranking: g1 })).toBe(h({ ranking: g2 }));
  });

  test("the derived seeding is not hashed: the same inputs hash the same", () => {
    expect(h({})).toBe(h({ ranking: ranking(TEN) }));
  });

  test("a 64-hex sha256 digest", () => {
    expect(h({})).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ─── Next stage, seeding numbering ────────────────────────────────────────

describe("findNextStage", () => {
  const st = (id: string, index: number) => ({ id, index }) as Stage;

  test("the lowest index above mine, not index + 1 (a playoff may sit in between)", () => {
    const stages = [st("s0", 0), st("ko", 2), st("po", 1)];
    expect(findNextStage(stages, stages[0])?.id).toBe("po");
  });

  test("a gap in the indexes is bridged", () => {
    const stages = [st("s0", 0), st("s5", 5)];
    expect(findNextStage(stages, stages[0])?.id).toBe("s5");
  });

  test("the terminal stage has none", () => {
    const stages = [st("s0", 0), st("s1", 1)];
    expect(findNextStage(stages, stages[1])).toBeNull();
  });
});

describe("seedingFromQualifiers", () => {
  test("numbers 1..n and keeps the exit rank, also after a withdrawal promoted rank 4", () => {
    const preview = cut(rule(3), ranking(TEN.map(([id, r, s, b]) => [id, r, s, b, id === "p2" ? { withdrawn: true } : {}])));
    expect(seedingFromQualifiers(preview.qualified, "individual", rule(3))).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 3, playerId: "p3" },
      { seed: 3, entryRank: 4, playerId: "p4" },
    ]);
  });
});

// ─── executeTransition corners ────────────────────────────────────────────

function fakeTx(existingSlots: Array<{ seed: number; playerId?: string | null; teamId?: string | null }> = []) {
  const created: unknown[] = [];
  const stageUpdates: unknown[] = [];
  const tx = {
    stageSlot: {
      count: vi.fn(async () => existingSlots.length),
      findMany: vi.fn(async () => existingSlots.map((s) => ({ playerId: null, teamId: null, ...s }))),
      createMany: vi.fn(async (args: { data: unknown[] }) => {
        created.push(...args.data);
        return { count: args.data.length };
      }),
    },
    stage: {
      update: vi.fn(async (args: unknown) => {
        stageUpdates.push(args);
        return {};
      }),
      updateMany: vi.fn(async (args: unknown) => {
        stageUpdates.push(args);
        return { count: 1 };
      }),
    },
  };
  return { tx: tx as unknown as StageExecutor, created, stageUpdates, raw: tx };
}

describe("executeTransition", () => {
  const stage = { id: "s0", status: "ACTIVE" as const, rounds: 5 };

  test("appending two playoff winners after six definite seeds continues at 7 and 8", async () => {
    const { tx, created } = fakeTx(Array.from({ length: 6 }, (_, i) => ({ seed: i + 1, playerId: `d${i}` })));
    const result = await executeTransition(tx, {
      stage,
      nextStage: { id: "ko" },
      seeding: [
        { seed: 1, entryRank: 7, playerId: "w1" },
        { seed: 2, entryRank: 7, playerId: "w2" },
      ],
      append: true,
    });
    expect(result).toEqual({ slotsCreated: 2, alreadyApplied: false });
    expect(created).toEqual([
      { stageId: "ko", seed: 7, entryRank: 7, playerId: "w1" },
      { stageId: "ko", seed: 8, entryRank: 7, playerId: "w2" },
    ]);
  });

  test("appending after non-contiguous seeds continues after the HIGHEST seed", async () => {
    const { tx, created } = fakeTx([{ seed: 1, playerId: "a" }, { seed: 5, playerId: "b" }]);
    await executeTransition(tx, { stage, nextStage: { id: "ko" }, seeding: [{ seed: 1, entryRank: 3, playerId: "w" }], append: true });
    expect(created).toEqual([{ stageId: "ko", seed: 6, entryRank: 3, playerId: "w" }]);
  });

  test("an empty seeding is refused even in append mode", async () => {
    const { tx, raw } = fakeTx();
    await expect(executeTransition(tx, { stage, nextStage: { id: "ko" }, seeding: [], append: true })).rejects.toMatchObject({
      code: "INVALID_OVERRIDES",
    });
    expect(raw.stageSlot.createMany).not.toHaveBeenCalled();
  });

  test("a retried close with the roster in place writes no slot", async () => {
    const { tx, created } = fakeTx([{ seed: 1, playerId: "p1" }]);
    const result = await executeTransition(tx, { stage, nextStage: { id: "ko" }, seeding: [{ seed: 1, entryRank: 1, playerId: "p9" }] });
    expect(result.alreadyApplied).toBe(true);
    expect(created).toEqual([]);
  });
});
