import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The WAM stage ranking an arbiter cuts from when closing the group phase
 * into a knockout (TOP_K_PER_GROUP / CROSS_GROUP_SNAKE read `groupIndex`,
 * `withdrawn`, `outsideGroups`), and the WAM branch of the grouped-report
 * table loader.
 */

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/wam/wam-calculator", () => ({ calculateWamStandings: vi.fn() }));
vi.mock("@/lib/standings/score-standings", () => ({ loadScoreStandings: vi.fn() }));

import { getStageEngine } from "@/lib/stages/registry";
import type { StageContext } from "@/lib/stages/types";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadGroupStandings } from "@/lib/reports/group-standings";

const mockWam = vi.mocked(calculateWamStandings);
const mockScore = vi.mocked(loadScoreStandings);

function row(playerId: string, rank: number, score: number, withdrawn = false) {
  return {
    rank,
    playerId,
    name: playerId,
    rating: 0,
    currentRating: 0,
    startingRank: 0,
    score,
    tiebreaks: [],
    ...(withdrawn ? { withdrawn: true } : {}),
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

function ctx(opts: { lastCompleted?: number | null; completedCount?: number; stageRounds?: number; tournamentRounds?: number } = {}): StageContext {
  const { lastCompleted = 3, completedCount = 3, stageRounds = 3, tournamentRounds = 3 } = opts;
  return {
    tournament: { id: "t1", rounds: tournamentRounds } as never,
    stage: { id: "s0", index: 0, rounds: stageRounds, status: "ACTIVE" } as never,
    slots: [],
    groups: [],
    db: {
      round: {
        count: vi.fn().mockResolvedValue(completedCount),
        findFirst: vi.fn().mockResolvedValue(lastCompleted === null ? null : { roundNumber: lastCompleted }),
      },
    } as never,
  };
}

const engine = () => getStageEngine("WAM");

beforeEach(() => vi.clearAllMocks());

describe("WAM stage rankStage — what the cut sees", () => {
  it("labels 'A', '10', '2': group index 0 = '2', 1 = '10', 2 = 'A'", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2)]), group("10", [row("t1", 1, 2)]), group("2", [row("w1", 1, 2)])],
    } as never);
    const ranking = await engine().rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.groupIndex, e.groupLabel])).toEqual([
      ["w1", 0, "2"],
      ["t1", 1, "10"],
      ["a1", 2, "A"],
    ]);
  });

  it("group rank and rank are the table rank, ties shared", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2), row("a2", 1, 2), row("a3", 3, 0)]), group("B", [row("b1", 1, 1)])],
    } as never);
    const ranking = await engine().rankStage(ctx());
    expect(ranking.filter((e) => e.group === "A").map((e) => [e.rank, e.groupRank])).toEqual([
      [1, 1],
      [1, 1],
      [3, 3],
    ]);
  });

  it("a withdrawn group winner keeps rank 1, flagged withdrawn (the cut skips them)", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 3, true), row("a2", 2, 2)]), group("B", [row("b1", 1, 3), row("b2", 2, 1)])],
    } as never);
    const a1 = (await engine().rankStage(ctx())).find((e) => e.playerId === "a1")!;
    expect(a1).toMatchObject({ rank: 1, withdrawn: true, groupIndex: 0 });
    expect(a1.outsideGroups).toBeUndefined();
  });

  it("a group with nobody active: outside the cut, no group index; the others re-indexed 0, 1", async () => {
    mockWam.mockResolvedValue({
      groups: [
        group("A", [row("a1", 1, 2), row("a2", 2, 1)]),
        group("B", [row("b1", 1, 2, true), row("b2", 2, 1, true)]),
        group("C", [row("c1", 1, 2), row("c2", 2, 1)]),
      ],
    } as never);
    const ranking = await engine().rankStage(ctx());
    const byId = Object.fromEntries(ranking.map((e) => [e.playerId, e]));
    expect([byId.a1.groupIndex, byId.c1.groupIndex]).toEqual([0, 1]);
    expect(byId.b1).toMatchObject({ groupIndex: null, outsideGroups: true, withdrawn: true, groupLabel: "B" });
  });

  it("two labels, one of them all withdrawn: one cut group left, which is one table (no group index)", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2), row("a2", 2, 1)]), group("B", [row("b1", 1, 0, true)])],
    } as never);
    const ranking = await engine().rankStage(ctx());
    expect(ranking.map((e) => [e.playerId, e.groupIndex, e.outsideGroups ?? false])).toEqual([
      ["a1", null, false],
      ["a2", null, false],
      ["b1", null, true],
    ]);
  });

  it("every group withdrawn: everybody outside, nobody can be cut", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2, true)]), group("B", [row("b1", 1, 2, true)])],
    } as never);
    const ranking = await engine().rankStage(ctx());
    expect(ranking.every((e) => e.outsideGroups && e.groupIndex === null)).toBe(true);
  });

  it("ungrouped players come after the largest group's last place (rank = largest size + 1), score 0", async () => {
    mockWam.mockResolvedValue({
      groups: [group("A", [row("a1", 1, 2), row("a2", 2, 1), row("a3", 3, 0)]), group("B", [row("b1", 1, 1), row("b2", 2, 0)])],
      ungrouped: [
        { playerId: "u1", active: true },
        { playerId: "u2", active: false },
      ],
    } as never);
    const ranking = await engine().rankStage(ctx());
    expect(ranking.slice(-2)).toEqual([
      expect.objectContaining({ playerId: "u1", rank: 4, score: 0, group: null, groupIndex: null, groupRank: null, outsideGroups: true }),
      expect.objectContaining({ playerId: "u2", rank: 4, withdrawn: true, outsideGroups: true }),
    ]);
    expect(ranking.find((e) => e.playerId === "u1")!.withdrawn).toBeUndefined();
  });

  it("only ungrouped players (no draw yet): each at rank 1, outside", async () => {
    mockWam.mockResolvedValue({ groups: [], ungrouped: [{ playerId: "u1", active: true }] } as never);
    expect(await engine().rankStage(ctx())).toEqual([
      expect.objectContaining({ playerId: "u1", rank: 1, outsideGroups: true }),
    ]);
  });

  it("every grouped player appears exactly once, ungrouped too", async () => {
    mockWam.mockResolvedValue({
      groups: [group("B", [row("b1", 1, 1), row("b2", 2, 0)]), group("A", [row("a1", 1, 1), row("a2", 2, 0)])],
      ungrouped: [{ playerId: "u1", active: true }],
    } as never);
    const ids = (await engine().rankStage(ctx())).map((e) => e.playerId);
    expect(ids.sort()).toEqual(["a1", "a2", "b1", "b2", "u1"]);
  });

  it("no completed round: the calculator is asked for no limit (upToRound undefined)", async () => {
    mockWam.mockResolvedValue({ groups: [] } as never);
    await engine().rankStage(ctx({ lastCompleted: null }));
    expect(mockWam).toHaveBeenCalledWith("t1", { upToRound: undefined });
  });

  it("last completed stage round 5: folds up to 5", async () => {
    mockWam.mockResolvedValue({ groups: [] } as never);
    await engine().rankStage(ctx({ lastCompleted: 5 }));
    expect(mockWam).toHaveBeenCalledWith("t1", { upToRound: 5 });
  });
});

describe("WAM stage isComplete — may the arbiter close the group phase?", () => {
  it.each([
    [{ completedCount: 3, stageRounds: 3 }, true],
    [{ completedCount: 2, stageRounds: 3 }, false],
    [{ completedCount: 5, stageRounds: 5 }, true],
    [{ completedCount: 0, stageRounds: 0, tournamentRounds: 0 }, false],
    [{ completedCount: 5, stageRounds: 0, tournamentRounds: 5 }, true],
    [{ completedCount: 4, stageRounds: 0, tournamentRounds: 5 }, false],
  ])("%j -> %s", async (opts, expected) => {
    await expect(engine().isComplete(ctx(opts))).resolves.toBe(expected);
  });
});

describe("loadGroupStandings — one group's report table", () => {
  const scope = { stageId: "s0", entrantIds: ["a1"] };

  it("a WAM stage reads the WAM table of that label", async () => {
    const standings = { rows: [row("a1", 1, 2)], tiebreakColumns: [], ratingPreviewOrder: "DWZ_FIRST" as const };
    mockWam.mockResolvedValue({ groups: [{ ...group("A", []), standings }] } as never);
    await expect(loadGroupStandings("t1", "WAM", { label: "A", scope }, undefined)).resolves.toBe(standings);
    expect(mockWam).toHaveBeenCalledWith("t1", {});
    expect(mockScore).not.toHaveBeenCalled();
  });

  it("'as of round 2' folds up to round 2", async () => {
    mockWam.mockResolvedValue({ groups: [] } as never);
    await loadGroupStandings("t1", "WAM", { label: "A", scope }, 2);
    expect(mockWam).toHaveBeenCalledWith("t1", { upToRound: 2 });
  });

  it("a label the tables no longer know (regrouped since): an empty table, no crash", async () => {
    mockWam.mockResolvedValue({ groups: [group("B", [row("b1", 1, 1)])] } as never);
    await expect(loadGroupStandings("t1", "WAM", { label: "A", scope }, undefined)).resolves.toEqual({
      rows: [],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    });
  });

  it("a label is matched exactly: '2' is not '02'", async () => {
    mockWam.mockResolvedValue({ groups: [group("02", [row("x", 1, 1)])] } as never);
    const result = await loadGroupStandings("t1", "WAM", { label: "2", scope }, undefined);
    expect(result.rows).toEqual([]);
  });

  it("a grouped round robin reads the score calculator scoped to the group", async () => {
    mockScore.mockResolvedValue({ rows: [] } as never);
    await loadGroupStandings("t1", "ROUND_ROBIN", { label: "A", scope }, 3);
    expect(mockScore).toHaveBeenCalledWith("t1", false, 3, scope);
    expect(mockWam).not.toHaveBeenCalled();
  });
});
