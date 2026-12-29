import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The pipeline around the cut, as the arbiter lives it: undoing a close
 * (reopen), the pipeline going back to "before round 1" after the first
 * stage's rounds were deleted, a tournament reset, the Stichkampf stage a
 * PLAYOFF close inserts, editing a rule while the pipeline is locked, the
 * stage system of each tournament type and the error copy the dialogs show.
 */

const dbStageFindFirst = vi.fn();
const dbRoundCount = vi.fn();
const dbStageSlotCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    stage: { findFirst: (...a: unknown[]) => dbStageFindFirst(...a) },
    round: { count: (...a: unknown[]) => dbRoundCount(...a) },
    stageSlot: { count: (...a: unknown[]) => dbStageSlotCount(...a) },
  },
}));

import {
  extractNonPow2,
  groupCountOfConfig,
  isRuleOnlyEdit,
  nonPow2OfConfig,
  transitionRuleEditableWhileLocked,
} from "../pipeline-admin";
import { implicitStageTypeMismatch, isClassicSingleStage, isEmptyConfig } from "../type-mismatch";
import {
  STAGE_STATUS_BY_TOURNAMENT_STATUS,
  stageStatusForTournamentStatus,
  stageSystemForTournamentType,
} from "../mapping";
import { getStageEngine, getStageEngineForTournamentType, registeredStageSystems } from "../registry";
import { STAGE_ERROR_MESSAGE_KEYS, stageErrorMessageKey } from "../stage-error-keys";
import { revertTransition, resetPipelineBeforeRoundOne } from "../revert-transition";
import { resetStagePipeline } from "../reset-pipeline";
import { isUniqueViolation, resolvePlayoffChain } from "../transition-target";
import { playoffStageDraft } from "../playoff";
import { computeQualifiers } from "../transition";
import type { StageErrorCode, StageExecutor } from "../types";
import type { Stage } from "@/generated/prisma/client";
import type { StageConfig, TransitionRule } from "@/lib/validations/stage";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── An in-memory Stage / StageSlot store ─────────────────────────────────

interface MemStage {
  id: string;
  tournamentId: string;
  index: number;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff: boolean;
  parentStageId: string | null;
}
interface MemSlot {
  stageId: string;
  seed: number;
}

function store(stages: MemStage[], slots: MemSlot[]) {
  const state = { stages: stages.map((s) => ({ ...s })), slots: slots.map((s) => ({ ...s })) };
  const matches = (s: MemStage, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      if (key === "index" && value && typeof value === "object" && "gt" in value) return s.index > (value as { gt: number }).gt;
      return (s as unknown as Record<string, unknown>)[key] === value;
    });
  const tx = {
    stage: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.stages.filter((s) => matches(s, where)).sort((a, b) => a.index - b.index).map((s) => ({ ...s })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<MemStage> }) => {
        const row = state.stages.find((s) => s.id === where.id);
        if (!row) throw new Error(`no stage ${where.id}`);
        if (data.index !== undefined && state.stages.some((s) => s.id !== row.id && s.index === data.index && s.tournamentId === row.tournamentId)) {
          throw new Error(`unique index ${data.index} violated`);
        }
        Object.assign(row, data);
        return { ...row };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<MemStage> }) => {
        const rows = state.stages.filter((s) => matches(s, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        state.stages = state.stages.filter((s) => s.id !== where.id);
        state.slots = state.slots.filter((s) => s.stageId !== where.id);
        return {};
      }),
      deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const gone = state.stages.filter((s) => matches(s, where)).map((s) => s.id);
        state.stages = state.stages.filter((s) => !gone.includes(s.id));
        state.slots = state.slots.filter((s) => !gone.includes(s.stageId));
        return { count: gone.length };
      }),
    },
    stageSlot: {
      deleteMany: vi.fn(async ({ where }: { where: { stageId: string | { in: string[] } } }) => {
        const ids = typeof where.stageId === "string" ? [where.stageId] : where.stageId.in;
        const before = state.slots.length;
        state.slots = state.slots.filter((s) => !ids.includes(s.stageId));
        return { count: before - state.slots.length };
      }),
    },
  };
  return { tx: tx as unknown as StageExecutor, state };
}

const S = (id: string, index: number, status: MemStage["status"], extra: Partial<MemStage> = {}): MemStage => ({
  id,
  tournamentId: "t",
  index,
  status,
  isPlayoff: false,
  parentStageId: null,
  ...extra,
});
const slots = (stageId: string, n: number): MemSlot[] => Array.from({ length: n }, (_, i) => ({ stageId, seed: i + 1 }));
const layout = (state: { stages: MemStage[] }) =>
  [...state.stages].sort((a, b) => a.index - b.index).map((s) => `${s.index}:${s.id}:${s.status}`);

// ─── Reopen (revertTransition) ────────────────────────────────────────────

describe("reopening a closed stage", () => {
  test("Swiss → KO: the bracket's 8 seeds are dropped, Swiss ACTIVE again, KO PENDING", async () => {
    const { tx, state } = store([S("swiss", 0, "COMPLETED"), S("ko", 1, "PENDING")], [...slots("swiss", 20), ...slots("ko", 8)]);
    const result = await revertTransition(tx, { stage: { id: "swiss" }, nextStage: { id: "ko" } });
    expect(result).toEqual({ slotsRemoved: 8, playoffRemoved: false });
    expect(layout(state)).toEqual(["0:swiss:ACTIVE", "1:ko:PENDING"]);
    expect(state.slots.filter((s) => s.stageId === "swiss")).toHaveLength(20);
  });

  test("with a Stichkampf inserted: the playoff and its slots go, the KO moves back to index 1", async () => {
    const { tx, state } = store(
      [S("swiss", 0, "COMPLETED"), S("po", 1, "PENDING", { isPlayoff: true, parentStageId: "swiss" }), S("ko", 2, "PENDING")],
      [...slots("po", 3), ...slots("ko", 2)],
    );
    const result = await revertTransition(tx, {
      stage: { id: "swiss" },
      nextStage: { id: "ko" },
      playoff: { id: "po", index: 1, tournamentId: "t" },
    });
    expect(result).toEqual({ slotsRemoved: 2, playoffRemoved: true });
    expect(layout(state)).toEqual(["0:swiss:ACTIVE", "1:ko:PENDING"]);
    expect(state.slots).toEqual([]);
  });

  test("a three-stage pipeline: reopening stage 1 with a playoff keeps stage 0 and closes the gap above", async () => {
    const { tx, state } = store(
      [
        S("swiss", 0, "COMPLETED"),
        S("rr", 1, "COMPLETED"),
        S("po", 2, "PENDING", { isPlayoff: true, parentStageId: "rr" }),
        S("final", 3, "PENDING"),
      ],
      [...slots("rr", 6), ...slots("po", 2), ...slots("final", 1)],
    );
    await revertTransition(tx, { stage: { id: "rr" }, nextStage: { id: "final" }, playoff: { id: "po", index: 2, tournamentId: "t" } });
    expect(layout(state)).toEqual(["0:swiss:COMPLETED", "1:rr:ACTIVE", "2:final:PENDING"]);
    expect(state.slots.filter((s) => s.stageId === "rr")).toHaveLength(6);
  });

  test("reopening a close that seeded nobody yet removes nothing and still flips both statuses", async () => {
    const { tx, state } = store([S("swiss", 0, "COMPLETED"), S("ko", 1, "PENDING")], []);
    expect(await revertTransition(tx, { stage: { id: "swiss" }, nextStage: { id: "ko" } })).toEqual({ slotsRemoved: 0, playoffRemoved: false });
    expect(layout(state)).toEqual(["0:swiss:ACTIVE", "1:ko:PENDING"]);
  });
});

// ─── Back to before round 1 (all of stage 0's rounds deleted) ─────────────

describe("pipeline reset before round 1", () => {
  test("Swiss closed into KO: KO roster dropped, both stages PENDING", async () => {
    const { tx, state } = store([S("swiss", 0, "COMPLETED"), S("ko", 1, "PENDING")], [...slots("swiss", 10), ...slots("ko", 4)]);
    expect(await resetPipelineBeforeRoundOne(tx, "t")).toEqual({ reset: true });
    expect(layout(state)).toEqual(["0:swiss:PENDING", "1:ko:PENDING"]);
    expect(state.slots.map((s) => s.stageId)).toEqual(Array(10).fill("swiss"));
  });

  test("stage 0 still ACTIVE (never closed): it goes back to PENDING", async () => {
    const { tx, state } = store([S("swiss", 0, "ACTIVE"), S("ko", 1, "PENDING")], []);
    await resetPipelineBeforeRoundOne(tx, "t");
    expect(layout(state)).toEqual(["0:swiss:PENDING", "1:ko:PENDING"]);
  });

  test("a playoff of stage 0 is deleted and the real next stage found behind it", async () => {
    const { tx, state } = store(
      [S("swiss", 0, "COMPLETED"), S("po", 1, "PENDING", { isPlayoff: true, parentStageId: "swiss" }), S("ko", 2, "PENDING")],
      [...slots("po", 2), ...slots("ko", 3)],
    );
    await resetPipelineBeforeRoundOne(tx, "t");
    expect(layout(state)).toEqual(["0:swiss:PENDING", "1:ko:PENDING"]);
    expect(state.slots).toEqual([]);
  });

  test("a single-stage tournament: nothing to reset", async () => {
    const { tx, state } = store([S("main", 0, "ACTIVE")], []);
    expect(await resetPipelineBeforeRoundOne(tx, "t")).toEqual({ reset: false });
    expect(layout(state)).toEqual(["0:main:ACTIVE"]);
  });

  test("no stage at all: nothing to reset", async () => {
    const { tx } = store([], []);
    expect(await resetPipelineBeforeRoundOne(tx, "t")).toEqual({ reset: false });
  });

  test("a three-stage pipeline: only stage 1's roster is dropped, stage 2 untouched (it had none)", async () => {
    const { tx, state } = store(
      [S("swiss", 0, "COMPLETED"), S("rr", 1, "PENDING"), S("final", 2, "PENDING")],
      [...slots("rr", 4)],
    );
    await resetPipelineBeforeRoundOne(tx, "t");
    expect(layout(state)).toEqual(["0:swiss:PENDING", "1:rr:PENDING", "2:final:PENDING"]);
    expect(state.slots).toEqual([]);
  });
});

// ─── Tournament reset ─────────────────────────────────────────────────────

describe("tournament reset of a pipeline", () => {
  test("a pipeline mid-bracket with a playoff: playoff deleted, indexes dense, later rosters dropped, all PENDING", async () => {
    const { tx, state } = store(
      [
        S("swiss", 0, "COMPLETED"),
        S("po", 1, "COMPLETED", { isPlayoff: true, parentStageId: "swiss" }),
        S("ko", 2, "ACTIVE"),
      ],
      [...slots("swiss", 12), ...slots("po", 3), ...slots("ko", 4)],
    );
    await resetStagePipeline(tx, "t");
    expect(layout(state)).toEqual(["0:swiss:PENDING", "1:ko:PENDING"]);
    expect(state.slots.every((s) => s.stageId === "swiss")).toBe(true);
    expect(state.slots).toHaveLength(12);
  });

  test("a single implicit stage only gets its status back, roster kept", async () => {
    const { tx, state } = store([S("main", 0, "COMPLETED")], slots("main", 5));
    await resetStagePipeline(tx, "t");
    expect(layout(state)).toEqual(["0:main:PENDING"]);
    expect(state.slots).toHaveLength(5);
  });

  test("two playoffs left behind (restored data) both go and three stages close up to 0,1,2", async () => {
    const { tx, state } = store(
      [
        S("a", 0, "COMPLETED"),
        S("poA", 1, "COMPLETED", { isPlayoff: true, parentStageId: "a" }),
        S("b", 2, "COMPLETED"),
        S("poB", 3, "PENDING", { isPlayoff: true, parentStageId: "b" }),
        S("c", 4, "PENDING"),
      ],
      [],
    );
    await resetStagePipeline(tx, "t");
    expect(layout(state)).toEqual(["0:a:PENDING", "1:b:PENDING", "2:c:PENDING"]);
  });
});

// ─── The Stichkampf stage ─────────────────────────────────────────────────

const names = (key: string, values?: Record<string, string | number>) =>
  key === "defaultStageName.playoffForGroup" ? `Playoff ${values?.group}` : key === "defaultStageName.playoff" ? "Playoff" : key;

describe("the inserted playoff stage", () => {
  test("two tied: a single-elimination knockout, rounds derived (0), promoting one seat", () => {
    const draft = playoffStageDraft(
      { tiedEntrantIds: ["a", "b"], disputedSeats: 1, definiteQualifierIds: [], expectedQualifierCount: 4, pairingSystem: "KNOCKOUT", cutRank: 4, score: 3 },
      1,
      names,
    );
    expect(draft).toEqual({
      index: 1,
      name: "Playoff",
      pairingSystem: "KNOCKOUT",
      rounds: 0,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: { kind: "TOP_K", k: 1, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    });
  });

  test.each([
    [3, 3],
    [4, 3],
    [5, 5],
    [6, 5],
  ])("%i tied in a round robin plays %i rounds (Berger, one cycle)", (n, rounds) => {
    const tied = Array.from({ length: n }, (_, i) => `p${i}`);
    const draft = playoffStageDraft(
      { tiedEntrantIds: tied, disputedSeats: 2, definiteQualifierIds: [], expectedQualifierCount: 4, pairingSystem: "ROUND_ROBIN", cutRank: 3, score: 2 },
      2,
      names,
    );
    expect(draft.rounds).toBe(rounds);
    expect(draft.config).toEqual({ pairingSystem: "ROUND_ROBIN", doubleRound: false });
    expect(draft.transitionRule.k).toBe(2);
  });

  test("a group's Stichkampf is named after the group", () => {
    const draft = playoffStageDraft(
      { tiedEntrantIds: ["a", "b"], disputedSeats: 1, definiteQualifierIds: [], expectedQualifierCount: 2, pairingSystem: "KNOCKOUT", cutRank: 2, score: 1, groupIndex: 1, groupLabel: "Gruppe B" },
      1,
      names,
    );
    expect(draft.name).toBe("Playoff Gruppe B");
  });

  test("two tied teams: a KNOCKOUT_TEAM single-elimination stage", () => {
    const draft = playoffStageDraft(
      { tiedEntrantIds: ["t1", "t2"], disputedSeats: 1, definiteQualifierIds: [], expectedQualifierCount: 2, pairingSystem: "KNOCKOUT_TEAM", cutRank: 2, score: 4 },
      1,
      names,
    );
    expect(draft.config).toEqual({ pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" });
  });

  test("a playoff that ends level again needs the arbiter, never another automatic playoff", () => {
    const draft = playoffStageDraft(
      { tiedEntrantIds: ["a", "b", "c"], disputedSeats: 1, definiteQualifierIds: [], expectedQualifierCount: 1, pairingSystem: "ROUND_ROBIN", cutRank: 1, score: 1 },
      1,
      names,
    );
    expect(draft.transitionRule.tieAtCut).toBe("TIEBREAK");
    // The playoff's own cut over an all-drawn round robin: the arbiter must decide.
    expect(() =>
      computeQualifiers({
        stageId: "po",
        nextStageId: "ko",
        kind: "individual",
        rule: draft.transitionRule,
        ranking: ["a", "b", "c"].map((id) => ({ playerId: id, rank: 1, score: 1, tiebreaks: [] })),
      }),
    ).toThrow(expect.objectContaining({ code: "ARBITER_MUST_RESOLVE" }));
  });
});

describe("resolvePlayoffChain", () => {
  const st = (id: string, index: number, extra: Partial<Stage> = {}) => ({ id, index, isPlayoff: false, parentStageId: null, ...extra }) as Stage;

  test("no playoff: the next stage is the real one", () => {
    const stages = [st("s0", 0), st("ko", 1)];
    expect(resolvePlayoffChain(stages, stages[0], stages[1])).toEqual({ playoff: null, realNextStage: stages[1] });
  });

  test("a playoff of this stage: both are returned", () => {
    const stages = [st("s0", 0), st("po", 1, { isPlayoff: true, parentStageId: "s0" }), st("ko", 2)];
    expect(resolvePlayoffChain(stages, stages[0], stages[1])).toEqual({ playoff: stages[1], realNextStage: stages[2] });
  });

  test("a playoff of ANOTHER stage is not this stage's playoff", () => {
    const stages = [st("s0", 0), st("po", 1, { isPlayoff: true, parentStageId: "other" }), st("ko", 2)];
    expect(resolvePlayoffChain(stages, stages[0], stages[1]).playoff).toBeNull();
  });

  test("a playoff with nothing behind it: realNextStage null", () => {
    const stages = [st("s0", 0), st("po", 1, { isPlayoff: true, parentStageId: "s0" })];
    expect(resolvePlayoffChain(stages, stages[0], stages[1]).realNextStage).toBeNull();
  });
});

describe("isUniqueViolation (two arbiters closing the same stage)", () => {
  test.each([
    [{ code: "P2002" }, true],
    [{ code: "P2025" }, false],
    [new Error("P2002"), false],
    [null, false],
    ["P2002", false],
  ])("%j → %s", (err, expected) => {
    expect(isUniqueViolation(err)).toBe(expected);
  });
});

// ─── Rule edits while the pipeline is locked ──────────────────────────────

describe("editing a transition rule after the tournament started", () => {
  const topK = (k: number, extra: Partial<TransitionRule> = {}): TransitionRule => ({ kind: "TOP_K", k, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK", ...extra }) as TransitionRule;

  test.each([
    ["K only", topK(8), {}, true],
    ["per group instead of whole field, with its seeding", topK(8), { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE" }, true],
    ["another tie policy", topK(8), { tieAtCut: "PLAYOFF" }, false],
    ["a seeding map added", topK(2), { seeding: "SEEDING_MAP", seedingMap: [[1, 2], [2, 1]] }, false],
    ["kind ALL", topK(8), { kind: "ALL", k: undefined }, false],
  ] as const)("%s → %s", (_label, current, change, expected) => {
    const next = { ...current, k: 4, ...change } as TransitionRule;
    expect(isRuleOnlyEdit(current, { transitionRule: next })).toBe(expected);
  });

  test("a rename or a rounds change in the same body is not a rule-only edit", () => {
    expect(isRuleOnlyEdit(topK(8), { name: "KO", transitionRule: topK(4) })).toBe(false);
    expect(isRuleOnlyEdit(topK(8), { rounds: 3, transitionRule: topK(4) })).toBe(false);
    expect(isRuleOnlyEdit(topK(8), { config: { pairingSystem: "SWISS" }, transitionRule: topK(4) })).toBe(false);
  });

  test("removing the rule, or a stage that never had one, is not a rule-only edit", () => {
    expect(isRuleOnlyEdit(topK(8), { transitionRule: null })).toBe(false);
    expect(isRuleOnlyEdit(null, { transitionRule: topK(4) })).toBe(false);
  });

  test("next stage PENDING, no round, no roster yet (the close was refused): editable", async () => {
    dbStageFindFirst.mockResolvedValue({ id: "ko", status: "PENDING" });
    dbRoundCount.mockResolvedValue(0);
    dbStageSlotCount.mockResolvedValue(0);
    expect(await transitionRuleEditableWhileLocked("t", { index: 0 })).toBe(true);
    expect(dbStageFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tournamentId: "t", index: 1 } }));
  });

  test("next stage already has its first round: locked", async () => {
    dbStageFindFirst.mockResolvedValue({ id: "ko", status: "PENDING" });
    dbRoundCount.mockResolvedValue(1);
    dbStageSlotCount.mockResolvedValue(0);
    expect(await transitionRuleEditableWhileLocked("t", { index: 0 })).toBe(false);
  });

  test("next stage ACTIVE: locked", async () => {
    dbStageFindFirst.mockResolvedValue({ id: "ko", status: "ACTIVE" });
    expect(await transitionRuleEditableWhileLocked("t", { index: 0 })).toBe(false);
  });

  test("the terminal stage (nothing after it): locked", async () => {
    dbStageFindFirst.mockResolvedValue(null);
    expect(await transitionRuleEditableWhileLocked("t", { index: 1 })).toBe(false);
  });

  test("the stage was already closed (the next stage holds the cut roster): locked — the rule was already cut", async () => {
    dbStageFindFirst.mockResolvedValue({ id: "ko", status: "PENDING" });
    dbRoundCount.mockResolvedValue(0);
    dbStageSlotCount.mockResolvedValue(8);
    expect(await transitionRuleEditableWhileLocked("t", { index: 0 })).toBe(false);
  });

  test("a Stichkampf was inserted after the stage (its tied players seeded): locked", async () => {
    dbStageFindFirst.mockResolvedValue({ id: "po", status: "PENDING" });
    dbRoundCount.mockResolvedValue(0);
    dbStageSlotCount.mockResolvedValue(3);
    expect(await transitionRuleEditableWhileLocked("t", { index: 0 })).toBe(false);
  });
});

describe("config readers of the stage routes", () => {
  test.each([
    [{ pairingSystem: "ROUND_ROBIN", groupCount: 4 }, 4],
    [{ pairingSystem: "RR_TEAM", groupCount: 2 }, 2],
    [{ pairingSystem: "ROUND_ROBIN" }, 0],
    [{ pairingSystem: "SWISS" }, 0],
    [{ pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" }, 0],
  ])("groupCountOfConfig(%j) = %i", (config, expected) => {
    expect(groupCountOfConfig(config as StageConfig)).toBe(expected);
  });

  test.each([
    [{ nonPow2: "BYES" }, "BYES"],
    [{ nonPow2: "REJECT" }, "REJECT"],
    [{ nonPow2: "byes" }, undefined],
    [{}, undefined],
    [null, undefined],
    [["BYES"], undefined],
  ])("extractNonPow2(%j) = %s", (config, expected) => {
    expect(extractNonPow2(config)).toBe(expected);
  });

  test("nonPow2OfConfig only reads a placement bracket", () => {
    expect(nonPow2OfConfig({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" })).toBe("REJECT");
    expect(nonPow2OfConfig({ pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" } as StageConfig)).toBeUndefined();
  });
});

// ─── Type ↔ stage system ──────────────────────────────────────────────────

describe("the stage system of every tournament type", () => {
  test.each(TOURNAMENT_TYPES.map((type) => [type]))("%s pairs its own system and has a registered engine", (type) => {
    const system = stageSystemForTournamentType(type);
    expect(system).toBe(type);
    expect(getStageEngineForTournamentType(type).system).toBe(type);
  });

  test("the placement bracket has an engine but no tournament type", () => {
    expect(registeredStageSystems()).toContain("PLACEMENT_BRACKET");
    expect(getStageEngine("PLACEMENT_BRACKET").system).toBe("PLACEMENT_BRACKET");
    expect(registeredStageSystems()).toHaveLength(TOURNAMENT_TYPES.length + 1);
  });

  test("an unknown system or type is a programming error, not a silent default", () => {
    expect(() => getStageEngine("BOGUS" as never)).toThrow(/Unknown stage pairing system/);
    expect(() => stageSystemForTournamentType("BOGUS" as never)).toThrow(/Unknown tournament type/);
    expect(() => stageStatusForTournamentStatus("BOGUS" as never)).toThrow(/Unknown tournament status/);
  });

  test("tournament status → stage status", () => {
    expect(STAGE_STATUS_BY_TOURNAMENT_STATUS).toEqual({ SETUP: "PENDING", IN_PROGRESS: "ACTIVE", COMPLETED: "COMPLETED" });
  });

  test("no engine generates rounds itself yet (the rounds route owns generation)", async () => {
    for (const system of registeredStageSystems()) {
      await expect(getStageEngine(system).generateNextRound({} as never)).rejects.toMatchObject({ code: "NOT_IMPLEMENTED" });
    }
  });
});

describe("implicit stage vs tournament type", () => {
  const implicit = (pairingSystem: string, extra: { isPlayoff?: boolean; config?: unknown } = {}) => ({
    pairingSystem,
    isPlayoff: extra.isPlayoff ?? false,
    config: "config" in extra ? extra.config : {},
  });

  test.each(TOURNAMENT_TYPES.map((type) => [type]))("%s with its own implicit stage: no mismatch, classic single stage", (type) => {
    expect(implicitStageTypeMismatch([implicit(type)], type)).toBeNull();
    expect(isClassicSingleStage([implicit(type)], type, 0)).toBe(true);
  });

  test("a SWISS tournament whose implicit stage still pairs ROUND_ROBIN: the mismatch names ROUND_ROBIN", () => {
    expect(implicitStageTypeMismatch([implicit("ROUND_ROBIN")], "SWISS")).toBe("ROUND_ROBIN");
    expect(isClassicSingleStage([implicit("ROUND_ROBIN")], "SWISS", 0)).toBe(false);
  });

  test("a lone stage authored through the stage API (config set) is the arbiter's format, not a mismatch", () => {
    expect(implicitStageTypeMismatch([implicit("KNOCKOUT", { config: { pairingSystem: "KNOCKOUT" } })], "SWISS")).toBeNull();
  });

  test("a pipeline of two stages is never a mismatch", () => {
    expect(implicitStageTypeMismatch([implicit("SWISS"), implicit("KNOCKOUT")], "SWISS")).toBeNull();
    expect(isClassicSingleStage([implicit("SWISS"), implicit("KNOCKOUT")], "SWISS", 0)).toBe(false);
  });

  test("a lone playoff stage is neither a mismatch nor the classic stage", () => {
    expect(implicitStageTypeMismatch([implicit("KNOCKOUT", { isPlayoff: true })], "SWISS")).toBeNull();
    expect(isClassicSingleStage([implicit("SWISS", { isPlayoff: true })], "SWISS", 0)).toBe(false);
  });

  test("an unknown tournament type: no verdict", () => {
    expect(implicitStageTypeMismatch([implicit("SWISS")], "BLITZ")).toBeNull();
    expect(isClassicSingleStage([implicit("SWISS")], "BLITZ", 0)).toBe(false);
  });

  test("a grouped single round robin (by config or by group rows) keeps its stage-scoped answer", () => {
    expect(isClassicSingleStage([implicit("ROUND_ROBIN", { config: { groupCount: 2 } })], "ROUND_ROBIN", 0)).toBe(false);
    expect(isClassicSingleStage([implicit("ROUND_ROBIN")], "ROUND_ROBIN", 2)).toBe(false);
  });

  test("an empty pipeline is neither", () => {
    expect(implicitStageTypeMismatch([], "SWISS")).toBeNull();
    expect(isClassicSingleStage([], "SWISS", 0)).toBe(false);
  });

  test.each([
    [{}, true],
    [{ a: 1 }, false],
    [[], false],
    [null, false],
    ["{}", false],
  ])("isEmptyConfig(%j) = %s", (config, expected) => {
    expect(isEmptyConfig(config)).toBe(expected);
  });
});

// ─── Error copy ───────────────────────────────────────────────────────────

describe("stageErrorMessageKey", () => {
  test.each([
    ["EMPTY_ROSTER", "stageEmptyRoster"],
    ["STATE_CHANGED", "stageStateChanged"],
    ["GROUPS_REQUIRED", "groupsRequired"],
    ["SEEDING_MAP_INVALID", "seedingMapIncomplete"],
    ["GROUP_TOO_SMALL", "groupTooSmall"],
    ["PER_GROUP_CUT_REQUIRED", "perGroupCutRequiredAtClose"],
    ["K_EXCEEDS_ROSTER", "kExceedsRoster"],
    ["ARBITER_MUST_RESOLVE", "arbiterMustResolve"],
    ["MULTIPLE_PLAYOFFS_REQUIRED", "multiplePlayoffsRequired"],
    ["TEAM_PLAYOFF_UNSUPPORTED", "teamPlayoffNotSupported"],
    ["TEAM_PLACEMENT_UNSUPPORTED", "teamPlacementNotSupported"],
    ["PLAYOFF_HAS_ROUNDS", "reopenPlayoffBlocked"],
    ["NO_STAGES", "pipelineInvalid"],
    ["STALE_PREVIEW", "pipelineInvalid"],
    ["INVALID_OVERRIDES", "pipelineInvalid"],
  ] as const)("%s → %s", (code, key) => {
    expect(stageErrorMessageKey(code as StageErrorCode)).toBe(key);
  });

  test("every key it returns is one of the listed keys (so the bundle check covers it)", () => {
    const codes: StageErrorCode[] = [
      "NO_STAGES", "AMBIGUOUS_ACTIVE_STAGE", "ALL_STAGES_COMPLETED", "NOT_IMPLEMENTED", "NOT_ACTIVE_STAGE",
      "STAGE_NOT_COMPLETE", "NO_TRANSITION_RULE", "NO_NEXT_STAGE", "K_EXCEEDS_ROSTER", "EMPTY_ROSTER",
      "STATE_CHANGED", "ARBITER_MUST_RESOLVE", "STALE_PREVIEW", "INVALID_OVERRIDES", "REOPEN_BLOCKED",
      "GROUP_TOO_SMALL", "GROUPS_REQUIRED", "PER_GROUP_CUT_REQUIRED", "SEEDING_MAP_INVALID",
      "MULTIPLE_PLAYOFFS_REQUIRED", "TEAM_PLAYOFF_UNSUPPORTED", "PLAYOFF_HAS_ROUNDS",
      "TEAM_PLACEMENT_UNSUPPORTED", "CONVERSION_REQUIRES_SINGLE_STAGE",
    ];
    for (const code of codes) expect(STAGE_ERROR_MESSAGE_KEYS).toContain(stageErrorMessageKey(code));
  });
});
