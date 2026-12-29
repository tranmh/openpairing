import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Per-stage standings (Phase 10, docs/plans/multi-stage-pipeline.md §API surface:
 * `GET /standings?stageId=`).
 *
 * The three variants each exist for a reason and the reasons are what is asserted:
 *
 *  - `"score"` returns the EXISTING calculator payload, so no table component has to
 *    be reimplemented — and stage 0 of a pipeline is called with NO scope, i.e. the
 *    identical query path a classic tournament has always used;
 *  - `"grouped"` returns one payload per `StageGroup`, because a single table across
 *    groups would compare entrants who never played each other;
 *  - `"bracket"` returns rank + name only, because a bracket has no score column and
 *    a column of zeroes would be a lie.
 */

vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

const calculateStandings = vi.fn();
const calculateTeamStandings = vi.fn();
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: (...args: unknown[]) => calculateStandings(...args),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: (...args: unknown[]) => calculateTeamStandings(...args),
}));

const rankStage = vi.fn();
const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: () => ({ rankStage, isComplete }),
}));

import { db } from "@/lib/db";
import { loadStageStandings } from "@/lib/stages/standings";
import type { Stage, Tournament } from "@/generated/prisma/client";

const tournament = { id: "t1" } as Tournament;

function stage(over: Partial<Stage> & Pick<Stage, "id" | "index">): Stage {
  return {
    tournamentId: "t1",
    name: `Stufe ${over.index}`,
    pairingSystem: "SWISS",
    status: "ACTIVE",
    rounds: 3,
    config: {},
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as Stage;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.round.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageSlot.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageGroup.findMany).mockResolvedValue([] as never);
  vi.mocked(db.player.findMany).mockResolvedValue([] as never);
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
  calculateStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] });
  calculateTeamStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] });
  rankStage.mockResolvedValue([]);
  isComplete.mockResolvedValue(false);
});

describe("loadStageStandings — score stages", () => {
  test("stage 0 passes NO scope: the classic query path, untouched", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "COMPLETED" },
    ] as never);

    const result = await loadStageStandings(tournament, stage({ id: "s0", index: 0 }));

    expect(result.variant).toBe("score");
    expect(calculateStandings).toHaveBeenCalledWith("t1", 2);
    expect(calculateStandings.mock.calls[0]).toHaveLength(2);
  });

  test("a stage past index 0 is scoped to its rounds AND its roster", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { roundNumber: 4, status: "COMPLETED" },
      { roundNumber: 5, status: "PAIRED" },
    ] as never);
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([
      { playerId: "p1", teamId: null, groupId: null },
      { playerId: "p2", teamId: null, groupId: null },
    ] as never);

    await loadStageStandings(tournament, stage({ id: "s1", index: 1 }));

    // Without the roster filter every eliminated player appears on 0 points; without
    // the stageId filter the qualifier's games are folded in (continuous numbering).
    expect(calculateStandings).toHaveBeenCalledWith("t1", 4, {
      stageId: "s1",
      entrantIds: ["p1", "p2"],
    });
  });

  test("upToRound is clamped to the stage's own rounds", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { roundNumber: 4, status: "COMPLETED" },
      { roundNumber: 5, status: "COMPLETED" },
      { roundNumber: 6, status: "COMPLETED" },
    ] as never);

    await loadStageStandings(tournament, stage({ id: "s1", index: 1 }), {
      // Round 2 belongs to the qualifier — a bracket stage must not answer with it.
      upToRound: 2,
    });
    expect(calculateStandings.mock.calls[0][1]).toBe(4);

    calculateStandings.mockClear();
    await loadStageStandings(tournament, stage({ id: "s1", index: 1 }), { upToRound: 5 });
    expect(calculateStandings.mock.calls[0][1]).toBe(5);
  });

  test("a team stage uses the team calculator and team ids", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { roundNumber: 4, status: "COMPLETED" },
    ] as never);
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([
      { playerId: null, teamId: "x1", groupId: null },
    ] as never);

    const result = await loadStageStandings(
      tournament,
      stage({ id: "s1", index: 1, pairingSystem: "SWISS_TEAM" }),
    );

    expect(result.kind).toBe("team");
    expect(calculateTeamStandings).toHaveBeenCalledWith("t1", 4, {
      stageId: "s1",
      entrantIds: ["x1"],
    });
    expect(calculateStandings).not.toHaveBeenCalled();
  });
});

describe("loadStageStandings — grouped stages", () => {
  test("one independent table per group, empty groups skipped", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { roundNumber: 2, status: "COMPLETED" },
    ] as never);
    vi.mocked(db.stageGroup.findMany).mockResolvedValue([
      { id: "g0", index: 0, label: "Gruppe A" },
      { id: "g1", index: 1, label: "Gruppe B" },
      { id: "g2", index: 2, label: "Gruppe C" },
    ] as never);
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([
      { playerId: "a1", teamId: null, groupId: "g0" },
      { playerId: "b1", teamId: null, groupId: "g1" },
      // g2 has no entrant assigned — it contributes nobody rather than a copy of
      // the whole field's table.
    ] as never);

    const result = await loadStageStandings(
      tournament,
      stage({ id: "s0", index: 0, pairingSystem: "ROUND_ROBIN" }),
    );

    expect(result.variant).toBe("grouped");
    if (result.variant !== "grouped") throw new Error("unreachable");
    expect(result.groups.map((g) => g.label)).toEqual(["Gruppe A", "Gruppe B"]);
    // Even at index 0 a grouped stage passes the stageId filter: "rank 1" has to
    // mean "rank 1 of this group".
    expect(calculateStandings).toHaveBeenNthCalledWith(1, "t1", 2, {
      stageId: "s0",
      entrantIds: ["a1"],
    });
    expect(calculateStandings).toHaveBeenNthCalledWith(2, "t1", 2, {
      stageId: "s0",
      entrantIds: ["b1"],
    });
  });
});

describe("loadStageStandings — bracket stages", () => {
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"] as const)(
    "%s reports rank + name and no score column",
    async (system) => {
      const isTeam = system === "KNOCKOUT_TEAM";
      rankStage.mockResolvedValue(
        isTeam
          ? [
              { teamId: "x1", rank: 1, score: 0, tiebreaks: [] },
              { teamId: "x2", rank: 2, score: 0, tiebreaks: [] },
            ]
          : [
              { playerId: "p1", rank: 1, score: 0, tiebreaks: [] },
              { playerId: "p2", rank: 2, score: 0, tiebreaks: [] },
            ],
      );
      isComplete.mockResolvedValue(true);
      vi.mocked(db.player.findMany).mockResolvedValue([
        { id: "p1", name: "Anna" },
        { id: "p2", name: "Bernd" },
      ] as never);
      vi.mocked(db.team.findMany).mockResolvedValue([
        { id: "x1", name: "SC Alpha" },
        { id: "x2", name: "SC Beta" },
      ] as never);

      const result = await loadStageStandings(
        tournament,
        stage({ id: "s1", index: 1, pairingSystem: system }),
      );

      expect(result.variant).toBe("bracket");
      if (result.variant !== "bracket") throw new Error("unreachable");
      expect(result.decided).toBe(true);
      expect(result.tiebreakColumns).toEqual([]);
      expect(result.rows.map((r) => [r.rank, r.name])).toEqual(
        isTeam
          ? [
              [1, "SC Alpha"],
              [2, "SC Beta"],
            ]
          : [
              [1, "Anna"],
              [2, "Bernd"],
            ],
      );
      // A bracket never asks a score calculator anything.
      expect(calculateStandings).not.toHaveBeenCalled();
      expect(calculateTeamStandings).not.toHaveBeenCalled();
    },
  );

  test("mid-bracket the engine's shared ranks are passed through, decided is false", async () => {
    rankStage.mockResolvedValue([
      { playerId: "p1", rank: 3, score: 0, tiebreaks: [] },
      { playerId: "p2", rank: 3, score: 0, tiebreaks: [] },
    ]);
    isComplete.mockResolvedValue(false);
    vi.mocked(db.player.findMany).mockResolvedValue([
      { id: "p1", name: "Anna" },
      { id: "p2", name: "Bernd" },
    ] as never);

    const result = await loadStageStandings(
      tournament,
      stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
    );
    if (result.variant !== "bracket") throw new Error("unreachable");
    expect(result.decided).toBe(false);
    expect(result.rows.map((r) => r.rank)).toEqual([3, 3]);
  });

  test("an unnamed entrant falls back to its id, never to an empty cell", async () => {
    rankStage.mockResolvedValue([{ playerId: "ghost", rank: 1, score: 0, tiebreaks: [] }]);
    const result = await loadStageStandings(
      tournament,
      stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
    );
    if (result.variant !== "bracket") throw new Error("unreachable");
    expect(result.rows[0].name).toBe("ghost");
  });
});

describe("loadStageStandings — metadata", () => {
  test("carries the stage identity every tab strip needs", async () => {
    const result = await loadStageStandings(
      tournament,
      stage({
        id: "sp",
        index: 1,
        name: "Stichkampf",
        status: "COMPLETED",
        isPlayoff: true,
        pairingSystem: "KNOCKOUT",
      }),
    );
    expect(result).toMatchObject({
      stageId: "sp",
      stageIndex: 1,
      stageName: "Stichkampf",
      pairingSystem: "KNOCKOUT",
      stageStatus: "COMPLETED",
      isPlayoff: true,
      kind: "individual",
    });
  });
});
