import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `loadStagePipelineSummary` is what the arbiter's pairings page asks before it
 * decides whether to render a stepper and whether the arbiter's next action is
 * "close the stage" instead of "generate the next round" (Phase 9).
 *
 * The two properties worth pinning are cost and fail-softness:
 *
 * - a SINGLE-stage tournament (every classic one) must short-circuit after the
 *   one `stage.findMany` — no engine call, no name map, `multiStage: false` — so
 *   the page's DOM and query count are unchanged for them;
 * - a broken pipeline must not 500 the page. The authoritative complaint belongs
 *   to POST /rounds, which the arbiter is about to press anyway.
 */

vi.mock("@/lib/db", () => ({
  db: {
    stage: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: () => ({ isComplete, rankStage: vi.fn(), generateNextRound: vi.fn() }),
}));

import { loadStagePipelineSummary } from "@/lib/stages/manage-surface";
import { db } from "@/lib/db";

type Row = {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff: boolean;
  transitionRule: unknown;
  rounds: number;
  _count: { roundsList: number };
};

function row(over: Partial<Row> & { id: string; index: number }): Row {
  return {
    name: `Stufe ${over.index + 1}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    transitionRule: null,
    rounds: 5,
    _count: { roundsList: 0 },
    ...over,
  };
}

function mockStages(rows: Row[]) {
  vi.mocked(db.stage.findMany).mockResolvedValue(
    [...rows].sort((a, b) => a.index - b.index) as never,
  );
}

const tournament = { id: "t1", type: "SWISS" } as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.stageSlot.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageGroup.findMany).mockResolvedValue([] as never);
  vi.mocked(db.player.findMany).mockResolvedValue(
    [{ id: "p1", name: "Anna" }] as never,
  );
  vi.mocked(db.team.findMany).mockResolvedValue([{ id: "x1", name: "SC A" }] as never);
  isComplete.mockResolvedValue(false);
});

describe("single-stage tournaments (the classic case)", () => {
  test("returns multiStage: false and never touches an engine or a name map", async () => {
    mockStages([row({ id: "s0", index: 0, status: "ACTIVE", _count: { roundsList: 3 } })]);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary).toEqual({
      multiStage: false,
      stages: [],
      activeStageId: null,
      transitionReady: null,
      entrantNames: {},
      loneStageSystem: "SWISS",
    });
    expect(isComplete).not.toHaveBeenCalled();
    expect(db.player.findMany).not.toHaveBeenCalled();
  });

  test("a tournament with no stage row at all is the same non-event", async () => {
    mockStages([]);
    expect((await loadStagePipelineSummary(tournament)).multiStage).toBe(false);
    expect((await loadStagePipelineSummary(tournament)).loneStageSystem).toBeNull();
  });

  // Final review, finding 9: the system in effect of a single stage (a lone
  // authored stage, or a mismatched implicit one) is its own, not the type's.
  test("a lone stage that pairs another system than the type: its system", async () => {
    mockStages([row({ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "RR_TEAM" })]);
    expect((await loadStagePipelineSummary({ id: "t1", type: "SWISS_TEAM" } as never)).loneStageSystem).toBe("RR_TEAM");
  });
});

describe("multi-stage pipelines", () => {
  const swissThenKo = () => [
    row({
      id: "s0",
      index: 0,
      name: "Vorrunde",
      status: "ACTIVE",
      transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      _count: { roundsList: 5 },
    }),
    row({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" }),
  ];

  test("reports the pipeline, its round counts and the active stage", async () => {
    mockStages(swissThenKo());
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.multiStage).toBe(true);
    expect(summary.stages.map((s) => [s.index, s.name, s.roundCount])).toEqual([
      [0, "Vorrunde", 5],
      [1, "Endrunde", 0],
    ]);
    expect(summary.activeStageId).toBe("s0");
  });

  test("carries each stage's planned rounds (the pairings page's stage round budget)", async () => {
    mockStages([row({ id: "s0", index: 0, status: "ACTIVE", rounds: 7 }), row({ id: "s1", index: 1, pairingSystem: "KNOCKOUT", rounds: 0 })]);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.stages.map((s) => [s.id, s.rounds])).toEqual([
      ["s0", 7],
      ["s1", 0],
    ]);
  });

  test("no CTA while the active stage still has rounds to play", async () => {
    mockStages(swissThenKo());
    isComplete.mockResolvedValue(false);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady).toBeNull();
    expect(summary.entrantNames).toEqual({});
  });

  test("CTA + player name map once the stage is complete and owes a transition", async () => {
    mockStages(swissThenKo());
    isComplete.mockResolvedValue(true);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady).toEqual({
      stageId: "s0",
      stageName: "Vorrunde",
      nextStageId: "s1",
      nextStageName: "Endrunde",
      kind: "individual",
    });
    expect(summary.entrantNames).toEqual({ p1: "Anna" });
    // Names must include withdrawn entrants — the dialog shows them, flagged.
    expect(vi.mocked(db.player.findMany).mock.calls[0][0]).toEqual({
      where: { tournamentId: "t1" },
      select: { id: true, name: true },
    });
  });

  test("a team pipeline resolves team names", async () => {
    mockStages([
      row({
        id: "s0",
        index: 0,
        pairingSystem: "SWISS_TEAM",
        status: "ACTIVE",
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
        _count: { roundsList: 5 },
      }),
      row({ id: "s1", index: 1, pairingSystem: "KNOCKOUT_TEAM" }),
    ]);
    isComplete.mockResolvedValue(true);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady?.kind).toBe("team");
    expect(summary.entrantNames).toEqual({ x1: "SC A" });
    expect(db.player.findMany).not.toHaveBeenCalled();
  });

  test("a terminal stage's INERT transitionRule raises no CTA", async () => {
    // A rule on the last stage is the authoring draft state (plan §Revised
    // decision) and must not be mistaken for an owed transition.
    mockStages([
      row({ id: "s0", index: 0, status: "COMPLETED", _count: { roundsList: 5 } }),
      row({
        id: "s1",
        index: 1,
        status: "ACTIVE",
        pairingSystem: "KNOCKOUT",
        transitionRule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
        _count: { roundsList: 3 },
      }),
    ]);
    isComplete.mockResolvedValue(true);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady).toBeNull();
  });

  test("a stage with no rule at all raises no CTA and skips the engine", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "ACTIVE", _count: { roundsList: 5 } }),
      row({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
    ]);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady).toBeNull();
    expect(isComplete).not.toHaveBeenCalled();
  });

  test("finds the stage AFTER an inserted playoff, not index + 1", async () => {
    mockStages([
      row({
        id: "s0",
        index: 0,
        status: "ACTIVE",
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
        _count: { roundsList: 5 },
      }),
      row({ id: "po", index: 1, name: "Stichkampf", isPlayoff: true }),
      row({ id: "s2", index: 2, name: "Endrunde", pairingSystem: "KNOCKOUT" }),
    ]);
    isComplete.mockResolvedValue(true);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.transitionReady?.nextStageId).toBe("po");
  });
});

describe("broken pipelines degrade to 'no CTA', never an exception", () => {
  test("two ACTIVE stages (AMBIGUOUS_ACTIVE_STAGE) still renders the stepper", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "ACTIVE" }),
      row({ id: "s1", index: 1, status: "ACTIVE" }),
    ]);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.multiStage).toBe(true);
    expect(summary.stages).toHaveLength(2);
    expect(summary.activeStageId).toBeNull();
    expect(summary.transitionReady).toBeNull();
  });

  test("every stage COMPLETED (ALL_STAGES_COMPLETED) is not an error either", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "COMPLETED", _count: { roundsList: 5 } }),
      row({ id: "s1", index: 1, status: "COMPLETED", _count: { roundsList: 3 } }),
    ]);
    const summary = await loadStagePipelineSummary(tournament);
    expect(summary.activeStageId).toBeNull();
    expect(summary.transitionReady).toBeNull();
  });

  test("a non-StageError still propagates (a real defect must not be swallowed)", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "ACTIVE" }),
      row({ id: "s1", index: 1 }),
    ]);
    vi.mocked(db.stageSlot.findMany).mockRejectedValue(new Error("connection lost"));
    mockStages([
      row({
        id: "s0",
        index: 0,
        status: "ACTIVE",
        transitionRule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      row({ id: "s1", index: 1 }),
    ]);
    await expect(loadStagePipelineSummary(tournament)).rejects.toThrow("connection lost");
  });
});
