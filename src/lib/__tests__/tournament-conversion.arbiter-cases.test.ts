/**
 * Arbiter cases of the type conversion planner (`planTypeConversion`):
 * full 7 x 7 matrices before round 1 and after rounds were played, the
 * knockout cut, the planned total, the WAM rules, FIDE mode, the adopt of a
 * mismatched stage, and the helpers the dialog shares. Expected values come
 * from the rule table in the planner's doc comment and from
 * docs/plans/arbiter-flexibility.md (Phase 3), worked out by hand.
 */
import { describe, expect, it } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  allowedConversionTargets,
  classifyConversionRounds,
  conversionTargets,
  defaultConversionTarget,
  formatRoundList,
  planTypeConversion,
  repairTarget,
  type ConversionContext,
  type ConversionPlan,
  type ConversionRound,
} from "@/lib/tournament-conversion";

const INDIVIDUAL: TournamentType[] = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"];
const TEAM: TournamentType[] = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];
const ALL: TournamentType[] = [...INDIVIDUAL, ...TEAM];
const PAIRS = ALL.flatMap((from) => ALL.map((to) => [from, to] as const));

const familyOf = (t: TournamentType) => (TEAM.includes(t) ? "team" : "individual");
const isSwissFamily = (t: TournamentType) => t === "SWISS" || t === "SWISS_TEAM";
const isRrFamily = (t: TournamentType) => t === "ROUND_ROBIN" || t === "RR_TEAM";
const isKoFamily = (t: TournamentType) => t === "KNOCKOUT" || t === "KNOCKOUT_TEAM";

function ok(plan: ConversionPlan) {
  if (!plan.ok) throw new Error(`expected an accepted plan, got ${JSON.stringify(plan)}`);
  return plan;
}

function refused(plan: ConversionPlan) {
  if (plan.ok) throw new Error(`expected a refusal, got ${JSON.stringify(plan)}`);
  return plan;
}

const completed = (...nums: number[]): ConversionRound[] => nums.map((n) => ({ roundNumber: n, status: "COMPLETED" }));
const paired = (...nums: number[]): ConversionRound[] => nums.map((n) => ({ roundNumber: n, status: "PAIRED" }));

function ctx(over: Partial<ConversionContext> = {}): ConversionContext {
  return { activePlayerCount: 10, fideMode: "NONE", stageCount: 1, currentRounds: 7, ...over };
}

// ─────────────────────────────────────────────────────────────────────────
describe("before round 1: the full 7 x 7 matrix", () => {
  it.each(PAIRS)("%s -> %s", (from, to) => {
    const plan = planTypeConversion(from, to, ctx({ rounds: [] }));
    if (from === to) {
      expect(refused(plan).reason).toBe("SAME_TYPE");
      return;
    }
    if (familyOf(from) !== familyOf(to)) {
      expect(refused(plan).reason).toBe("CROSS_FAMILY");
      return;
    }
    const p = ok(plan);
    expect(p.mode).toBe("in-place");
    expect(p.data.type).toBe(to);
    // Only the Swiss generators reuse PENDING placeholders.
    expect(p.discardPendingRounds).toBe(!isSwissFamily(to));
    expect(p.keptRounds).toEqual([]);
    expect(p.deletedRounds).toEqual([]);
    expect(p.handMadeKept).toEqual([]);
    expect(p.totalRounds).toBeNull();
    expect(p.stage).toBeNull();
    expect(p.blocks).toEqual([]);

    // Leaving a system resets its own options.
    if (isSwissFamily(from)) {
      expect(p.data).toMatchObject({
        accelerationType: "NONE",
        initialColor: "AUTO",
        clubProtection: false,
        clubProtectionUntilRound: null,
        clubProtectionMinScore: null,
      });
    } else {
      expect(p.data).not.toHaveProperty("accelerationType");
    }
    if (isRrFamily(from)) {
      expect(p.data).toMatchObject({ rrSortOrder: "rank", rrHostPlayerId: null, rrMode: "standard" });
    }
    if (isKoFamily(from)) expect(p.data.koTotalRounds).toBeNull();
    if (from === "WAM") {
      expect(p.data).toMatchObject({ boardCount: 1, wamKoEnabled: false, wamKoQualifyCount: null });
    }

    // Entering a system seeds what creation would store.
    if (to === "ROUND_ROBIN") expect(p.data.rounds).toBe(9);
    else expect(p.data).not.toHaveProperty("rounds");
    if (isKoFamily(to)) {
      expect(p.data).toMatchObject({
        koBracketFormat: "SINGLE_ELIMINATION",
        koGamesPerMatch: 1,
        koSeedingMethod: "BY_RATING",
        koTotalRounds: null,
      });
    } else if (!isKoFamily(from)) {
      expect(p.data).not.toHaveProperty("koBracketFormat");
    }
    if (to === "WAM") expect(p.data.boardCount).toBe(1);
    // A team type never loses its board count (only WAM uses boardCount as group size).
    if (familyOf(to) === "team") expect(p.data).not.toHaveProperty("boardCount");
    if (to === "RR_TEAM") expect(p.data.rrMode).toBe("standard");
  });
});

describe("before round 1: round-robin length seeded from the active field", () => {
  it.each([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 2],
    [5, 4],
    [10, 9],
    [500, 499],
  ])("%i active players -> %i planned rounds", (active, rounds) => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ activePlayerCount: active, rounds: [] })));
    expect(p.data.rounds).toBe(rounds);
  });

  it("a team round robin keeps the arbiter's rounds (derived at round 1)", () => {
    const p = ok(planTypeConversion("SWISS_TEAM", "RR_TEAM", ctx({ activePlayerCount: 6, rounds: [] })));
    expect(p.data).not.toHaveProperty("rounds");
  });

  it("KNOCKOUT_TEAM is single elimination even when the source was a double-elimination KNOCKOUT setting", () => {
    const p = ok(planTypeConversion("RR_TEAM", "KNOCKOUT_TEAM", ctx({ rounds: [] })));
    expect(p.data.koBracketFormat).toBe("SINGLE_ELIMINATION");
    expect(p.data.koGrandFinalMode).toBe("SINGLE_FINAL");
  });
});

describe("before round 1: PENDING placeholders do not count as started", () => {
  it.each(ALL.filter((t) => t !== "SWISS" && familyOf(t) === "individual"))(
    "SWISS with a PENDING bye-request round -> %s is a before-start plan",
    (to) => {
      const p = ok(
        planTypeConversion("SWISS", to, ctx({ rounds: [{ roundNumber: 3, status: "PENDING" }] })),
      );
      expect(p.blocks).toEqual([]);
      expect(p.deletedRounds).toEqual([]);
      expect(p.discardPendingRounds).toBe(true);
    },
  );

  it("into Swiss team the placeholders survive", () => {
    const p = ok(planTypeConversion("RR_TEAM", "SWISS_TEAM", ctx({ rounds: [{ roundNumber: 1, status: "PENDING" }] })));
    expect(p.discardPendingRounds).toBe(false);
  });
});

describe("before round 1: blocks the arbiter accepts", () => {
  it.each([2, 3, 10])("a pipeline of %i stages asks CONVERT_REPLACES_STAGE_PLAN with the count", (stageCount) => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: [], stageCount })));
    expect(p.blocks).toEqual([
      {
        code: "CONVERT_REPLACES_STAGE_PLAN",
        error: { ns: "tournamentApi", key: "cannotConvertMultiStage" },
        params: { count: stageCount },
      },
    ]);
  });

  it("stageCount 0 (no stage row yet) or absent is no pipeline", () => {
    expect(ok(planTypeConversion("SWISS", "WAM", ctx({ rounds: [], stageCount: 0 }))).blocks).toEqual([]);
    expect(
      ok(planTypeConversion("SWISS", "WAM", { activePlayerCount: 4, fideMode: null })).blocks,
    ).toEqual([]);
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT"] as const)("FIDE ACTIVE SWISS -> %s is the FIDE break-glass", (to) => {
    const p = ok(planTypeConversion("SWISS", to, ctx({ rounds: [], fideMode: "ACTIVE" })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_FIDE_MODE"]);
  });

  it("FIDE break-glass comes after the stage-plan block", () => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds: [], fideMode: "ACTIVE", stageCount: 2 })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_REPLACES_STAGE_PLAN", "CONVERT_FIDE_MODE"]);
  });

  it.each(["REVOKED", "NONE", null, undefined] as const)("FIDE mode %s never asks the break-glass", (fideMode) => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: [], fideMode })));
    expect(p.blocks).toEqual([]);
  });

  it("FIDE ACTIVE with a Swiss target (a repair back to Swiss) keeps it without a block", () => {
    const p = ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds: [], fideMode: "ACTIVE" })));
    expect(p.blocks).toEqual([]);
  });
});

describe("refusals for unknown types", () => {
  it.each([
    ["SWISS", "PLACEMENT_BRACKET"],
    ["PLACEMENT_BRACKET", "KNOCKOUT"],
    ["SWISS", "swiss"],
    ["SWISS", ""],
    ["", "SWISS"],
    ["BLITZ", "SWISS"],
  ])("%s -> %s is CROSS_FAMILY", (from, to) => {
    expect(refused(planTypeConversion(from, to, ctx({ rounds: [] }))).reason).toBe("CROSS_FAMILY");
  });
});

// ─────────────────────────────────────────────────────────────────────────
/**
 * After rounds: rounds 1-2 COMPLETED, round 3 PAIRED without results.
 * 10 active entrants, 7 planned rounds, knockout cut 8.
 *  - Swiss target: total max(7, 3) = 7
 *  - round-robin target: max(9 (10 entrants -> 9 rounds), 3) = 9, by hand
 *  - knockout target: appended stage, 2 + log2(8) = 5 rounds in all
 *  - from a knockout: blocked; into WAM: blocked
 */
type AfterExpectation =
  | { refusal: "SAME_TYPE" | "CROSS_FAMILY" }
  | { blocked: string }
  | { mode: "in-place"; total: number; rrMode?: "manual" }
  | { mode: "append-stage"; total: number; system: "KNOCKOUT" | "KNOCKOUT_TEAM" };

function expectedAfterRounds(from: TournamentType, to: TournamentType): AfterExpectation {
  if (from === to) return { refusal: "SAME_TYPE" };
  if (familyOf(from) !== familyOf(to)) return { refusal: "CROSS_FAMILY" };
  if (isKoFamily(from)) return { blocked: "CONVERT_FROM_KNOCKOUT" };
  if (to === "WAM") return { blocked: "CONVERT_TO_WAM" };
  if (isKoFamily(to)) return { mode: "append-stage", total: 5, system: to as "KNOCKOUT" | "KNOCKOUT_TEAM" };
  if (isRrFamily(to)) return { mode: "in-place", total: 9, rrMode: "manual" };
  return { mode: "in-place", total: 7 };
}

describe("after rounds were played: the full 7 x 7 matrix", () => {
  const rounds = [...completed(1, 2), ...paired(3)];
  it.each(PAIRS)("%s -> %s", (from, to) => {
    const plan = planTypeConversion(from, to, ctx({ rounds, cutSize: 8 }));
    const exp = expectedAfterRounds(from, to);
    if ("refusal" in exp) {
      expect(refused(plan).reason).toBe(exp.refusal);
      return;
    }
    if ("blocked" in exp) {
      const r = refused(plan);
      expect(r.reason).toBe("BLOCKED");
      if (r.reason === "BLOCKED") expect(r.blocks.map((b) => b.code)).toEqual([exp.blocked]);
      return;
    }
    const p = ok(plan);
    expect(p.mode).toBe(exp.mode);
    expect(p.keptRounds).toEqual([1, 2]);
    expect(p.deletedRounds).toEqual([3]);
    expect(p.totalRounds).toBe(exp.total);
    expect(p.data.rounds).toBe(exp.total);
    expect(p.blocks[0].code).toBe("CONVERT_AFTER_ROUNDS");
    expect(p.blocks[0].params).toMatchObject({ keptList: "1–2", keptCount: 2, deletedList: "3", deletedCount: 1 });
    if (exp.mode === "append-stage") {
      // The type stays: it is stage 0's system.
      expect(p.data.type).toBe(from);
      expect(p.stage).toEqual({ pairingSystem: exp.system, cutSize: 8, perGroup: null, rounds: 3 });
      expect(p.discardPendingRounds).toBe(true);
      expect(p.blocks[0].params).toMatchObject({ mode: "knockout", total: 5, cut: 8 });
    } else {
      expect(p.data.type).toBe(to);
      expect(p.stage).toBeNull();
      expect(p.discardPendingRounds).toBe(!isSwissFamily(to));
      if (exp.rrMode) expect(p.data.rrMode).toBe("manual");
      expect(p.blocks[0].params).toMatchObject({ mode: exp.rrMode ? "roundRobin" : "swiss", total: exp.total, cut: 0 });
    }
  });
});

describe("after rounds: nothing played yet (only paired rounds) restarts like before round 1", () => {
  it.each(PAIRS.filter(([f, t]) => f !== t && familyOf(f) === familyOf(t)))("%s -> %s", (from, to) => {
    const p = ok(planTypeConversion(from, to, ctx({ rounds: paired(1) })));
    // Even out of a knockout and into a WAM: nothing was played.
    expect(p.mode).toBe("in-place");
    expect(p.data.type).toBe(to);
    expect(p.keptRounds).toEqual([]);
    expect(p.deletedRounds).toEqual([1]);
    expect(p.totalRounds).toBeNull();
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
    expect(p.blocks[0].params).toMatchObject({ mode: "restart", total: 0, cut: 0, keptCount: 0, deletedCount: 1 });
  });

  it("restart with FIDE ACTIVE leaving Swiss also asks the break-glass", () => {
    const p = ok(planTypeConversion("SWISS", "WAM", ctx({ rounds: paired(1), fideMode: "ACTIVE" })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_FIDE_MODE"]);
  });

  it("restart does not need a knockout cut", () => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds: paired(1, 2) })));
    expect(p.stage).toBeNull();
    expect(p.data.type).toBe("KNOCKOUT");
  });
});

describe("after rounds: rounds that stop the conversion", () => {
  it("a round with some results (IN_PROGRESS) is CONVERT_ROUND_IN_PROGRESS with the ways out", () => {
    const r = refused(
      planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: [...completed(1, 2), { roundNumber: 3, status: "IN_PROGRESS" }] })),
    );
    expect(r).toEqual({
      ok: false,
      reason: "BLOCKED",
      blocks: [
        {
          code: "CONVERT_ROUND_IN_PROGRESS",
          error: { ns: "tournamentApi", key: "convertRoundInProgress", params: { roundNumber: 3 } },
          params: { roundNumber: 3 },
          workaroundParams: {
            enterResults: { roundNumber: 3 },
            forceCompleteRound: { roundNumber: 3 },
            deleteRound: { roundNumber: 3 },
          },
        },
      ],
    });
  });

  it("an IN_PROGRESS round 1 with nothing completed still blocks (results are in)", () => {
    const r = refused(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds: [{ roundNumber: 1, status: "IN_PROGRESS" }] })));
    expect(r.reason).toBe("BLOCKED");
  });

  it("a paired round below a completed one is unfinished (the gap is named)", () => {
    const r = refused(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: [...completed(1), ...paired(2), ...completed(3)] })));
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks[0].params).toEqual({ roundNumber: 2 });
  });

  it("the first unfinished round in round order is named, even with unsorted input", () => {
    const rounds = [
      { roundNumber: 5, status: "IN_PROGRESS" },
      ...completed(4),
      { roundNumber: 2, status: "PAIRED" },
      ...completed(1, 3),
    ];
    const r = refused(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds })));
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks[0].params).toEqual({ roundNumber: 2 });
  });

  it("a pipeline after rounds is CONVERT_MULTI_STAGE (class ii, not the before-start block)", () => {
    const r = refused(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: completed(1), stageCount: 2 })));
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks.map((b) => b.code)).toEqual(["CONVERT_MULTI_STAGE"]);
  });

  it("several reasons are listed together, in order", () => {
    const r = refused(
      planTypeConversion(
        "KNOCKOUT",
        "SWISS",
        ctx({ rounds: [...completed(1), { roundNumber: 2, status: "IN_PROGRESS" }], stageCount: 3 }),
      ),
    );
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks.map((b) => b.code)).toEqual(["CONVERT_ROUND_IN_PROGRESS", "CONVERT_MULTI_STAGE", "CONVERT_FROM_KNOCKOUT"]);
  });

  it("from a knockout into WAM names the knockout, not the WAM", () => {
    const r = refused(planTypeConversion("KNOCKOUT", "WAM", ctx({ rounds: completed(1) })));
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks.map((b) => b.code)).toEqual(["CONVERT_FROM_KNOCKOUT"]);
  });
});

describe("after rounds: the knockout cut", () => {
  const rounds = completed(1, 2, 3);
  it.each([
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 3],
    [7, 3],
    [8, 3],
    [9, 4],
    [10, 4],
  ])("cut %i of 10 -> %i bracket rounds", (cutSize, koRounds) => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds, cutSize })));
    expect(p.stage?.rounds).toBe(koRounds);
    expect(p.totalRounds).toBe(3 + koRounds);
    expect(p.data.rounds).toBe(3 + koRounds);
  });

  it.each([
    [1, "below 2"],
    [0, "zero"],
    [-4, "negative"],
    [11, "above the active field"],
    [2.5, "fractional"],
    [Number.NaN, "NaN"],
  ])("cut %s (%s) is CUT_SIZE_INVALID with the max", (cutSize) => {
    const r = refused(planTypeConversion("ROUND_ROBIN", "KNOCKOUT", ctx({ rounds, cutSize })));
    expect(r).toEqual({ ok: false, reason: "CUT_SIZE_INVALID", params: { max: 10 } });
  });

  it("no cut at all is CUT_SIZE_REQUIRED", () => {
    expect(refused(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds }))).reason).toBe("CUT_SIZE_REQUIRED");
    expect(
      refused(planTypeConversion("SWISS_TEAM", "KNOCKOUT_TEAM", ctx({ rounds, cutSize: null as unknown as number }))).reason,
    ).toBe("CUT_SIZE_REQUIRED");
  });

  it("the whole active field may enter the bracket", () => {
    const p = ok(planTypeConversion("SWISS_TEAM", "KNOCKOUT_TEAM", ctx({ rounds, activePlayerCount: 6, cutSize: 6 })));
    expect(p.stage).toEqual({ pairingSystem: "KNOCKOUT_TEAM", cutSize: 6, perGroup: null, rounds: 3 });
    expect(p.data.koBracketFormat).toBe("SINGLE_ELIMINATION");
  });

  it("a field of one active player cannot be cut at all", () => {
    expect(refused(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds, activePlayerCount: 1, cutSize: 2 })))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 1 },
    });
  });

  it("the appended stage seeds the knockout settings with the creation defaults and keeps Swiss options", () => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds, cutSize: 4 })));
    expect(p.data).toMatchObject({ type: "SWISS", koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" });
    // Stage 0 keeps pairing Swiss: its options are not reset.
    expect(p.data).not.toHaveProperty("accelerationType");
  });

  it("FIDE ACTIVE Swiss -> knockout stage asks the break-glass after the main block", () => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds, cutSize: 4, fideMode: "ACTIVE" })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_FIDE_MODE"]);
  });
});

describe("after rounds: WAM -> knockout cut per group", () => {
  const rounds = completed(1, 2, 3);
  it.each([
    [[4, 4, 4], 3, 1],
    [[4, 4, 4], 6, 2],
    [[4, 4, 4], 12, 4],
    [[5, 3], 6, 3],
    [[5, 3], 2, 1],
    [[2, 2, 2, 2], 8, 2],
  ])("groups %j, cut %i -> %i per group", (groups, cutSize, perGroup) => {
    const p = ok(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize, wamCutGroups: groups })));
    expect(p.stage).toMatchObject({ cutSize, perGroup });
  });

  it.each([
    [[4, 4, 4], 4, "not a multiple of 3 groups"],
    [[4, 4, 4], 15, "above 3 x 4"],
    [[5, 3], 8, "above 2 x smallest group 3"],
    [[5, 3], 0, "zero"],
  ])("groups %j, cut %i is invalid (%s)", (groups, cutSize) => {
    const r = refused(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize, wamCutGroups: groups })));
    expect(r).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: groups.length * Math.min(...groups), groups: groups.length },
    });
  });

  it("a single group is one table: 2 to its active players, no per-group cut", () => {
    expect(ok(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize: 5, wamCutGroups: [6] }))).stage?.perGroup).toBeNull();
    expect(refused(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize: 7, wamCutGroups: [6] })))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 6 },
    });
  });

  it("no group with an active player: nothing can be cut", () => {
    expect(refused(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize: 2, wamCutGroups: [] })))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 0 },
    });
  });

  it("without the groups the cut is taken over the active field", () => {
    const p = ok(planTypeConversion("WAM", "KNOCKOUT", ctx({ rounds, cutSize: 5 })));
    expect(p.stage).toMatchObject({ cutSize: 5, perGroup: null, rounds: 3 });
  });

  it("wamCutGroups of a non-WAM source are ignored", () => {
    const p = ok(planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds, cutSize: 5, wamCutGroups: [2, 2] })));
    expect(p.stage?.perGroup).toBeNull();
  });
});

describe("after rounds: WAM rules", () => {
  const rounds = completed(1, 2, 3);
  it("groups of different sizes ask CONVERT_WAM_GROUPS_UNEVEN with smallest and largest", () => {
    const p = ok(planTypeConversion("WAM", "SWISS", ctx({ rounds, wamGroupSizes: [4, 3, 4, 5] })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"]);
    expect(p.blocks[1].params).toEqual({ smallest: 3, largest: 5 });
  });

  it.each([[[4, 4, 4]], [[6]], [[]]])("groups %j are even: no extra block", (sizes) => {
    const p = ok(planTypeConversion("WAM", "ROUND_ROBIN", ctx({ rounds, wamGroupSizes: sizes })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
  });

  it("uneven group sizes of a non-WAM source are ignored", () => {
    const p = ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, wamGroupSizes: [3, 5] })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
  });

  it("a round of the legacy WAM knockout phase blocks the conversion", () => {
    const r = refused(
      planTypeConversion("WAM", "SWISS", ctx({ rounds: [...completed(1, 2), { roundNumber: 3, status: "COMPLETED", wamPhase: "KO" }] })),
    );
    if (r.reason !== "BLOCKED") throw new Error("expected BLOCKED");
    expect(r.blocks.map((b) => b.code)).toEqual(["CONVERT_WAM_KNOCKOUT_STARTED"]);
  });

  it.each([null, "GROUP", undefined])("wamPhase %s is the group phase", (wamPhase) => {
    const p = planTypeConversion("WAM", "SWISS", ctx({ rounds: [{ roundNumber: 1, status: "COMPLETED", wamPhase }] }));
    expect(p.ok).toBe(true);
  });

  it("WAM -> Swiss resets the WAM settings including the group size", () => {
    const p = ok(planTypeConversion("WAM", "SWISS", ctx({ rounds })));
    expect(p.data).toMatchObject({ boardCount: 1, wamKoEnabled: false, wamKoGamesPerMatch: 1, wamKoSeedingMethod: "BY_GROUP_RANK" });
  });
});

describe("after rounds: the planned total", () => {
  const rounds = completed(1, 2, 3);
  it.each([
    [4, true],
    [3, false],
    [1, false],
    [0, false],
    [99, true],
    [100, false],
    [4.5, false],
    [Number.NaN, false],
  ])("Swiss target, requested total %s -> accepted %s", (totalRounds, accepted) => {
    const plan = planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, totalRounds }));
    if (accepted) expect(ok(plan).totalRounds).toBe(totalRounds);
    else expect(refused(plan)).toEqual({ ok: false, reason: "TOTAL_ROUNDS_TOO_SMALL", params: { min: 4 } });
  });

  it("Swiss target without a request: the planned rounds, at least played + 1", () => {
    expect(ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, currentRounds: 9 }))).totalRounds).toBe(9);
    expect(ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, currentRounds: 3 }))).totalRounds).toBe(4);
    expect(ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, currentRounds: undefined }))).totalRounds).toBe(4);
  });

  it.each([
    [9, 9],
    [10, 9],
    [3, 4],
    [2, 4],
    [4, 4],
    [5, 5],
  ])("round-robin target with %i entrants suggests %i rounds (odd: one bye each)", (active, total) => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, activePlayerCount: active })));
    expect(p.totalRounds).toBe(total);
  });

  it("a round-robin target on a huge field caps the suggestion at the 99-round maximum", () => {
    // 150 entrants would need 149 rounds: the arbiter asked for no total,
    // so the suggestion must not be refused as "too small".
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, activePlayerCount: 150 })));
    expect(p.totalRounds).toBe(99);
  });

  it("99 played rounds leave no room for a 100th", () => {
    const many = completed(...Array.from({ length: 99 }, (_, i) => i + 1));
    expect(refused(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds: many })))).toEqual({
      ok: false,
      reason: "TOTAL_ROUNDS_TOO_SMALL",
      params: { min: 100 },
    });
  });

  it("hand-made kept rounds are reported", () => {
    const p = ok(
      planTypeConversion(
        "SWISS",
        "ROUND_ROBIN",
        ctx({ rounds: [{ roundNumber: 1, status: "COMPLETED", handMade: true }, ...completed(2), { roundNumber: 3, status: "COMPLETED", handMade: true }] }),
      ),
    );
    expect(p.handMadeKept).toEqual([1, 3]);
  });

  it("FIDE ACTIVE Swiss -> round robin after rounds: break-glass last", () => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, fideMode: "ACTIVE" })));
    expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_FIDE_MODE"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe("a type that disagrees with its stage (pairedAs)", () => {
  const rounds = [...completed(1, 2, 3), ...paired(4)];

  it("converting to the stage's system adopts it: nothing deleted, the type corrected", () => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, pairedAs: "ROUND_ROBIN", currentRounds: 3 })));
    expect(p).toMatchObject({
      mode: "adopt-stage",
      data: { type: "ROUND_ROBIN", rounds: 4 },
      discardPendingRounds: false,
      keptRounds: [1, 2, 3, 4],
      deletedRounds: [],
      totalRounds: 4,
      stage: null,
    });
    expect(p.blocks).toEqual([
      {
        code: "CONVERT_KEEP_PAIRING_SYSTEM",
        error: { ns: "tournamentApi", key: "convertKeepPairingSystem" },
        params: {
          type: "SWISS",
          system: "ROUND_ROBIN",
          playedList: "1–3",
          playedCount: 3,
          openList: "4",
          openCount: 1,
          total: 4,
        },
      },
    ]);
  });

  it("adopting keeps even a round in progress", () => {
    const p = ok(
      planTypeConversion("SWISS", "KNOCKOUT", ctx({ rounds: [...completed(1), { roundNumber: 2, status: "IN_PROGRESS" }], pairedAs: "KNOCKOUT" })),
    );
    expect(p.mode).toBe("adopt-stage");
    expect(p.keptRounds).toEqual([1, 2]);
  });

  it("adopting across the families is allowed (a team stage under an individual type)", () => {
    const p = ok(planTypeConversion("SWISS", "SWISS_TEAM", ctx({ rounds, pairedAs: "SWISS_TEAM" })));
    expect(p.mode).toBe("adopt-stage");
    expect(p.data.type).toBe("SWISS_TEAM");
  });

  it("the planned rounds stay when they already cover every round", () => {
    expect(ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, pairedAs: "ROUND_ROBIN", currentRounds: 9 }))).totalRounds).toBe(9);
  });

  it("adopting a non-Swiss system under FIDE ACTIVE asks the break-glass; adopting Swiss does not", () => {
    expect(
      ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds, pairedAs: "ROUND_ROBIN", fideMode: "ACTIVE" }))).blocks.map((b) => b.code),
    ).toEqual(["CONVERT_KEEP_PAIRING_SYSTEM", "CONVERT_FIDE_MODE"]);
    expect(
      ok(planTypeConversion("ROUND_ROBIN", "SWISS", ctx({ rounds, pairedAs: "SWISS", fideMode: "ACTIVE" }))).blocks.map((b) => b.code),
    ).toEqual(["CONVERT_KEEP_PAIRING_SYSTEM"]);
  });

  it("converting to the type plans from the stage's system (re-syncs the stage)", () => {
    // Type SWISS, stage paired ROUND_ROBIN: back to SWISS is RR -> SWISS in place.
    const p = ok(planTypeConversion("SWISS", "SWISS", ctx({ rounds: completed(1, 2), pairedAs: "ROUND_ROBIN" })));
    expect(p.mode).toBe("in-place");
    expect(p.data).toMatchObject({ type: "SWISS", rrMode: "standard", rrHostPlayerId: null });
  });

  it("from a knockout stage back to the type is the knockout block", () => {
    const r = refused(planTypeConversion("SWISS", "SWISS", ctx({ rounds: completed(1), pairedAs: "KNOCKOUT" })));
    expect(r.reason).toBe("BLOCKED");
  });

  it("before round 1 pairedAs is ignored (the stage is healed from the type)", () => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: [], pairedAs: "ROUND_ROBIN" })));
    expect(p.mode).toBe("in-place");
    expect(p.data).toMatchObject({ type: "ROUND_ROBIN", accelerationType: "NONE" });
  });

  it.each([null, undefined, "SWISS", "PLACEMENT_BRACKET", "nonsense"])("pairedAs %s is no mismatch", (pairedAs) => {
    const p = ok(planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ rounds: completed(1), pairedAs })));
    expect(p.mode).toBe("in-place");
  });
});

describe("conversionTargets / repairTarget for every pair", () => {
  it.each(ALL)("%s without a mismatch: its family minus itself", (type) => {
    const family = familyOf(type) === "team" ? TEAM : INDIVIDUAL;
    expect(conversionTargets(type, null)).toEqual(family.filter((t) => t !== type));
    expect(conversionTargets(type, type)).toEqual(family.filter((t) => t !== type));
    expect(repairTarget(type, null)).toBeNull();
    expect(repairTarget(type, type)).toBeNull();
  });

  it.each(PAIRS.filter(([t, s]) => t !== s))("type %s paired as %s", (type, pairedAs) => {
    const stageFamily = familyOf(pairedAs) === "team" ? TEAM : INDIVIDUAL;
    // Every type of the stage's family: the stage's system plus its targets.
    expect(conversionTargets(type, pairedAs)).toEqual(stageFamily);
    expect(repairTarget(type, pairedAs)).toBe(familyOf(type) === familyOf(pairedAs) ? type : pairedAs);
  });

  it("a stage system that is no tournament type offers nothing", () => {
    expect(conversionTargets("KNOCKOUT", "PLACEMENT_BRACKET")).toEqual([]);
    expect(repairTarget("KNOCKOUT", "PLACEMENT_BRACKET")).toBeNull();
  });

  it("unknown types have no targets", () => {
    expect(allowedConversionTargets("PLACEMENT_BRACKET")).toEqual([]);
    expect(allowedConversionTargets("")).toEqual([]);
    expect(defaultConversionTarget("PLACEMENT_BRACKET")).toBeNull();
  });

  it.each([
    ["SWISS", "ROUND_ROBIN"],
    ["ROUND_ROBIN", "SWISS"],
    ["SWISS_TEAM", "RR_TEAM"],
    ["RR_TEAM", "SWISS_TEAM"],
    ["WAM", null],
    ["KNOCKOUT", null],
    ["KNOCKOUT_TEAM", null],
  ])("legacy toggle %s -> %s", (type, target) => {
    expect(defaultConversionTarget(type)).toBe(target);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe("classifyConversionRounds", () => {
  it("empty -> nothing", () => {
    expect(classifyConversionRounds([])).toEqual({ started: [], kept: [], deleted: [], unfinished: null });
  });

  it("only PENDING placeholders: nothing started", () => {
    const c = classifyConversionRounds([{ roundNumber: 1, status: "PENDING" }, { roundNumber: 2, status: "PENDING" }]);
    expect(c.started).toEqual([]);
    expect(c.unfinished).toBeNull();
  });

  it("completed then paired then pending", () => {
    const c = classifyConversionRounds([...completed(1, 2), ...paired(3), { roundNumber: 4, status: "PENDING" }]);
    expect(c.kept.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(c.deleted.map((r) => r.roundNumber)).toEqual([3]);
    expect(c.unfinished).toBeNull();
  });

  it("all paired, none completed: every one deleted", () => {
    const c = classifyConversionRounds(paired(3, 1, 2));
    expect(c.deleted.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(c.kept).toEqual([]);
  });

  it("a paired round between completed rounds is unfinished and not deleted", () => {
    const c = classifyConversionRounds([...completed(1, 3), ...paired(2)]);
    expect(c.unfinished?.roundNumber).toBe(2);
    expect(c.deleted).toEqual([]);
  });
});

describe("formatRoundList", () => {
  it.each([
    [[], ""],
    [[1], "1"],
    [[1, 2], "1–2"],
    [[1, 2, 3, 5], "1–3, 5"],
    [[5, 3, 1, 2], "1–3, 5"],
    [[1, 3, 5], "1, 3, 5"],
    [[7, 8, 10, 11, 12, 20], "7–8, 10–12, 20"],
  ])("%j -> %s", (rounds, text) => {
    expect(formatRoundList(rounds)).toBe(text);
  });
});
