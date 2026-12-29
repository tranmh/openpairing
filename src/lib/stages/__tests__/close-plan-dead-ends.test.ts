import { describe, test, expect } from "vitest";

/**
 * No dead end at the close (review finding 2(b) of the WAM knockout on
 * stages). A WAM stage's groups are drawn after its pipeline is authored, so
 * its cut can only be checked against them at the close:
 *
 * - ONE WAM group is one table: a per-group rule is the plain top K of it
 *   (a cross-group seeding keeps the rank order);
 * - a whole-field TOP_K over two or more WAM groups is refused with an
 *   explained block the arbiter resolves (a qualifier list, or the rule
 *   edit while the next stage has no rounds);
 * - a K larger than the active entrants names the rule edit.
 */
import { isArbiterResolvableStageError, planStageClose, type StageClosePlanInput } from "../close-plan";
import type { StageRanking } from "../types";
import type { TransitionRule } from "@/lib/validations/stage";
import { transitionFailureMode } from "@/components/tournament/stage-transition-model";
import { StageError } from "../types";

const perGroup2: TransitionRule = { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" };
const topK4: TransitionRule = { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };

function oneTable(n = 5): StageRanking {
  return Array.from({ length: n }, (_, i) => ({
    playerId: `a${i + 1}`,
    rank: i + 1,
    score: n - i,
    tiebreaks: [],
    group: "A",
    groupIndex: null,
    groupLabel: "A",
    groupRank: i + 1,
  }));
}

function twoGroups(): StageRanking {
  return ["A", "B"].flatMap((label, g) =>
    Array.from({ length: 4 }, (_, i) => ({
      playerId: `${label.toLowerCase()}${i + 1}`,
      rank: i + 1,
      score: 4 - i,
      tiebreaks: [],
      group: label,
      groupIndex: g,
      groupLabel: label,
      groupRank: i + 1,
    })),
  );
}

const input = (rule: TransitionRule, ranking: StageRanking, extra: Partial<StageClosePlanInput> = {}): StageClosePlanInput => ({
  stageId: "s0",
  nextStageId: "s1",
  kind: "individual",
  rule,
  ranking,
  stageSystem: "WAM",
  ...extra,
});

describe("a WAM stage of one group: a per-group rule is the plain top K", () => {
  test("TOP_K_PER_GROUP k=2, cross-group seeding: the two best of the table, in rank order", () => {
    const plan = planStageClose(input(perGroup2, oneTable()));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.qualified.map((q) => q.entrantId)).toEqual(["a1", "a2"]);
    expect(plan.seeding.map((s) => [s.seed, s.playerId])).toEqual([
      [1, "a1"],
      [2, "a2"],
    ]);
  });

  test("not for another system: an ungrouped Swiss stage keeps GROUPS_REQUIRED", () => {
    const plan = planStageClose(input(perGroup2, oneTable(), { stageSystem: "SWISS" }));
    expect(plan).toMatchObject({ ok: false, code: "STAGE_GROUPS_REQUIRED" });
  });
});

describe("a whole-field TOP_K over two WAM groups: an explained block the arbiter resolves", () => {
  test("no list → 409 PER_GROUP_CUT_REQUIRED, the close wording, with the override material", () => {
    const plan = planStageClose(input(topK4, twoGroups()));
    expect(plan).toMatchObject({
      ok: false,
      status: 409,
      code: "STAGE_PER_GROUP_CUT_REQUIRED",
      messageKey: "perGroupCutRequiredAtClose",
      details: { expectedQualifierCount: 4, previewHash: expect.any(String) },
    });
  });

  test("it is arbiter-resolvable: the dialog switches to the override mode", () => {
    expect(isArbiterResolvableStageError(new StageError("PER_GROUP_CUT_REQUIRED", "x"))).toBe(true);
    expect(transitionFailureMode("STAGE_PER_GROUP_CUT_REQUIRED")).toBe("override");
  });

  test("a qualifier list of K resolves it", () => {
    const plan = planStageClose(input(topK4, twoGroups(), { confirmedQualifierIds: ["a1", "b1", "a2", "b2"] }));
    expect(plan).toMatchObject({ ok: true, resolvedByArbiter: true });
    expect(plan.ok && plan.qualified.map((q) => q.entrantId)).toEqual(["a1", "a2", "b1", "b2"]);
  });
});

describe("K larger than the active entrants: the refusal names the rule edit", () => {
  test("TOP_K 4 of a group table of 3 → 409 K_EXCEEDS_ROSTER, its own wording", () => {
    const plan = planStageClose(input(topK4, oneTable(3)));
    expect(plan).toMatchObject({ ok: false, status: 409, code: "STAGE_K_EXCEEDS_ROSTER", messageKey: "kExceedsRoster" });
  });
});
