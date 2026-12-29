import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * WAM stage engine (docs/plans/open-issues-after-refactoring.md A9: the WAM
 * knockout phase is delivered on stages). `rankStage` answers the WAM group
 * tables (`calculateWamStandings`) as one grouped ranking: the groups are the
 * `Player.group` labels (no `StageGroup` rows), ordered by label, so the
 * per-group cut (`TOP_K_PER_GROUP`) and the cross-group seeding work from the
 * ranking entries alone.
 */

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/wam/wam-calculator", () => ({ calculateWamStandings: vi.fn() }));

import { getStageEngine } from "@/lib/stages/registry";
import { StageError, type StageContext } from "@/lib/stages/types";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";

const mockWam = vi.mocked(calculateWamStandings);

function row(playerId: string, rank: number, score: number, extra: Record<string, unknown> = {}) {
  return {
    rank,
    playerId,
    name: playerId,
    rating: 0,
    currentRating: 0,
    startingRank: 0,
    score,
    tiebreaks: [{ type: "SONNEBORN_BERGER" as const, value: score * 2 }],
    ...extra,
  };
}

function group(groupName: string, rows: ReturnType<typeof row>[]) {
  return {
    groupName,
    playerCount: rows.length,
    totalRounds: 3,
    completedRounds: 3,
    standings: { rows, tiebreakColumns: [], ratingPreviewOrder: "DWZ_FIRST" as const },
  };
}

function ctx(lastCompleted: number | null = 3): StageContext {
  return {
    tournament: { id: "t1", rounds: 3 } as never,
    stage: { id: "s0", index: 0, rounds: 3, status: "ACTIVE" } as never,
    slots: [],
    groups: [],
    db: {
      round: {
        count: vi.fn().mockResolvedValue(3),
        findFirst: vi.fn().mockResolvedValue(lastCompleted === null ? null : { roundNumber: lastCompleted }),
      },
    } as never,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("WAM stage engine — rankStage", () => {
  test("group order counts numbers as numbers: Gruppe 2 is group index 0, Gruppe 10 index 1", async () => {
    mockWam.mockResolvedValue({
      groups: [group("Gruppe 10", [row("x1", 1, 1)]), group("Gruppe 2", [row("y1", 1, 1)])],
    } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.groupIndex])).toEqual([
      ["y1", 0],
      ["x1", 1],
    ]);
  });

  test("the groups of the cut (review findings 1 + 4): a label without an active player and the players without a group are outside, after every group", async () => {
    mockWam.mockResolvedValue({
      groups: [
        group("A", [row("a1", 1, 2), row("a2", 2, 1)]),
        group("B", [row("b1", 1, 2), row("b2", 2, 1)]),
        group("C", [row("c1", 1, 0, { withdrawn: true })]),
      ],
      ungrouped: [{ playerId: "x1", active: true }],
    } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.rank, e.groupIndex, e.outsideGroups ?? false])).toEqual([
      ["a1", 1, 0, false],
      ["a2", 2, 0, false],
      ["b1", 1, 1, false],
      ["b2", 2, 1, false],
      ["c1", 1, null, true],
      ["x1", 3, null, true],
    ]);
    // The cut never takes them: per group over A and B only.
    const { computeQualifiers } = await import("@/lib/stages/transition");
    const preview = computeQualifiers({
      stageId: "s0",
      nextStageId: "s1",
      kind: "individual",
      rule: { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
      ranking,
    });
    expect(preview.qualified.map((q) => q.entrantId).sort()).toEqual(["a1", "a2", "b1", "b2"]);
    expect(preview.eliminated.map((q) => q.entrantId)).toEqual(["c1", "x1"]);
  });

  test("one grouped ranking: groups in label order, group rank, group label as the group", async () => {
    mockWam.mockResolvedValue({
      groups: [
        group("A", [row("a1", 1, 3), row("a2", 2, 2), row("a3", 3, 1), row("a4", 4, 0)]),
        group("B", [row("b1", 1, 2.5), row("b2", 2, 2.5), row("b3", 3, 1)]),
      ],
    } as never);

    const ranking = await getStageEngine("WAM").rankStage(ctx());

    expect(ranking.map((e) => [e.playerId, e.rank, e.groupRank, e.groupIndex, e.groupLabel, e.group])).toEqual([
      ["a1", 1, 1, 0, "A", "A"],
      ["a2", 2, 2, 0, "A", "A"],
      ["a3", 3, 3, 0, "A", "A"],
      ["a4", 4, 4, 0, "A", "A"],
      ["b1", 1, 1, 1, "B", "B"],
      ["b2", 2, 2, 1, "B", "B"],
      ["b3", 3, 3, 1, "B", "B"],
    ]);
    expect(ranking[0]).toMatchObject({ score: 3, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 6 }] });
    expect(ranking.every((e) => e.teamId === undefined)).toBe(true);
  });

  test("the group index follows the sorted label, whatever order the calculator answers", async () => {
    mockWam.mockResolvedValue({
      groups: [group("Gruppe B", [row("b1", 1, 1)]), group("Gruppe A", [row("a1", 1, 1)])],
    } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.groupIndex])).toEqual([
      ["a1", 0],
      ["b1", 1],
    ]);
  });

  test("a withdrawn player keeps the place, flagged withdrawn", async () => {
    mockWam.mockResolvedValue({
      groups: [
        group("A", [row("a1", 1, 2), row("a2", 2, 1, { withdrawn: true })]),
        group("B", [row("b1", 1, 1)]),
      ],
    } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking[0].withdrawn).toBeUndefined();
    expect(ranking[1]).toMatchObject({ playerId: "a2", withdrawn: true });
  });

  test("tied players share the group rank the calculator gave them", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2), row("a2", 1, 2), row("a3", 3, 0)]), group("B", [])],
    } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking.map((e) => e.groupRank)).toEqual([1, 1, 3]);
  });

  // A WAM of one group is one table: a whole-field cut (TOP_K) must work on it,
  // and the transition refuses TOP_K over a ranking that carries a group
  // index (PER_GROUP_CUT_REQUIRED) — so a single group carries none.
  test("a single group is one table: label kept, no group index", async () => {
    mockWam.mockResolvedValue({ groups: [group("A", [row("a1", 1, 2), row("a2", 2, 1)])] } as never);
    const ranking = await getStageEngine("WAM").rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.rank, e.groupIndex, e.groupLabel])).toEqual([
      ["a1", 1, null, "A"],
      ["a2", 2, null, "A"],
    ]);
  });

  test("folds the stage's group rounds up to its last completed round", async () => {
    mockWam.mockResolvedValue({ groups: [] } as never);
    await getStageEngine("WAM").rankStage(ctx(5));
    expect(mockWam).toHaveBeenCalledWith("t1", { upToRound: 5 });
  });

  test("no group drawn yet: an empty ranking", async () => {
    mockWam.mockResolvedValue({ groups: [] } as never);
    expect(await getStageEngine("WAM").rankStage(ctx(null))).toEqual([]);
  });
});

describe("WAM stage engine — the rest", () => {
  test("isComplete counts the stage's completed group rounds", async () => {
    expect(await getStageEngine("WAM").isComplete(ctx())).toBe(true);
  });

  test("generateNextRound stays with the rounds route, like every other system", async () => {
    await expect(getStageEngine("WAM").generateNextRound(ctx())).rejects.toBeInstanceOf(StageError);
  });
});
