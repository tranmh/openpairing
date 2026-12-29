/**
 * Arbiter cases for what the server reads before "Generate next round"
 * (generation-state.ts, `loadGenerationState`): the next round number (a
 * PENDING bye-request placeholder is not a played round), the earliest open
 * round, the round budget (single stage vs a pipeline stage), the finished
 * stage owing its transition, a converted round robin, a team option the
 * team system does not have, a stage error. The readiness panel and the POST
 * share it, so a wrong read here shows the arbiter a wrong reason.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Stage, Tournament } from "@/generated/prisma/client";

const roundFindFirst = vi.fn();
const roundCount = vi.fn();
const stageGroupFindMany = vi.fn();
const stageSlotCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findFirst: (...a: unknown[]) => roundFindFirst(...a), count: (...a: unknown[]) => roundCount(...a) },
    stageGroup: { findMany: (...a: unknown[]) => stageGroupFindMany(...a) },
    stageSlot: { count: (...a: unknown[]) => stageSlotCount(...a) },
  },
}));
const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({ getStageEngine: () => ({ isComplete: (...a: unknown[]) => isComplete(...a) }) }));
vi.mock("@/lib/stages/active-stage", () => ({ loadStageContext: vi.fn(async () => ({})) }));
const checkPairingOrder = vi.fn();
vi.mock("@/lib/pairing/preflight-sort-check", () => ({ checkPairingOrder: (...a: unknown[]) => checkPairingOrder(...a) }));

import { explainGenerationBlockers } from "@/lib/blocks/generation";
import { StageError } from "@/lib/stages/types";
import { loadGenerationState } from "../generation-state";

const SYSTEM_BY_TYPE: Record<string, string> = {
  SWISS: "SWISS",
  ROUND_ROBIN: "ROUND_ROBIN",
  WAM: "WAM",
  KNOCKOUT: "KNOCKOUT",
  SWISS_TEAM: "SWISS_TEAM",
  RR_TEAM: "RR_TEAM",
  KNOCKOUT_TEAM: "KNOCKOUT_TEAM",
};

const tournament = (over: Partial<Tournament> & Record<string, unknown> = {}) =>
  ({
    id: "T1",
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 7,
    koBracketFormat: "SINGLE_ELIMINATION",
    sortingDisplay: "NATIONAL_RATING",
    fideRatingType: null,
    fideMode: "OFF",
    ...over,
  }) as unknown as Tournament;

const stage = (over: Partial<Stage> = {}) =>
  ({ id: "S0", index: 0, pairingSystem: "SWISS", isPlayoff: false, rounds: 7, transitionRule: null, config: {}, ...over }) as Stage;

const single = (t: Tournament, s: Partial<Stage> = {}) => {
  const st = stage({ pairingSystem: SYSTEM_BY_TYPE[t.type] as Stage["pairingSystem"], ...s });
  return async () => ({ stage: st, stages: [st], pending: false });
};

/** The two round reads: the earliest open round, then the last non-PENDING one. */
function rounds(open: number | null, last: { id: string; roundNumber: number } | null) {
  roundFindFirst.mockImplementation(async (args: { where: { status: { notIn?: string[] } } }) =>
    args.where.status.notIn ? (open === null ? null : { roundNumber: open }) : last,
  );
}

type Resolver = Parameters<typeof loadGenerationState>[1]["resolveStage"];
const asResolver = (fn: () => Promise<unknown>) => fn as unknown as Resolver;
const load = (t: Tournament, resolveStage: () => Promise<unknown> = single(t), manual = false) =>
  loadGenerationState(t, { resolveStage: asResolver(resolveStage), runSortCheck: false, manual });

beforeEach(() => {
  vi.clearAllMocks();
  stageGroupFindMany.mockResolvedValue([]);
  stageSlotCount.mockResolvedValue(0);
  roundCount.mockResolvedValue(0);
  rounds(null, null);
});

function state(facts: Awaited<ReturnType<typeof load>>) {
  if ("fatal" in facts) throw new Error("unexpected fatal");
  return facts.state;
}

describe("the next round number", () => {
  test("a fresh tournament: round 1, nothing to follow on", async () => {
    const facts = await load(tournament());
    expect(state(facts).nextRoundNumber).toBe(1);
    expect("stage" in facts && facts.stage?.predecessorRoundId).toBeNull();
  });

  test("after round 3: round 4, following on round 3's id", async () => {
    rounds(null, { id: "R3", roundNumber: 3 });
    const facts = await load(tournament());
    expect(state(facts).nextRoundNumber).toBe(4);
    expect("stage" in facts && facts.stage?.predecessorRoundId).toBe("R3");
  });

  test("the last-round read skips PENDING placeholders (a bye request for round 5 is no played round)", async () => {
    await load(tournament());
    const lastRead = roundFindFirst.mock.calls.find((c) => (c[0] as { orderBy: { roundNumber: string } }).orderBy.roundNumber === "desc");
    expect(lastRead?.[0]).toMatchObject({ where: { tournamentId: "T1", status: { not: "PENDING" } } });
  });

  test("the open-round read looks for the earliest round neither COMPLETED nor PENDING", async () => {
    await load(tournament());
    const openRead = roundFindFirst.mock.calls.find((c) => (c[0] as { orderBy: { roundNumber: string } }).orderBy.roundNumber === "asc");
    expect(openRead?.[0]).toMatchObject({ where: { tournamentId: "T1", status: { notIn: ["COMPLETED", "PENDING"] } } });
  });
});

describe("the open round", () => {
  test.each(["SWISS", "WAM", "KNOCKOUT", "SWISS_TEAM", "KNOCKOUT_TEAM"])("%s: round 2 open → incompleteRound 2", async (type) => {
    rounds(2, { id: "R3", roundNumber: 3 });
    expect(state(await load(tournament({ type: type as Tournament["type"] }))).incompleteRound).toEqual({ roundNumber: 2 });
  });

  test("a round robin in standard mode: every scheduled round PAIRED → the earliest (round 1) is named", async () => {
    rounds(1, { id: "R7", roundNumber: 7 });
    expect(state(await load(tournament({ type: "ROUND_ROBIN", rrMode: "standard" }))).incompleteRound).toEqual({ roundNumber: 1 });
  });

  test("a manual round robin adds rounds one by one: no open-round check at all", async () => {
    rounds(2, { id: "R2", roundNumber: 2 });
    const s = state(await load(tournament({ type: "RR_TEAM", rrMode: "manual" })));
    expect(s.incompleteRound).toBeNull();
    expect(roundFindFirst).toHaveBeenCalledTimes(1);
  });
});

describe("the round budget", () => {
  test("Swiss of 7 after round 7: reached", async () => {
    rounds(null, { id: "R7", roundNumber: 7 });
    expect(state(await load(tournament())).roundsLimit).toEqual({ limit: 7, reached: true });
  });

  test("Swiss of 7 after round 6: not reached", async () => {
    rounds(null, { id: "R6", roundNumber: 6 });
    expect(state(await load(tournament())).roundsLimit).toEqual({ limit: 7, reached: false });
  });

  test("a tournament set to 0 rounds: round 1 is already past the budget", async () => {
    expect(state(await load(tournament({ rounds: 0 }))).roundsLimit).toEqual({ limit: 0, reached: true });
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s: no budget (the bracket decides its length)", async (type) => {
    rounds(null, { id: "R9", roundNumber: 9 });
    expect(state(await load(tournament({ type: type as Tournament["type"], rounds: 1 }))).roundsLimit).toBeNull();
  });

  test("pipeline: a Swiss stage of 5 rounds with 5 played is spent, whatever the pipeline total", async () => {
    const s0 = stage({ rounds: 5, transitionRule: null });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 });
    roundCount.mockResolvedValue(5);
    rounds(null, { id: "R5", roundNumber: 5 });
    const s = state(await load(tournament({ rounds: 8 }), async () => ({ stage: s0, stages: [s0, s1], pending: false })));
    expect(s.roundsLimit).toEqual({ limit: 5, reached: true });
    expect(roundCount.mock.calls.at(-1)?.[0]).toEqual({ where: { tournamentId: "T1", stageId: "S0", status: { not: "PENDING" } } });
  });

  test("pipeline: 4 of 5 stage rounds played: not reached", async () => {
    const s0 = stage({ rounds: 5 });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 });
    roundCount.mockResolvedValue(4);
    rounds(null, { id: "R4", roundNumber: 4 });
    expect(state(await load(tournament({ rounds: 8 }), async () => ({ stage: s0, stages: [s0, s1], pending: false }))).roundsLimit).toEqual({
      limit: 5,
      reached: false,
    });
  });

  test("pipeline stage without an own budget (0): the tournament total decides", async () => {
    const s0 = stage({ rounds: 0 });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 });
    rounds(null, { id: "R8", roundNumber: 8 });
    expect(state(await load(tournament({ rounds: 8 }), async () => ({ stage: s0, stages: [s0, s1], pending: false }))).roundsLimit).toEqual({
      limit: 8,
      reached: true,
    });
  });
});

describe("a finished stage that owes its transition", () => {
  const pipeline = (rule: unknown) => {
    const s0 = stage({ rounds: 5, transitionRule: rule as Stage["transitionRule"] });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 });
    return async () => ({ stage: s0, stages: [s0, s1], pending: false });
  };

  test("complete with a transition rule and a next stage: pending", async () => {
    isComplete.mockResolvedValue(true);
    roundCount.mockResolvedValue(5);
    rounds(null, { id: "R5", roundNumber: 5 });
    const s = state(await load(tournament({ rounds: 8 }), pipeline({ kind: "TOP_K", k: 4 })));
    expect(s.stageTransitionPending).toBe(true);
    // Both the transition and the spent stage budget show; the transition (class ii) answers.
    expect(explainGenerationBlockers(s).map((b) => b.code)).toEqual(["STAGE_TRANSITION_PENDING", "ROUNDS_LIMIT_REACHED"]);
  });

  test("not complete yet: not pending", async () => {
    isComplete.mockResolvedValue(false);
    expect(state(await load(tournament({ rounds: 8 }), pipeline({ kind: "TOP_K", k: 4 }))).stageTransitionPending).toBe(false);
  });

  test("no transition rule: never judged (the stage engine is not asked)", async () => {
    expect(state(await load(tournament({ rounds: 8 }), pipeline(null))).stageTransitionPending).toBe(false);
    expect(isComplete).not.toHaveBeenCalled();
  });

  test("a terminal stage with an inert rule: no next stage, not judged", async () => {
    const s0 = stage({ transitionRule: { kind: "TOP_K", k: 2 } as unknown as Stage["transitionRule"] });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 });
    // The active stage is the last one (index 1).
    const resolve = async () => ({ stage: { ...s1, transitionRule: { kind: "TOP_K", k: 2 } } as unknown as Stage, stages: [s0, s1], pending: false });
    expect(state(await load(tournament({ type: "KNOCKOUT" }), resolve)).stageTransitionPending).toBe(false);
    expect(isComplete).not.toHaveBeenCalled();
  });
});

describe("a round robin converted mid-event", () => {
  test("round 4 of a standard round robin holding Swiss rounds: mixed history", async () => {
    roundCount.mockResolvedValue(2);
    rounds(null, { id: "R3", roundNumber: 3 });
    const s = state(await load(tournament({ type: "ROUND_ROBIN", rrMode: "standard" })));
    expect(s.mixedHistory).toBe(true);
    expect(roundCount.mock.calls[0][0]).toMatchObject({
      where: { AND: [{ pairingSystem: { not: null } }, { pairingSystem: { not: "ROUND_ROBIN" } }] },
    });
    expect(explainGenerationBlockers(s).map((b) => b.code)).toEqual(["RR_SCHEDULE_FORCES_REMATCHES"]);
  });

  test("round 1 is never mixed (no count read)", async () => {
    const s = state(await load(tournament({ type: "ROUND_ROBIN", rrMode: "standard" })));
    expect(s.mixedHistory).toBe(false);
    expect(roundCount).not.toHaveBeenCalled();
  });

  test("a manual round robin is not judged for mixed history", async () => {
    rounds(null, { id: "R3", roundNumber: 3 });
    expect(state(await load(tournament({ type: "RR_TEAM", rrMode: "manual" }))).mixedHistory).toBe(false);
    expect(roundCount).not.toHaveBeenCalled();
  });

  test("a Swiss tournament is never judged for mixed history", async () => {
    rounds(null, { id: "R3", roundNumber: 3 });
    expect(state(await load(tournament())).mixedHistory).toBe(false);
  });
});

describe("rrMode and team options", () => {
  test("a round robin without a stored mode is standard", async () => {
    expect(state(await load(tournament({ type: "ROUND_ROBIN" }))).rrMode).toBe("standard");
  });

  test("a Swiss has no rrMode even if one is stored", async () => {
    expect(state(await load(tournament({ rrMode: "double" }))).rrMode).toBeNull();
  });

  test("a team round robin stored in Scheveningen mode: RR_TEAM_MODE_UNSUPPORTED", async () => {
    const s = state(await load(tournament({ type: "RR_TEAM", rrMode: "scheveningen" })));
    expect(s.unsupportedTeamOption).toEqual({ option: "RR_MODE", mode: "scheveningen" });
  });

  test("a team knockout stored as double elimination: KO_TEAM_DOUBLE_ELIMINATION", async () => {
    const s = state(await load(tournament({ type: "KNOCKOUT_TEAM", koBracketFormat: "DOUBLE_ELIMINATION" })));
    expect(s.unsupportedTeamOption).toEqual({ option: "DOUBLE_ELIMINATION" });
  });

  test("an individual knockout in double elimination is fine", async () => {
    expect(state(await load(tournament({ type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION" }))).unsupportedTeamOption).toBeNull();
  });

  test("grouped round-robin stages are read for round-robin systems only", async () => {
    await load(tournament());
    expect(stageGroupFindMany).not.toHaveBeenCalled();
    await load(tournament({ type: "RR_TEAM" }));
    expect(stageGroupFindMany).toHaveBeenCalledWith({ where: { stageId: "S0" }, orderBy: { index: "asc" } });
  });
});

describe("type and stage disagree (a started tournament)", () => {
  test("type SWISS, the single stage pairs a round robin: typeMismatch names both", async () => {
    const t = tournament({ type: "SWISS" });
    rounds(null, { id: "R2", roundNumber: 2 });
    const s = state(await load(t, single(t, { pairingSystem: "ROUND_ROBIN" })));
    expect(s.typeMismatch).toEqual({ tournamentType: "SWISS", stageSystem: "ROUND_ROBIN" });
  });

  test("a single stage with its own config (an authored stage) is no mismatch", async () => {
    const t = tournament({ type: "SWISS" });
    const s = state(await load(t, single(t, { pairingSystem: "ROUND_ROBIN", config: { groups: 2 } as Stage["config"] })));
    expect(s.typeMismatch).toBeNull();
  });
});

describe("cut-seeded score stage", () => {
  test("a Swiss stage after a cut in a pipeline: not wired (a round by hand serves it)", async () => {
    const s0 = stage({ id: "S0", pairingSystem: "WAM", rounds: 3 });
    const s1 = stage({ id: "S1", index: 1, pairingSystem: "SWISS", rounds: 4 });
    stageSlotCount.mockResolvedValue(8);
    const s = state(await load(tournament({ type: "WAM", rounds: 7 }), async () => ({ stage: s1, stages: [s0, s1], pending: true })));
    expect(s.stageNotWired).toBe(true);
    expect(stageSlotCount).toHaveBeenCalledWith({ where: { stageId: "S1", entryRank: { not: null } } });
  });

  test("a single-stage Swiss is never asked for slots", async () => {
    await load(tournament());
    expect(stageSlotCount).not.toHaveBeenCalled();
  });
});

describe("stage resolution fails", () => {
  test("all stages completed (409): the state carries the error, no stage", async () => {
    const facts = await load(tournament({ status: "COMPLETED" }), async () => {
      throw new StageError("ALL_STAGES_COMPLETED", "done");
    }, true);
    expect("fatal" in facts).toBe(false);
    if ("fatal" in facts) return;
    expect(facts.stage).toBeNull();
    expect(facts.state).toMatchObject({ stageError: { code: "ALL_STAGES_COMPLETED" }, stageSystem: null, manual: true, nextRoundNumber: 1 });
    expect(explainGenerationBlockers(facts.state).map((b) => b.code)).toEqual(["TOURNAMENT_COMPLETED", "STAGES_ALL_COMPLETED"]);
  });

  test.each(["NO_STAGES", "AMBIGUOUS_ACTIVE_STAGE"] as const)("%s is a broken invariant: fatal 500, not a block", async (code) => {
    const facts = await load(tournament(), async () => {
      throw new StageError(code, "broken");
    });
    expect(facts).toMatchObject({ status: 500 });
    expect("fatal" in facts && facts.fatal.code).toBe(code);
  });

  test("any other error is not swallowed", async () => {
    await expect(
      load(tournament(), async () => {
        throw new Error("db down");
      }),
    ).rejects.toThrow("db down");
  });
});

describe("the pre-R1 sort check", () => {
  test("skipped when the caller says so (the unrated lottery shuffles on purpose)", async () => {
    await load(tournament());
    expect(checkPairingOrder).not.toHaveBeenCalled();
  });

  test("FIDE mode with a starting-order violation: the forced start is blocked too", async () => {
    checkPairingOrder.mockResolvedValue({ players: true });
    const facts = await loadGenerationState(tournament({ fideMode: "ACTIVE" }), {
      resolveStage: asResolver(single(tournament())),
      runSortCheck: true,
      manual: false,
    });
    const s = state(facts);
    expect(s.sortCheck).toMatchObject({ criterion: "NATIONAL_RATING", fideModeActive: true });
    expect(s.sortCheck?.fideBlocksForcedStart).toBe(true);
  });

  test("FIDE mode with only a board-order finding inside a team (a DSB rule): not a FIDE block", async () => {
    checkPairingOrder.mockResolvedValue({ boardOrder: [{ teamId: "A" }] });
    const t = tournament({ type: "SWISS_TEAM", fideMode: "ACTIVE" });
    const facts = await loadGenerationState(t, { resolveStage: asResolver(single(t)), runSortCheck: true, manual: false });
    expect(state(facts).sortCheck?.fideBlocksForcedStart).toBe(false);
  });

  test("no violation: no sort finding", async () => {
    checkPairingOrder.mockResolvedValue(null);
    const facts = await loadGenerationState(tournament(), { resolveStage: asResolver(single(tournament())), runSortCheck: true, manual: false });
    expect(state(facts).sortCheck).toBeNull();
  });
});

// Team leagues, Phase 3: a team round whose open match was postponed keeps
// blocking the next pairing (the engine pairs from the results); the reason
// names the postponed match. Individual systems read no team match.
describe("a postponed open match of the earliest open round", () => {
  test.each(["SWISS_TEAM", "KNOCKOUT_TEAM"] as const)("%s: the block stays and carries the postponed count", async (type) => {
    roundFindFirst.mockImplementation(async (args: { where: { status: { notIn?: string[] } }; include?: unknown }) =>
      args.where.status.notIn ? { roundNumber: 2, teamPairings: [{ id: "tp1" }] } : { id: "r2", roundNumber: 2 },
    );
    const t = tournament({ type });
    const st = state(await load(t));
    expect(st.incompleteRound).toEqual({ roundNumber: 2, postponed: 1 });
    const call = roundFindFirst.mock.calls.find((c) => (c[0] as { where: { status: { notIn?: string[] } } }).where.status.notIn)![0] as {
      include?: { teamPairings?: unknown };
    };
    expect(call.include?.teamPairings).toBeDefined();
    const [block] = explainGenerationBlockers(st);
    expect(block).toMatchObject({ code: "PREVIOUS_ROUND_INCOMPLETE", note: "postponedMatch" });
  });

  test.each(["SWISS", "KNOCKOUT"] as const)("%s: no team-match read, no note", async (type) => {
    rounds(2, { id: "r2", roundNumber: 2 });
    expect(state(await load(tournament({ type }))).incompleteRound).toEqual({ roundNumber: 2 });
    const call = roundFindFirst.mock.calls.find((c) => (c[0] as { where: { status: { notIn?: string[] } } }).where.status.notIn)![0] as {
      include?: unknown;
    };
    expect(call.include).toBeUndefined();
  });
});
