import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Swiss / Round-Robin stage engine (individual + team). Phase 2 wires
 * `isComplete` (round counting inside the stage) and `rankStage` (delegation to
 * the existing standings calculators, scoped to the stage's last completed
 * round). `generateNextRound` must fail loudly — the rounds route still owns it.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(),
}));

import { getStageEngine } from "@/lib/stages/registry";
import { StageError } from "@/lib/stages/types";
import type { StageContext } from "@/lib/stages/types";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";

interface FakeDb {
  round: {
    count: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
}

function fakeDb(overrides?: {
  completedCount?: number;
  lastCompletedRound?: number | null;
}): FakeDb {
  return {
    round: {
      count: vi.fn().mockResolvedValue(overrides?.completedCount ?? 0),
      findFirst: vi.fn().mockResolvedValue(
        overrides?.lastCompletedRound === null ||
          overrides?.lastCompletedRound === undefined
          ? null
          : { roundNumber: overrides.lastCompletedRound },
      ),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

function ctx(
  opts: {
    stageRounds?: number;
    tournamentRounds?: number;
    stageIndex?: number;
    slots?: Array<{ playerId?: string | null; teamId?: string | null; groupId: string | null }>;
    groups?: Array<{ id: string; index: number; label: string }>;
    db?: FakeDb;
  } = {},
): StageContext {
  return {
    tournament: { id: "t1", rounds: opts.tournamentRounds ?? 7 } as never,
    stage: {
      id: "s1",
      index: opts.stageIndex ?? 0,
      rounds: opts.stageRounds ?? 5,
      status: "ACTIVE",
    } as never,
    slots: (opts.slots ?? []) as never,
    groups: (opts.groups ?? []) as never,
    db: (opts.db ?? fakeDb()) as never,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isComplete — round counting inside the stage", () => {
  test("false while fewer rounds than planned are COMPLETED", async () => {
    const db = fakeDb({ completedCount: 4 });
    expect(
      await getStageEngine("SWISS").isComplete(ctx({ stageRounds: 5, db })),
    ).toBe(false);
    expect(db.round.count).toHaveBeenCalledWith({
      where: { tournamentId: "t1", stageId: "s1", status: "COMPLETED" },
    });
  });

  test("true once the planned rounds are COMPLETED", async () => {
    const db = fakeDb({ completedCount: 5 });
    expect(
      await getStageEngine("SWISS").isComplete(ctx({ stageRounds: 5, db })),
    ).toBe(true);
  });

  test("tolerates more completed rounds than planned (KO tiebreak-style extras)", async () => {
    const db = fakeDb({ completedCount: 9 });
    expect(
      await getStageEngine("ROUND_ROBIN").isComplete(ctx({ stageRounds: 5, db })),
    ).toBe(true);
  });

  test("stage.rounds = 0 (backfill/derived) falls back to tournament.rounds", async () => {
    const db = fakeDb({ completedCount: 7 });
    expect(
      await getStageEngine("SWISS").isComplete(
        ctx({ stageRounds: 0, tournamentRounds: 7, db }),
      ),
    ).toBe(true);
    const db2 = fakeDb({ completedCount: 6 });
    expect(
      await getStageEngine("SWISS").isComplete(
        ctx({ stageRounds: 0, tournamentRounds: 7, db: db2 }),
      ),
    ).toBe(false);
  });

  test("nothing planned anywhere → never complete (no divide-by-zero completion)", async () => {
    const db = fakeDb({ completedCount: 3 });
    expect(
      await getStageEngine("SWISS").isComplete(
        ctx({ stageRounds: 0, tournamentRounds: 0, db }),
      ),
    ).toBe(false);
    expect(db.round.count).not.toHaveBeenCalled();
  });

  test("team systems use the same rule", async () => {
    const db = fakeDb({ completedCount: 5 });
    expect(
      await getStageEngine("SWISS_TEAM").isComplete(ctx({ stageRounds: 5, db })),
    ).toBe(true);
    expect(
      await getStageEngine("RR_TEAM").isComplete(ctx({ stageRounds: 6, db })),
    ).toBe(false);
  });
});

describe("rankStage — individual", () => {
  test("delegates to calculateStandings scoped to the stage's last round", async () => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [
        {
          rank: 1,
          playerId: "p1",
          score: 4.5,
          tiebreaks: [{ type: "BUCHHOLZ", value: 12 }],
        },
        { rank: 2, playerId: "p2", score: 4, tiebreaks: [] },
      ],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);

    const db = fakeDb({ lastCompletedRound: 5 });
    const ranking = await getStageEngine("SWISS").rankStage(
      ctx({
        db,
        slots: [{ playerId: "p1", groupId: "g1" }, { playerId: "p2", groupId: "g2" }],
      }),
    );

    expect(calculateStandings).toHaveBeenCalledWith("t1", 5);
    expect(ranking).toEqual([
      {
        playerId: "p1",
        rank: 1,
        score: 4.5,
        tiebreaks: [{ type: "BUCHHOLZ", value: 12 }],
        group: "g1",
      },
      { playerId: "p2", rank: 2, score: 4, tiebreaks: [], group: "g2" },
    ]);
    expect(db.round.findFirst).toHaveBeenCalledWith({
      where: { tournamentId: "t1", stageId: "s1", status: "COMPLETED" },
      orderBy: { roundNumber: "desc" },
      select: { roundNumber: true },
    });
  });

  test("no completed round yet → upToRound undefined (whole-stage default)", async () => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);
    await getStageEngine("SWISS").rankStage(ctx({ db: fakeDb() }));
    expect(calculateStandings).toHaveBeenCalledWith("t1", undefined);
  });

  test("group is null for ungrouped stages (Swiss/KO — the common case)", async () => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [{ rank: 1, playerId: "p1", score: 3, tiebreaks: [] }],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);
    const ranking = await getStageEngine("SWISS").rankStage(
      ctx({ slots: [{ playerId: "p1", groupId: null }] }),
    );
    expect(ranking[0].group).toBeNull();
  });

  test("entrant missing from the roster still ranks (group null, never dropped)", async () => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [{ rank: 1, playerId: "late-entry", score: 3, tiebreaks: [] }],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);
    const ranking = await getStageEngine("SWISS").rankStage(ctx({ slots: [] }));
    expect(ranking).toHaveLength(1);
    expect(ranking[0].group).toBeNull();
  });
});

describe("rankStage — team", () => {
  test("score carries MATCH points and teamId replaces playerId", async () => {
    vi.mocked(calculateTeamStandings).mockResolvedValue({
      rows: [
        {
          rank: 1,
          teamId: "tm1",
          matchPoints: 8,
          gamePoints: 19.5,
          tiebreaks: [{ type: "TEAM_BOARD_POINTS", value: 19.5 }],
        },
      ],
      tiebreakColumns: [],
    } as never);

    const ranking = await getStageEngine("RR_TEAM").rankStage(
      ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots: [{ teamId: "tm1", groupId: "gA" }] }),
    );

    expect(calculateTeamStandings).toHaveBeenCalledWith("t1", 3);
    expect(ranking).toEqual([
      {
        teamId: "tm1",
        rank: 1,
        score: 8,
        tiebreaks: [{ type: "TEAM_BOARD_POINTS", value: 19.5 }],
        group: "gA",
      },
    ]);
    expect(calculateStandings).not.toHaveBeenCalled();
  });

  test("a public view reaches the team table (final review: the hold-back of unapproved captain reports)", async () => {
    vi.mocked(calculateTeamStandings).mockResolvedValue({ rows: [], tiebreakColumns: [] } as never);
    const engine = getStageEngine("RR_TEAM");
    await engine.rankStage({ ...ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots: [{ teamId: "tm1", groupId: null }] }), publicView: true });
    expect(calculateTeamStandings).toHaveBeenLastCalledWith("t1", 3, undefined, { publicView: true });
    await engine.rankStage({
      ...ctx({ db: fakeDb({ lastCompletedRound: 3 }), stageIndex: 1, slots: [{ teamId: "tm1", groupId: null }] }),
      publicView: true,
    });
    expect(vi.mocked(calculateTeamStandings).mock.lastCall?.[3]).toEqual({ publicView: true });
  });

  test("team stages map groups off StageSlot.teamId, not playerId", async () => {
    vi.mocked(calculateTeamStandings).mockResolvedValue({
      rows: [{ rank: 1, teamId: "tm1", matchPoints: 2, gamePoints: 5, tiebreaks: [] }],
      tiebreakColumns: [],
    } as never);
    const ranking = await getStageEngine("SWISS_TEAM").rankStage(
      ctx({ slots: [{ playerId: "tm1", teamId: null, groupId: "wrong" }] }),
    );
    expect(ranking[0].group).toBeNull();
  });
});

describe("rankStage — stage scoping (Phase 4)", () => {
  beforeEach(() => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [{ rank: 1, playerId: "p1", score: 3, tiebreaks: [] }],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);
    vi.mocked(calculateTeamStandings).mockResolvedValue({
      rows: [{ rank: 1, teamId: "tm1", matchPoints: 2, gamePoints: 5, tiebreaks: [] }],
      tiebreakColumns: [],
    } as never);
  });

  test("stage 0 passes NO scope — single-stage behavior is byte-identical", async () => {
    await getStageEngine("SWISS").rankStage(
      ctx({
        stageIndex: 0,
        db: fakeDb({ lastCompletedRound: 5 }),
        slots: [{ playerId: "p1", groupId: null }],
      }),
    );
    expect(calculateStandings).toHaveBeenCalledWith("t1", 5);
  });

  test("stage 1+ scopes rounds to the stage AND the field to its roster", async () => {
    await getStageEngine("SWISS").rankStage(
      ctx({
        stageIndex: 1,
        db: fakeDb({ lastCompletedRound: 8 }),
        slots: [
          { playerId: "p1", groupId: null },
          { playerId: "p2", groupId: null },
        ],
      }),
    );
    expect(calculateStandings).toHaveBeenCalledWith("t1", 8, {
      stageId: "s1",
      entrantIds: ["p1", "p2"],
    });
  });

  test("stage 1+ with an empty roster throws EMPTY_ROSTER instead of ranking the whole field", async () => {
    // A stage past index 0 gets its roster from the transition that feeds it.
    // Zero slots means that never happened (or a reopen dropped them) — falling
    // back to "this stage's rounds, any entrant" ranked the entire tournament
    // field, eliminated players included, and would feed that table to the next
    // cut. Fail loudly.
    await expect(
      getStageEngine("SWISS").rankStage(
        ctx({ stageIndex: 2, db: fakeDb({ lastCompletedRound: 9 }), slots: [] }),
      ),
    ).rejects.toMatchObject({ code: "EMPTY_ROSTER", stageId: "s1" });
    expect(calculateStandings).not.toHaveBeenCalled();
  });

  test("the EMPTY_ROSTER error names the tournament and the stage, in its fields and its message", async () => {
    // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md): the engine
    // passes `tournamentId` to resolveStageScope, which puts it on the error.
    const err = await getStageEngine("SWISS")
      .rankStage(ctx({ stageIndex: 2, db: fakeDb({ lastCompletedRound: 9 }), slots: [] }))
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(StageError);
    expect(err).toMatchObject({ code: "EMPTY_ROSTER", tournamentId: "t1", stageId: "s1" });
    expect((err as StageError).message).toBe(
      "Stage s1 (index 2) has no StageSlot roster — its qualifiers were never materialized (or the close was reverted), so it cannot be ranked",
    );
  });

  test("EMPTY_ROSTER also guards team stages", async () => {
    await expect(
      getStageEngine("SWISS_TEAM").rankStage(
        ctx({ stageIndex: 1, db: fakeDb({ lastCompletedRound: 4 }), slots: [] }),
      ),
    ).rejects.toMatchObject({ code: "EMPTY_ROSTER" });
    expect(calculateTeamStandings).not.toHaveBeenCalled();
  });

  test("team stages scope on team ids", async () => {
    await getStageEngine("SWISS_TEAM").rankStage(
      ctx({
        stageIndex: 1,
        db: fakeDb({ lastCompletedRound: 4 }),
        slots: [{ teamId: "tm1", groupId: null }, { teamId: "tm2", groupId: null }],
      }),
    );
    expect(calculateTeamStandings).toHaveBeenCalledWith("t1", 4, {
      stageId: "s1",
      entrantIds: ["tm1", "tm2"],
    });
  });
});

describe("rankStage — grouped stages (Phase 5)", () => {
  const groups = [
    { id: "gA", index: 0, label: "Gruppe A" },
    { id: "gB", index: 1, label: "Gruppe B" },
  ];
  const slots = [
    { playerId: "a1", groupId: "gA" },
    { playerId: "a2", groupId: "gA" },
    { playerId: "b1", groupId: "gB" },
    { playerId: "b2", groupId: "gB" },
  ];

  /** calculateStandings answers per group, keyed on the scoped entrantIds. */
  function mockPerGroupStandings() {
    vi.mocked(calculateStandings).mockImplementation(
      async (_tid, _upTo, scope) => {
        const ids = scope?.entrantIds ?? [];
        return {
          rows: ids.map((playerId, i) => ({
            rank: i + 1,
            playerId,
            score: ids.length - i,
            tiebreaks: [{ type: "BUCHHOLZ", value: 10 - i }],
          })),
          tiebreakColumns: [],
          ratingPreviewOrder: "DWZ_FIRST",
        } as never;
      },
    );
  }

  test("ranks each group separately, scoped to that group's entrants", async () => {
    mockPerGroupStandings();
    await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots, groups }),
    );

    expect(calculateStandings).toHaveBeenCalledTimes(2);
    expect(calculateStandings).toHaveBeenNthCalledWith(1, "t1", 3, {
      stageId: "s1",
      entrantIds: ["a1", "a2"],
    });
    expect(calculateStandings).toHaveBeenNthCalledWith(2, "t1", 3, {
      stageId: "s1",
      entrantIds: ["b1", "b2"],
    });
  });

  test("every entry carries its group id, index, label and in-group rank", async () => {
    mockPerGroupStandings();
    const ranking = await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots, groups }),
    );

    expect(ranking.map((r) => [r.playerId, r.groupIndex, r.groupLabel, r.rank, r.groupRank])).toEqual([
      ["a1", 0, "Gruppe A", 1, 1],
      ["a2", 0, "Gruppe A", 2, 2],
      ["b1", 1, "Gruppe B", 1, 1],
      ["b2", 1, "Gruppe B", 2, 2],
    ]);
  });

  test("groups are emitted in StageGroup.index order, whatever order they were loaded in", async () => {
    mockPerGroupStandings();
    const ranking = await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({
        db: fakeDb({ lastCompletedRound: 3 }),
        slots,
        groups: [groups[1], groups[0]],
      }),
    );
    expect(ranking.map((r) => r.groupIndex)).toEqual([0, 0, 1, 1]);
  });

  test("a grouped stage is scoped by stageId even at index 0 (its rounds are its own)", async () => {
    mockPerGroupStandings();
    await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({ stageIndex: 0, db: fakeDb({ lastCompletedRound: 3 }), slots, groups }),
    );
    for (const call of vi.mocked(calculateStandings).mock.calls) {
      expect(call[2]).toMatchObject({ stageId: "s1" });
    }
  });

  test("a group with no assigned slots is skipped, not ranked against the whole field", async () => {
    mockPerGroupStandings();
    const ranking = await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({
        db: fakeDb({ lastCompletedRound: 3 }),
        slots: [{ playerId: "a1", groupId: "gA" }],
        groups,
      }),
    );
    expect(calculateStandings).toHaveBeenCalledTimes(1);
    expect(ranking.map((r) => r.playerId)).toEqual(["a1"]);
  });

  test("groups that hold no entrant at all is EMPTY_ROSTER, never a whole-field ranking", async () => {
    mockPerGroupStandings();
    await expect(
      getStageEngine("ROUND_ROBIN").rankStage(
        ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots: [], groups }),
      ),
    ).rejects.toMatchObject({ code: "EMPTY_ROSTER" });
    expect(calculateStandings).not.toHaveBeenCalled();
  });

  test("the grouped EMPTY_ROSTER error names the tournament too", async () => {
    mockPerGroupStandings();
    await expect(
      getStageEngine("ROUND_ROBIN").rankStage(ctx({ db: fakeDb({ lastCompletedRound: 3 }), slots: [], groups })),
    ).rejects.toMatchObject({ code: "EMPTY_ROSTER", tournamentId: "t1", stageId: "s1" });
  });

  test("grouped team stages rank per group off teamId", async () => {
    vi.mocked(calculateTeamStandings).mockImplementation(
      async (_tid, _upTo, scope) => {
        const ids = scope?.entrantIds ?? [];
        return {
          rows: ids.map((teamId, i) => ({
            rank: i + 1,
            teamId,
            matchPoints: ids.length - i,
            gamePoints: 0,
            tiebreaks: [],
          })),
          tiebreakColumns: [],
        } as never;
      },
    );
    const ranking = await getStageEngine("RR_TEAM").rankStage(
      ctx({
        db: fakeDb({ lastCompletedRound: 2 }),
        slots: [
          { teamId: "ta", groupId: "gA" },
          { teamId: "tb", groupId: "gB" },
        ],
        groups,
      }),
    );
    expect(ranking.map((r) => [r.teamId, r.groupIndex, r.rank])).toEqual([
      ["ta", 0, 1],
      ["tb", 1, 1],
    ]);
    expect(calculateTeamStandings).toHaveBeenCalledTimes(2);
  });

  test("an ungrouped stage still takes the single-call path (no behavior drift)", async () => {
    vi.mocked(calculateStandings).mockResolvedValue({
      rows: [{ rank: 1, playerId: "p1", score: 3, tiebreaks: [] }],
      tiebreakColumns: [],
      ratingPreviewOrder: "DWZ_FIRST",
    } as never);
    const ranking = await getStageEngine("ROUND_ROBIN").rankStage(
      ctx({ slots: [{ playerId: "p1", groupId: null }], groups: [] }),
    );
    expect(calculateStandings).toHaveBeenCalledTimes(1);
    expect(ranking[0].groupIndex).toBeUndefined();
  });
});

describe("generateNextRound — deliberately not extracted in Phase 2", () => {
  test.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"] as const)(
    "%s throws StageError NOT_IMPLEMENTED",
    async (system) => {
      await expect(
        getStageEngine(system).generateNextRound(ctx()),
      ).rejects.toBeInstanceOf(StageError);
      await expect(
        getStageEngine(system).generateNextRound(ctx()),
      ).rejects.toMatchObject({ code: "NOT_IMPLEMENTED" });
    },
  );
});
