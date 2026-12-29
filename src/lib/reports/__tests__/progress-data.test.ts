import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import { loadProgressTable, loadTeamProgressTable } from "../progress-data";

// The league regulation option (struck matches) is off in these fixtures.
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

function makePlayer(id: string, startingRank: number, o: { active?: boolean; pointsAdd?: number | null } = {}) {
  return {
    id,
    name: `Player ${startingRank}`,
    active: o.active ?? true,
    ratingNational: 2100 - startingRank * 50,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
    rankCorrection: null,
    pointsAdd: o.pointsAdd ?? null,
    dwzIndex: null,
    kFactor: null,
    birthDate: null,
  };
}

const p = (w: string, b: string | null, result: GameResult) => ({
  whitePlayerId: w,
  blackPlayerId: b,
  result,
});

function setup(pairingsAccordingTo: PairingsAccordingTo) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 4,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.player.findMany.mockResolvedValue([
    makePlayer("p1", 1, { pointsAdd: 1 }),
    makePlayer("p2", 2),
    makePlayer("p3", 3, { active: false }),
    makePlayer("p4", 4),
    makePlayer("p5", 5),
  ] as unknown as never[]);
  mockedDb.round.findMany.mockResolvedValue([
    { roundNumber: 1, pairings: [p("p1", "p2", "WHITE_WIN"), p("p3", "p4", "DRAW"), p("p5", null, "BYE")] },
    { roundNumber: 2, pairings: [p("p2", "p3", "WHITE_WIN_FORFEIT"), p("p4", "p1", "DRAW"), p("p5", null, "HALF_POINT_BYE")] },
    { roundNumber: 3, pairings: [p("p1", "p5", "BLACK_WIN"), p("p3", null, "BYE"), p("p2", "p4", "DOUBLE_FORFEIT")] },
  ] as unknown as never[]);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([]);
}

describe("loadProgressTable", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each<PairingsAccordingTo>(["GAME_POINTS_1_HALF_0", "MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0"])(
    "final cumulative equals calculateStandings' score for every row (%s)",
    async (system) => {
      setup(system);
      const table = await loadProgressTable("t1");
      expect(table.rows).toHaveLength(5);
      expect(table.roundNumbers).toEqual([1, 2, 3]);
      for (const row of table.rows) {
        expect(row.cells[row.cells.length - 1].cumulative).toBe(row.score);
      }
      // Rows follow the standings order.
      expect(table.rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5]);
    },
  );

  it("applies the same round filter as the standings (upToRound + stage)", async () => {
    setup("GAME_POINTS_1_HALF_0");
    await loadProgressTable("t1", { upToRound: 2, scope: { stageId: "s1" } });
    const calls = mockedDb.round.findMany.mock.calls.map((c) => c[0]?.where);
    for (const where of calls) {
      expect(where).toMatchObject({
        tournamentId: "t1",
        status: "COMPLETED",
        roundNumber: { lte: 2 },
        stageId: "s1",
      });
    }
  });
});

describe("loadTeamProgressTable", () => {
  beforeEach(() => vi.clearAllMocks());

  it("final cumulative match + game points equal calculateTeamStandings", async () => {
    setup("MATCH_POINTS_2_1_0");
    mockedDb.team.findMany.mockResolvedValue([
      { id: "a", name: "A", shortName: null, startingRank: 1, members: [] },
      { id: "b", name: "B", shortName: null, startingRank: 2, members: [] },
      { id: "c", name: "C", shortName: null, startingRank: 3, members: [] },
    ] as unknown as never[]);
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        teamPairings: [
          { homeTeamId: "a", awayTeamId: "b", homeScore: 3, awayScore: 1, boardPairings: [] },
          { homeTeamId: "c", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        teamPairings: [
          { homeTeamId: "b", awayTeamId: "c", homeScore: 2, awayScore: 2, boardPairings: [] },
          { homeTeamId: "a", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
        ],
      },
    ] as unknown as never[]);

    const table = await loadTeamProgressTable("t1");
    expect(table.rows).toHaveLength(3);
    for (const row of table.rows) {
      const last = row.cells[row.cells.length - 1];
      expect(last.cumulativeMatchPoints).toBe(row.matchPoints);
      expect(last.cumulativeGamePoints).toBe(row.gamePoints);
    }
  });
});

describe("loadProgressTable — a withdrawn player in a round robin paired one at a time (open issues A18)", () => {
  beforeEach(() => vi.clearAllMocks());

  function arrange(rrMode: string) {
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "ROUND_ROBIN",
      rrMode,
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      dateFrom: new Date("2026-01-01"),
      unratedHandling: "ESTIMATE_REQUIRED",
      unratedDefaultRating: null,
    } as never);
    mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
    mockedDb.player.findMany.mockResolvedValue([
      makePlayer("a", 1),
      makePlayer("b", 2),
      makePlayer("w", 3, { active: false }),
    ] as unknown as never[]);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, pairingSystem: "ROUND_ROBIN", pairings: [p("w", "a", "DRAW"), p("b", null, "BYE")] },
      { roundNumber: 2, pairingSystem: "ROUND_ROBIN", pairings: [p("a", "b", "WHITE_WIN"), p("w", null, "BYE")] },
    ] as unknown as never[]);
  }

  it("standard: the bye after w's last game credits nothing, in the cells as in the standings", async () => {
    arrange("standard");
    const w = (await loadProgressTable("t1")).rows.find((r) => r.playerId === "w")!;
    expect(w.score).toBe(0.5);
    expect(w.cells.map((c) => c.cumulative)).toEqual([0.5, 0.5]);
  });

  it("manual: the bye counts, in the cells as in the standings; both reads take rrMode", async () => {
    arrange("manual");
    const w = (await loadProgressTable("t1")).rows.find((r) => r.playerId === "w")!;
    expect(w.score).toBe(1.5);
    expect(w.cells.map((c) => c.cumulative)).toEqual([0.5, 1.5]);
    const selects = mockedDb.tournament.findUnique.mock.calls.map(([args]) => (args as { select: object }).select);
    expect(selects).toHaveLength(2);
    for (const select of selects) expect(select).toMatchObject({ rrMode: true });
  });
});

describe("loadTeamProgressTable — a withdrawn team in a team round robin (open issues A14)", () => {
  beforeEach(() => vi.clearAllMocks());

  function arrange(rrMode: string) {
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      rrMode,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 2,
    } as never);
    mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
    mockedDb.team.findMany.mockResolvedValue([
      { id: "a", name: "A", shortName: null, startingRank: 1, active: true, members: [] },
      { id: "c", name: "C", shortName: null, startingRank: 2, active: true, members: [] },
      { id: "w", name: "W", shortName: null, startingRank: 3, active: false, members: [] },
    ] as unknown as never[]);
    const bd = (results: GameResult[]) =>
      results.map((result, i) => ({ boardNumber: i + 1, whitePlayerId: `w${i}`, blackPlayerId: `b${i}`, result, whiteIsHome: true }));
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "RR_TEAM",
        teamPairings: [
          { homeTeamId: "w", awayTeamId: "c", homeScore: 2, awayScore: 0, boardPairings: bd(["WHITE_WIN", "WHITE_WIN"]) },
          { homeTeamId: "a", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
        ],
      },
      {
        roundNumber: 2,
        pairingSystem: "RR_TEAM",
        teamPairings: [
          { homeTeamId: "w", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
          { homeTeamId: "a", awayTeamId: "c", homeScore: 1, awayScore: 1, boardPairings: bd(["DRAW", "DRAW"]) },
        ],
      },
    ] as unknown as never[]);
  }

  it("the bye after the withdrawal credits nothing, in the cells as in the standings", async () => {
    arrange("standard");
    const table = await loadTeamProgressTable("t1");
    const w = table.rows.find((r) => r.teamId === "w")!;
    expect(w).toMatchObject({ matchPoints: 2, gamePoints: 2 });
    expect(w.cells.map((c) => c.cumulativeMatchPoints)).toEqual([2, 2]);
    expect(w.cells.map((c) => c.cumulativeGamePoints)).toEqual([2, 2]);
  });

  it("rrMode manual (rounds paired one at a time, A18): the bye counts, in the cells as in the standings", async () => {
    arrange("manual");
    const table = await loadTeamProgressTable("t1");
    const w = table.rows.find((r) => r.teamId === "w")!;
    expect(w).toMatchObject({ matchPoints: 4, gamePoints: 4 });
    expect(w.cells.map((c) => c.cumulativeMatchPoints)).toEqual([2, 4]);
    expect(w.cells.map((c) => c.cumulativeGamePoints)).toEqual([2, 4]);
    // Both reads of the tournament (standings, progress) take its rrMode.
    const selects = mockedDb.tournament.findUnique.mock.calls.map(([args]) => (args as { select: object }).select);
    expect(selects).toHaveLength(2);
    for (const select of selects) expect(select).toMatchObject({ rrMode: true });
  });
});

/**
 * Review finding 4: a table "after round N" and a stage's table take the
 * cut-off over every completed round. The mock answers the folded queries
 * (with `roundNumber` / `stageId`) and the all-rounds read by their `where`,
 * so a wrong `where` in the all-rounds read fails.
 */
describe("loadTeamProgressTable — a withdrawn team, folded tables", () => {
  beforeEach(() => vi.clearAllMocks());

  const bd = (results: GameResult[]) =>
    results.map((result, i) => ({ boardNumber: i + 1, whitePlayerId: `w${i}`, blackPlayerId: `b${i}`, result, whiteIsHome: i % 2 === 0 }));
  const teamBye = (id: string) => ({ homeTeamId: id, awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] });

  function arrange(all: { roundNumber: number; stageId: string }[]) {
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 2,
    } as never);
    mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
    mockedDb.team.findMany.mockResolvedValue([
      { id: "a", name: "A", shortName: null, startingRank: 1, active: true, members: [] },
      { id: "b", name: "B", shortName: null, startingRank: 2, active: true, members: [] },
      { id: "w", name: "W", shortName: null, startingRank: 3, active: false, members: [] },
    ] as unknown as never[]);
    mockedDb.round.findMany.mockImplementation(((args: { where: { stageId?: string; roundNumber?: { lte: number } } }) =>
      Promise.resolve(
        all.filter(
          (r) =>
            (args.where.stageId === undefined || r.stageId === args.where.stageId) &&
            (args.where.roundNumber === undefined || r.roundNumber <= args.where.roundNumber.lte),
        ),
      )) as never);
  }

  // W holds the round-1 bye, plays round 2, does not come to round 3.
  const rounds = (stageOf: (n: number) => string) => [
    { roundNumber: 1, pairingSystem: "RR_TEAM", stageId: stageOf(1), teamPairings: [teamBye("w"), { homeTeamId: "a", awayTeamId: "b", homeScore: 2, awayScore: 0, boardPairings: bd(["WHITE_WIN", "BLACK_WIN"]) }] },
    { roundNumber: 2, pairingSystem: "RR_TEAM", stageId: stageOf(2), teamPairings: [{ homeTeamId: "w", awayTeamId: "a", homeScore: 1, awayScore: 1, boardPairings: bd(["DRAW", "DRAW"]) }, teamBye("b")] },
    { roundNumber: 3, pairingSystem: "RR_TEAM", stageId: stageOf(3), teamPairings: [{ homeTeamId: "b", awayTeamId: "w", homeScore: 2, awayScore: 0, boardPairings: bd(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]) }, teamBye("a")] },
  ];

  it("after round 1: the bye before W's round-2 appearance counts, as in the full table", async () => {
    arrange(rounds(() => "s1"));
    const w = (await loadTeamProgressTable("t1", { upToRound: 1 })).rows.find((r) => r.teamId === "w")!;
    expect(w).toMatchObject({ matchPoints: 2, gamePoints: 2 });
    expect(w.cells.map((c) => c.cumulativeMatchPoints)).toEqual([2]);
  });

  it("a stage's table: W's appearance in the next stage keeps the bye of this one", async () => {
    arrange(rounds((n) => (n === 1 ? "s1" : "s2")));
    const w = (await loadTeamProgressTable("t1", { scope: { stageId: "s1" } })).rows.find((r) => r.teamId === "w")!;
    expect(w).toMatchObject({ matchPoints: 2, gamePoints: 2 });
    expect(w.cells.map((c) => c.cumulativeGamePoints)).toEqual([2]);
  });
});
