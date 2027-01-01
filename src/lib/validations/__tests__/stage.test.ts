import { describe, test, expect } from "vitest";
import {
  stageConfigSchema,
  transitionRuleSchema,
  stageCreateSchema,
  stageUpdateSchema,
  stageReorderSchema,
  fromPresetSchema,
  stageCloseSchema,
  validatePipeline,
  type PipelineStageInput,
  type TransitionRule,
} from "../stage";

// ─── stageConfigSchema ─────────────────────────────────────────────────────

describe("stageConfigSchema", () => {
  test("accepts a minimal SWISS config", () => {
    expect(stageConfigSchema.safeParse({ pairingSystem: "SWISS" }).success).toBe(true);
  });

  test("accepts a fully populated SWISS config", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "SWISS",
      pairingEngine: "JAVAFO",
      pairingAlgorithm: "BURSTEIN",
      accelerationType: "BAKU",
      initialColor: "WHITE",
    });
    expect(result.success).toBe(true);
  });

  test("rejects unknown fields on SWISS config (.strict())", () => {
    const result = stageConfigSchema.safeParse({ pairingSystem: "SWISS", bogus: true });
    expect(result.success).toBe(false);
  });

  test("rejects a bad discriminant", () => {
    const result = stageConfigSchema.safeParse({ pairingSystem: "NOT_A_SYSTEM" });
    expect(result.success).toBe(false);
  });

  test("rejects a config shape mismatched with its own discriminant", () => {
    // bracketFormat belongs to KNOCKOUT, not SWISS
    const result = stageConfigSchema.safeParse({ pairingSystem: "SWISS", bracketFormat: "SINGLE_ELIMINATION" });
    expect(result.success).toBe(false);
  });

  test("SWISS_TEAM mirrors SWISS", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "SWISS_TEAM",
      pairingEngine: "BBP_PAIRINGS",
    });
    expect(result.success).toBe(true);
  });

  test("ROUND_ROBIN accepts doubleRound", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "ROUND_ROBIN", doubleRound: true }).success,
    ).toBe(true);
  });

  test("RR_TEAM mirrors ROUND_ROBIN", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "RR_TEAM", doubleRound: false }).success,
    ).toBe(true);
  });

  test("ROUND_ROBIN accepts a groupCount (grouped round-robin stage)", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "ROUND_ROBIN", groupCount: 4 }).success,
    ).toBe(true);
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "RR_TEAM", groupCount: 2 }).success,
    ).toBe(true);
  });

  test.each([1, 0, -2, 2.5, 27])("groupCount %s is rejected", (groupCount) => {
    // 1 group is not a grouped stage (it is a plain round-robin, and the schema
    // must not let the two disagree); 26 is the last lettered label ("Gruppe Z"
    // → "Gruppe AA" exists but a 27-group event is not a real configuration).
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "ROUND_ROBIN", groupCount }).success,
    ).toBe(false);
  });

  test("team Swiss stages cannot carry groupCount; the individual Swiss can", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "SWISS_TEAM", groupCount: 2 }).success,
    ).toBe(false);
    expect(stageConfigSchema.safeParse({ pairingSystem: "SWISS", groupCount: 2, groupMode: "STRENGTH" }).success).toBe(true);
  });

  test("KNOCKOUT requires bracketFormat", () => {
    const result = stageConfigSchema.safeParse({ pairingSystem: "KNOCKOUT" });
    expect(result.success).toBe(false);
  });

  test("KNOCKOUT accepts single-elimination with thirdPlaceMatch", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "KNOCKOUT",
      bracketFormat: "SINGLE_ELIMINATION",
      thirdPlaceMatch: true,
    });
    expect(result.success).toBe(true);
  });

  test("KNOCKOUT accepts double-elimination with a grandFinalMode", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "KNOCKOUT",
      bracketFormat: "DOUBLE_ELIMINATION",
      grandFinalMode: "BRACKET_RESET",
    });
    expect(result.success).toBe(true);
  });

  test("KNOCKOUT rejects grandFinalMode on a single-elimination bracket", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "KNOCKOUT",
      bracketFormat: "SINGLE_ELIMINATION",
      grandFinalMode: "SINGLE_FINAL",
    });
    expect(result.success).toBe(false);
  });

  test("KNOCKOUT_TEAM accepts SINGLE_ELIMINATION", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "KNOCKOUT_TEAM",
      bracketFormat: "SINGLE_ELIMINATION",
    });
    expect(result.success).toBe(true);
  });

  test("KNOCKOUT_TEAM rejects DOUBLE_ELIMINATION (team double-elim ban)", () => {
    const result = stageConfigSchema.safeParse({
      pairingSystem: "KNOCKOUT_TEAM",
      bracketFormat: "DOUBLE_ELIMINATION",
    });
    expect(result.success).toBe(false);
  });

  test("PLACEMENT_BRACKET requires nonPow2", () => {
    expect(stageConfigSchema.safeParse({ pairingSystem: "PLACEMENT_BRACKET" }).success).toBe(false);
  });

  test("PLACEMENT_BRACKET accepts BYES and REJECT", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" }).success,
    ).toBe(true);
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" }).success,
    ).toBe(true);
  });

  test("WAM accepts only the bare discriminant", () => {
    expect(stageConfigSchema.safeParse({ pairingSystem: "WAM" }).success).toBe(true);
    expect(stageConfigSchema.safeParse({ pairingSystem: "WAM", anything: 1 }).success).toBe(false);
  });
});

// ─── transitionRuleSchema ──────────────────────────────────────────────────

describe("transitionRuleSchema", () => {
  const base = { seeding: "PRESERVE_RANK" as const, tieAtCut: "TIEBREAK" as const };

  test("accepts TOP_K with k", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "TOP_K", k: 8, ...base }).success,
    ).toBe(true);
  });

  test("rejects TOP_K without k", () => {
    expect(transitionRuleSchema.safeParse({ kind: "TOP_K", ...base }).success).toBe(false);
  });

  test("rejects TOP_K_PER_GROUP without k", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "TOP_K_PER_GROUP", ...base }).success,
    ).toBe(false);
  });

  test("accepts ALL without k", () => {
    expect(transitionRuleSchema.safeParse({ kind: "ALL", ...base }).success).toBe(true);
  });

  test("rejects ALL with a k set", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "ALL", k: 4, ...base }).success,
    ).toBe(false);
  });

  test("rejects non-positive k", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "TOP_K", k: 0, ...base }).success,
    ).toBe(false);
    expect(
      transitionRuleSchema.safeParse({ kind: "TOP_K", k: -3, ...base }).success,
    ).toBe(false);
  });

  test("requires seedingMap when seeding is SEEDING_MAP", () => {
    const result = transitionRuleSchema.safeParse({
      kind: "TOP_K",
      k: 8,
      seeding: "SEEDING_MAP",
      tieAtCut: "TIEBREAK",
    });
    expect(result.success).toBe(false);
  });

  test("accepts a populated seedingMap with SEEDING_MAP", () => {
    const result = transitionRuleSchema.safeParse({
      kind: "TOP_K",
      k: 8,
      seeding: "SEEDING_MAP",
      seedingMap: [
        [1, 1],
        [2, 8],
      ],
      tieAtCut: "TIEBREAK",
    });
    expect(result.success).toBe(true);
  });

  test("rejects an empty seedingMap with SEEDING_MAP", () => {
    const result = transitionRuleSchema.safeParse({
      kind: "TOP_K",
      k: 8,
      seeding: "SEEDING_MAP",
      seedingMap: [],
      tieAtCut: "TIEBREAK",
    });
    expect(result.success).toBe(false);
  });

  test("rejects seedingMap on a non-SEEDING_MAP policy", () => {
    const result = transitionRuleSchema.safeParse({
      kind: "TOP_K",
      k: 8,
      seeding: "PRESERVE_RANK",
      seedingMap: [[1, 1]],
      tieAtCut: "TIEBREAK",
    });
    expect(result.success).toBe(false);
  });

  test("rejects a malformed seedingMap pair shape", () => {
    const result = transitionRuleSchema.safeParse({
      kind: "TOP_K",
      k: 8,
      seeding: "SEEDING_MAP",
      seedingMap: [[1, 1, 1]],
      tieAtCut: "TIEBREAK",
    });
    expect(result.success).toBe(false);
  });

  test("accepts CROSS_GROUP_SNAKE and MANUAL seeding", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "ALL", seeding: "CROSS_GROUP_SNAKE", tieAtCut: "PLAYOFF" })
        .success,
    ).toBe(true);
    expect(
      transitionRuleSchema.safeParse({ kind: "ALL", seeding: "MANUAL", tieAtCut: "ALL_ADVANCE" }).success,
    ).toBe(true);
  });

  test("rejects unknown top-level fields (.strict())", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "ALL", ...base, extra: 1 }).success,
    ).toBe(false);
  });

  test("rejects an invalid tieAtCut", () => {
    expect(
      transitionRuleSchema.safeParse({ kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "COIN_FLIP" })
        .success,
    ).toBe(false);
  });
});

// ─── stageCreateSchema / stageUpdateSchema ─────────────────────────────────

describe("stageCreateSchema", () => {
  test("accepts a minimal terminal SWISS stage", () => {
    const result = stageCreateSchema.safeParse({
      name: "Hauptrunde",
      config: { pairingSystem: "SWISS" },
      transitionRule: null,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.rounds).toBe(0); // default
    }
  });

  test("rejects an empty name", () => {
    const result = stageCreateSchema.safeParse({
      name: "",
      config: { pairingSystem: "SWISS" },
      transitionRule: null,
    });
    expect(result.success).toBe(false);
  });

  test("rejects missing config", () => {
    const result = stageCreateSchema.safeParse({ name: "Vorrunde", transitionRule: null });
    expect(result.success).toBe(false);
  });

  test("rejects an unknown top-level field (.strict())", () => {
    const result = stageCreateSchema.safeParse({
      name: "Vorrunde",
      config: { pairingSystem: "SWISS" },
      transitionRule: null,
      pairingSystem: "SWISS",
    });
    expect(result.success).toBe(false);
  });

  test("accepts an explicit transitionRule", () => {
    const result = stageCreateSchema.safeParse({
      name: "Vorrunde",
      rounds: 5,
      config: { pairingSystem: "SWISS" },
      transitionRule: {
        kind: "TOP_K",
        k: 8,
        seeding: "PRESERVE_RANK",
        tieAtCut: "TIEBREAK",
      },
    });
    expect(result.success).toBe(true);
  });
});

describe("stageUpdateSchema", () => {
  test("accepts an empty patch", () => {
    expect(stageUpdateSchema.safeParse({}).success).toBe(true);
  });

  test("accepts a partial name-only patch", () => {
    expect(stageUpdateSchema.safeParse({ name: "Endrunde" }).success).toBe(true);
  });

  test("rejects an invalid config in a patch", () => {
    expect(
      stageUpdateSchema.safeParse({ config: { pairingSystem: "KNOCKOUT" } }).success,
    ).toBe(false);
  });

  test("allows explicitly nulling transitionRule", () => {
    expect(stageUpdateSchema.safeParse({ transitionRule: null }).success).toBe(true);
  });
});

describe("stageReorderSchema", () => {
  test("accepts a non-empty id list", () => {
    expect(stageReorderSchema.safeParse({ orderedStageIds: ["a", "b"] }).success).toBe(true);
  });

  test("rejects an empty id list", () => {
    expect(stageReorderSchema.safeParse({ orderedStageIds: [] }).success).toBe(false);
  });

  test("rejects a missing field", () => {
    expect(stageReorderSchema.safeParse({}).success).toBe(false);
  });
});

describe("fromPresetSchema", () => {
  test("accepts a bare preset name", () => {
    expect(fromPresetSchema.safeParse({ preset: "SWISS_TO_KO" }).success).toBe(true);
  });

  test("accepts registrationCount and totalRounds", () => {
    expect(
      fromPresetSchema.safeParse({ preset: "GROUPS_TO_KO", registrationCount: 24, totalRounds: 6 })
        .success,
    ).toBe(true);
  });

  test("rejects an unknown preset name", () => {
    expect(fromPresetSchema.safeParse({ preset: "SWISS_TO_ROUND_ROBIN" }).success).toBe(false);
  });

  test("rejects a non-positive registrationCount", () => {
    expect(
      fromPresetSchema.safeParse({ preset: "SWISS_TO_KO", registrationCount: 0 }).success,
    ).toBe(false);
  });
});

// ─── validatePipeline ──────────────────────────────────────────────────────

function topK(k: number, tieAtCut: TransitionRule["tieAtCut"] = "TIEBREAK"): TransitionRule {
  return { kind: "TOP_K", k, seeding: "PRESERVE_RANK", tieAtCut };
}

function topKPerGroup(k: number, tieAtCut: TransitionRule["tieAtCut"] = "TIEBREAK"): TransitionRule {
  return { kind: "TOP_K_PER_GROUP", k, seeding: "CROSS_GROUP_SNAKE", tieAtCut };
}

describe("validatePipeline", () => {
  test("flags an empty pipeline", () => {
    const issues = validatePipeline([]);
    expect(issues).toEqual([{ path: [], messageKey: "pipelineEmpty" }]);
  });

  test("accepts a single terminal SWISS stage (classic single-stage tournament)", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("accepts a valid Swiss -> KO pipeline", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("allows a terminal stage to carry an inert transitionRule (authoring draft state)", () => {
    // Authoring "Swiss -> KO -> Placement" via CRUD necessarily passes through
    // "Swiss -> KO(with rule)" before the placement stage is appended: PATCH
    // sets the rule on what is momentarily still the last stage. Rejecting that
    // made multi-stage pipelines unauthorable. The rule is inert at runtime —
    // close() 409s with STAGE_NO_NEXT_STAGE if it is ever reached.
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: topK(4) },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("a single stage carrying a transitionRule is valid too (rule set before the next stage exists)", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("flags a non-terminal stage missing a transitionRule", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: null },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [0, "transitionRule"],
      messageKey: "nonTerminalMissingTransitionRule",
    });
  });

  test("sorts stages by index before evaluating (input order doesn't matter)", () => {
    const stages: PipelineStageInput[] = [
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("flags TOP_K_PER_GROUP without a grouped predecessor", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(2) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [0, "transitionRule", "kind"],
      messageKey: "topKPerGroupRequiresGroups",
    });
  });

  test("flags TOP_K_PER_GROUP with only a single group (groupCount 1)", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(2), groupCount: 1 },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [0, "transitionRule", "kind"],
      messageKey: "topKPerGroupRequiresGroups",
    });
  });

  test("accepts TOP_K_PER_GROUP with groupCount > 1 and a power-of-two total", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(2), groupCount: 4 },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("flags a whole-stage TOP_K on a grouped stage", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topK(4), groupCount: 2 },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toContainEqual({
      path: [0, "transitionRule", "kind"],
      messageKey: "groupedStageNeedsPerGroupCut",
    });
  });

  test("flags CROSS_GROUP_SNAKE seeding without a grouped predecessor", () => {
    const stages: PipelineStageInput[] = [
      {
        index: 0,
        pairingSystem: "SWISS",
        transitionRule: {
          kind: "TOP_K",
          k: 4,
          seeding: "CROSS_GROUP_SNAKE",
          tieAtCut: "TIEBREAK",
        },
      },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toContainEqual({
      path: [0, "transitionRule", "seeding"],
      messageKey: "groupsRequired",
    });
  });

  test("accepts CROSS_GROUP_SNAKE when the stage is grouped", () => {
    const stages: PipelineStageInput[] = [
      {
        index: 0,
        pairingSystem: "ROUND_ROBIN",
        transitionRule: {
          kind: "TOP_K_PER_GROUP",
          k: 2,
          seeding: "CROSS_GROUP_SNAKE",
          tieAtCut: "TIEBREAK",
        },
        groupCount: 2,
      },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("flags k below 2", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(1) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [0, "transitionRule", "k"],
      messageKey: "kTooSmall",
    });
  });

  test("flags a team stage feeding an individual stage", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS_TEAM", transitionRule: topK(8) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [1, "pairingSystem"],
      messageKey: "teamIndividualMixForbidden",
    });
  });

  test("flags an individual stage feeding a team stage", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
      { index: 1, pairingSystem: "KNOCKOUT_TEAM", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({
      path: [1, "pairingSystem"],
      messageKey: "teamIndividualMixForbidden",
    });
  });

  test("accepts SWISS_TEAM -> KNOCKOUT_TEAM", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS_TEAM", transitionRule: topK(8) },
      { index: 1, pairingSystem: "KNOCKOUT_TEAM", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  // Review finding 7 (WAM knockout on stages): the knockout generators pair
  // byes (standardBracketSeeding pads to the next power of two, individual and
  // team, single and double elimination), so a non-power-of-two cut feeding a
  // knockout stage is valid; only a placement bracket set to REJECT refuses it.
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)("allows a non-power-of-two cut feeding a %s stage (byes)", (next) => {
    const from = next === "KNOCKOUT_TEAM" ? "SWISS_TEAM" : "SWISS";
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: from, transitionRule: topK(6) },
      { index: 1, pairingSystem: next, transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("allows a non-power-of-two cut feeding KO when tieAtCut is ALL_ADVANCE", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(6, "ALL_ADVANCE") },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("flags a non-power-of-two cut feeding a REJECT placement stage", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(6) },
      {
        index: 1,
        pairingSystem: "PLACEMENT_BRACKET",
        transitionRule: null,
        nonPow2: "REJECT",
      },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({ path: [1, "index"], messageKey: "entryNotPowerOfTwo" });
  });

  test("allows a non-power-of-two cut feeding a BYES placement stage", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(6) },
      {
        index: 1,
        pairingSystem: "PLACEMENT_BRACKET",
        transitionRule: null,
        nonPow2: "BYES",
      },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("computes entry size for TOP_K_PER_GROUP as k * groupCount (a REJECT placement stage refuses 6)", () => {
    // 3 groups advancing 2 each = 6 qualifiers -> not a power of two.
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(2), groupCount: 3 },
      { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "REJECT" },
    ];
    const issues = validatePipeline(stages);
    expect(issues).toContainEqual({ path: [1, "index"], messageKey: "entryNotPowerOfTwo" });
  });

  test("3 groups advancing 2 each into a knockout: valid (the bracket pairs byes)", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(2), groupCount: 3 },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  // Review finding 7: one qualifier per group is a real cut (the group
  // winners); a single qualifier of the whole field is not.
  test("allows k = 1 for a per-group cut over several groups", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: topKPerGroup(1), groupCount: 4 },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("allows k = 1 per group for a WAM whose groups are not drawn yet, and for drawn groups", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topKPerGroup(1) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
    expect(validatePipeline(stages, { wamCutGroups: [4, 4, 3] })).toEqual([]);
  });

  test("a WAM of ONE drawn group with k = 1 per group is one qualifier: kTooSmall", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topKPerGroup(1) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages, { wamCutGroups: [6] })).toContainEqual({
      path: [0, "transitionRule", "k"],
      messageKey: "kTooSmall",
    });
  });

  // Review finding 7: a WAM pipeline is the WAM groups and ONE bracket stage —
  // the runtime that seeds a bracket from the WAM groups and ranks the
  // non-qualifiers by group place is proven for that shape only.
  test.each(["PLACEMENT_BRACKET", "KNOCKOUT", "ROUND_ROBIN"] as const)("WAM → KNOCKOUT → %s: a third stage after a WAM's bracket is refused", (third) => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topKPerGroup(2) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: topK(2) },
      { index: 2, pairingSystem: third, transitionRule: null },
    ];
    expect(validatePipeline(stages)).toContainEqual({ path: [2, "pairingSystem"], messageKey: "wamNotAllowed" });
  });

  test("does not check entry size for kind ALL (unknowable without live roster)", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  // A9 (WAM knockout on stages): WAM is stage 0 only, alone (a WAM
  // tournament's implicit stage) or followed by a knockout / placement stage.
  // Its groups are drawn later (`Player.group`), so the grouped-cut checks,
  // which read authored StageGroup rows, do not apply to it.
  test("a single WAM stage (a WAM tournament's own stage) is valid", () => {
    expect(validatePipeline([{ index: 0, pairingSystem: "WAM", transitionRule: null }])).toEqual([]);
  });

  test.each(["KNOCKOUT", "PLACEMENT_BRACKET"] as const)("WAM groups → %s, cut per group, crossed: valid", (next) => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topKPerGroup(2) },
      { index: 1, pairingSystem: next, transitionRule: null, ...(next === "PLACEMENT_BRACKET" ? { nonPow2: "REJECT" as const } : {}) },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  test("WAM of one group → KNOCKOUT, a whole-field cut: valid", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topK(4) },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });

  // Review finding 2(a): once the WAM's groups are drawn (`wamCutGroups`, the
  // active players of each cut group), the rule is checked against them at
  // authoring, like the close will cut.
  describe("WAM with its groups drawn (wamCutGroups)", () => {
    const wamKo = (rule: ReturnType<typeof topK>): PipelineStageInput[] => [
      { index: 0, pairingSystem: "WAM", transitionRule: rule },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];

    test("a whole-field TOP_K over two groups: groupedStageNeedsPerGroupCut", () => {
      expect(validatePipeline(wamKo(topK(4)), { wamCutGroups: [4, 4] })).toContainEqual({
        path: [0, "transitionRule", "kind"],
        messageKey: "groupedStageNeedsPerGroupCut",
      });
    });

    test("K per group larger than the smallest group: kExceedsGroup", () => {
      expect(validatePipeline(wamKo(topKPerGroup(4)), { wamCutGroups: [4, 3] })).toContainEqual({
        path: [0, "transitionRule", "k"],
        messageKey: "kExceedsGroup",
      });
      expect(validatePipeline(wamKo(topKPerGroup(2)), { wamCutGroups: [4, 3] })).toEqual([]);
    });

    test("one group: a per-group rule is its plain top K, bounded by the group", () => {
      expect(validatePipeline(wamKo(topKPerGroup(4)), { wamCutGroups: [6] })).toEqual([]);
      expect(validatePipeline(wamKo(topK(8)), { wamCutGroups: [6] })).toContainEqual({
        path: [0, "transitionRule", "k"],
        messageKey: "kExceedsGroup",
      });
    });

    test("groups not drawn yet: nothing to check", () => {
      expect(validatePipeline(wamKo(topK(4)), { wamCutGroups: [] })).toEqual([]);
    });
  });

  test("WAM followed by a score stage: wamNotAllowed", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topKPerGroup(2) },
      { index: 1, pairingSystem: "SWISS", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toContainEqual({ path: [0, "pairingSystem"], messageKey: "wamNotAllowed" });
  });

  test("WAM after stage 0: wamNotAllowed", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(4) },
      { index: 1, pairingSystem: "WAM", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toContainEqual({ path: [1, "pairingSystem"], messageKey: "wamNotAllowed" });
  });

  test("collects multiple independent issues in one pass", () => {
    const stages: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: topK(1) },
      { index: 1, pairingSystem: "KNOCKOUT_TEAM", transitionRule: null },
    ];
    const issues = validatePipeline(stages);
    const keys = issues.map((i) => i.messageKey).sort();
    expect(keys).toEqual(
      ["kTooSmall", "teamIndividualMixForbidden", "wamNotAllowed"].sort(),
    );
  });

  test("a 3-stage Groups-RR -> KO pipeline validates cleanly", () => {
    const stages: PipelineStageInput[] = [
      {
        index: 0,
        pairingSystem: "ROUND_ROBIN",
        transitionRule: topKPerGroup(2, "TIEBREAK"),
        groupCount: 4,
      },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });
});

// ─── stageCloseSchema ──────────────────────────────────────────────────────

describe("stageCloseSchema", () => {
  test("accepts a bare previewHash (the normal, override-free close)", () => {
    expect(stageCloseSchema.safeParse({ previewHash: "abc123" }).success).toBe(true);
  });

  test("requires previewHash — a close without a confirmed preview is meaningless", () => {
    expect(stageCloseSchema.safeParse({}).success).toBe(false);
    expect(stageCloseSchema.safeParse({ previewHash: "" }).success).toBe(false);
    expect(stageCloseSchema.safeParse({ previewHash: "   " }).success).toBe(false);
  });

  test("accepts confirmedQualifierIds and manualSeedOverrides together", () => {
    const parsed = stageCloseSchema.safeParse({
      previewHash: "h",
      confirmedQualifierIds: ["p1", "p2"],
      manualSeedOverrides: [
        { entrantId: "p1", seed: 2 },
        { entrantId: "p2", seed: 1 },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  test("rejects an empty override array (send none instead of an empty one)", () => {
    expect(
      stageCloseSchema.safeParse({ previewHash: "h", confirmedQualifierIds: [] }).success,
    ).toBe(false);
    expect(
      stageCloseSchema.safeParse({ previewHash: "h", manualSeedOverrides: [] }).success,
    ).toBe(false);
  });

  test("rejects a non-positive or non-integer seed", () => {
    for (const seed of [0, -1, 1.5]) {
      expect(
        stageCloseSchema.safeParse({
          previewHash: "h",
          manualSeedOverrides: [{ entrantId: "p1", seed }],
        }).success,
      ).toBe(false);
    }
  });

  test("is strict — unknown fields are rejected, never silently ignored", () => {
    expect(
      stageCloseSchema.safeParse({ previewHash: "h", force: true }).success,
    ).toBe(false);
  });
});

/**
 * Phase 6: placement brackets are individual-only in v1 (plan §Architecture
 * decisions 7 — team match scoring defers the team variant). The generic
 * team↔individual mix rule already forbids SWISS_TEAM → PLACEMENT_BRACKET, but
 * that is a coincidence of PLACEMENT_BRACKET not being a team system: an
 * explicit rule says WHY, so the builder can show the right message and a future
 * team placement mode has one place to flip.
 */
describe("validatePipeline — team placement brackets", () => {
  test("flags a team stage feeding a placement bracket explicitly", () => {
    const stages: PipelineStageInput[] = [
      {
        index: 0,
        pairingSystem: "SWISS_TEAM",
        transitionRule: {
          kind: "TOP_K",
          k: 8,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
      { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "BYES" },
    ];
    const keys = validatePipeline(stages).map((i) => i.messageKey);
    expect(keys).toContain("teamPlacementNotSupported");
    // The generic mix rule still fires — both facts are true.
    expect(keys).toContain("teamIndividualMixForbidden");
  });

  test("an individual stage feeding a placement bracket is fine", () => {
    const stages: PipelineStageInput[] = [
      {
        index: 0,
        pairingSystem: "SWISS",
        transitionRule: {
          kind: "TOP_K",
          k: 8,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
      { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "BYES" },
    ];
    expect(validatePipeline(stages)).toEqual([]);
  });
});
