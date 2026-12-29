import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";

/**
 * calculateTeamStandings and a withdrawn team's byes / unplayed matches (open
 * issues A14, owner's decision 2026-12-13): the team standings follow the
 * individual rule of tiebreak/withdrawal.ts (Altbach FINDING-22). A withdrawn
 * team (`Team.active === false`) keeps every match it was at the board for and
 * every bye before the withdrawal; in a schedule written in one go (RR_TEAM,
 * a team round-robin stage) a bye or a match it did not come to after its last
 * appearance credits it nothing — no match points, no board points. Rounds
 * paired one at a time (SWISS_TEAM, KNOCKOUT_TEAM) never seat a withdrawn
 * team, so every row of theirs dates from before the withdrawal and counts.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

const team = (id: string, startingRank: number, active = true) => ({
  id,
  name: id,
  shortName: null,
  startingRank,
  active,
  members: [],
});

/** Colours alternate: white sits for the home team on odd boards. */
const board = (boardNumber: number, result: GameResult) => ({
  boardNumber,
  whitePlayerId: `w${boardNumber}`,
  blackPlayerId: `b${boardNumber}`,
  result,
  whiteIsHome: boardNumber % 2 === 1,
});

/** A match of two boards; `results` in board order. */
const match = (homeTeamId: string, awayTeamId: string, homeScore: number, awayScore: number, results: GameResult[]) => ({
  homeTeamId,
  awayTeamId,
  homeScore,
  awayScore,
  boardPairings: results.map((r, i) => board(i + 1, r)),
});

/** A team bye as the generators write it (`teamByeMatch`): BYE boards, home score = boards × pointsForBye. */
const bye = (homeTeamId: string) => ({
  homeTeamId,
  awayTeamId: null,
  homeScore: 2,
  awayScore: 0,
  boardPairings: [
    { boardNumber: 1, whitePlayerId: `${homeTeamId}1`, blackPlayerId: null, result: "BYE" as GameResult },
    { boardNumber: 2, whitePlayerId: `${homeTeamId}2`, blackPlayerId: null, result: "BYE" as GameResult },
  ],
});

type Scoring = "MATCH_POINTS_2_1_0" | "GAME_POINTS_1_HALF_0" | "GAME_POINTS_3_1_0";

function setup(type: string, scoring: Scoring, matchPointsForBye: number, tiebreaks: string[] = []) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type,
    pairingsAccordingTo: scoring,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye,
    boardCount: 2,
  } as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    tiebreaks.map((tiebreakType, i) => ({ tiebreakType, priority: i + 1, parameters: null })) as never,
  );
}

/**
 * The issue's scenario: an RR_TEAM of five teams (odd: one bye per round),
 * two boards. W draws C in round 1 and beats A in round 2, then withdraws: it
 * does not come to round 3 (B wins both boards by forfeit) and holds the
 * schedule's bye in round 4. Round 5 is not played yet.
 */
function rrTeamRounds(roundExtra: Record<string, unknown> = { pairingSystem: "RR_TEAM" }) {
  return [
    {
      roundNumber: 1,
      status: "COMPLETED",
      ...roundExtra,
      teamPairings: [match("A", "B", 1.5, 0.5, ["WHITE_WIN", "DRAW"]), match("C", "W", 1, 1, ["DRAW", "DRAW"]), bye("D")],
    },
    {
      roundNumber: 2,
      status: "COMPLETED",
      ...roundExtra,
      teamPairings: [match("W", "A", 2, 0, ["WHITE_WIN", "BLACK_WIN"]), match("B", "D", 1, 1, ["DRAW", "DRAW"]), bye("C")],
    },
    {
      roundNumber: 3,
      status: "COMPLETED",
      ...roundExtra,
      teamPairings: [
        match("B", "W", 2, 0, ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]),
        match("C", "D", 1.5, 0.5, ["WHITE_WIN", "DRAW"]),
        bye("A"),
      ],
    },
    {
      roundNumber: 4,
      status: "COMPLETED",
      ...roundExtra,
      teamPairings: [bye("W"), match("A", "D", 1, 1, ["DRAW", "DRAW"]), match("B", "C", 0.5, 1.5, ["DRAW", "BLACK_WIN"])],
    },
  ];
}

const FIELD = (wActive: boolean) => [team("A", 1), team("B", 2), team("C", 3), team("D", 4), team("W", 5, wActive)];

type Row = Awaited<ReturnType<typeof calculateTeamStandings>>["rows"][number];
const byId = (rows: Row[]) => new Map(rows.map((r) => [r.teamId, r]));
const tb = (row: Row | undefined, type: string) => row?.tiebreaks.find((t) => t.type === type)?.value;

beforeEach(() => vi.clearAllMocks());

describe("RR_TEAM — a team withdrawn after round 2 does not score its scheduled round-4 bye", () => {
  it("match points 2-1-0: W keeps rounds 1-2 (3 MP, 3 BP); the bye credits neither match nor board points", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 3, gamePoints: 3, withdrawn: true });
    // The other teams keep everything, their byes included.
    expect(rows.get("A")).toMatchObject({ matchPoints: 5, gamePoints: 4.5 });
    expect(rows.get("B")).toMatchObject({ matchPoints: 3, gamePoints: 4 });
    expect(rows.get("C")).toMatchObject({ matchPoints: 7, gamePoints: 6 });
    expect(rows.get("D")).toMatchObject({ matchPoints: 4, gamePoints: 4.5 });
  });

  it("board points 1-½-0: W keeps rounds 1-2 (3 MP, 3 BP); the bye's match points and board points are not credited", async () => {
    setup("RR_TEAM", "GAME_POINTS_1_HALF_0", 1);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 3, gamePoints: 3, withdrawn: true });
    expect(rows.get("A")).toMatchObject({ matchPoints: 3.5, gamePoints: 4.5 });
    expect(rows.get("C")).toMatchObject({ matchPoints: 5, gamePoints: 6 });
    expect(rows.get("D")).toMatchObject({ matchPoints: 3.5, gamePoints: 4.5 });
  });

  it("the opponents' Buchholz and Sonneborn-Berger read W's credited match points", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2, ["TEAM_BUCHHOLZ", "TEAM_SONNEBORN_BERGER"]);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    // Buchholz: sum of the opponents' match points (W counts 3, not 5).
    expect(tb(rows.get("A"), "TEAM_BUCHHOLZ")).toBe(3 + 3 + 4); // B, W, D
    expect(tb(rows.get("B"), "TEAM_BUCHHOLZ")).toBe(5 + 4 + 3 + 7); // A, D, W, C
    expect(tb(rows.get("C"), "TEAM_BUCHHOLZ")).toBe(3 + 4 + 3); // W, D, B
    expect(tb(rows.get("D"), "TEAM_BUCHHOLZ")).toBe(3 + 7 + 5); // B, C, A — never met W
    // Sonneborn-Berger: C drew W (½ × 3), B beat W (1 × 3). In a round robin
    // (pre-determined pairings, FIDE C.07 art. 15.2) the bye of the odd field
    // adds nothing, to Sonneborn-Berger as to Buchholz.
    expect(tb(rows.get("C"), "TEAM_SONNEBORN_BERGER")).toBe(1.5 + 4 + 3);
    expect(tb(rows.get("B"), "TEAM_SONNEBORN_BERGER")).toBe(0 + 2 + 3 + 0);
    expect(tb(rows.get("W"), "TEAM_SONNEBORN_BERGER")).toBe(3.5 + 5 + 0);
  });

  it("a team withdrawn and reinstated (active again) keeps every credit, the bye included", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue(FIELD(true) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 5, gamePoints: 5 });
    expect(rows.get("W")?.withdrawn).toBeUndefined();
    // Nothing beyond the folded rounds is read for a field without a withdrawn team.
    expect(mockedDb.round.findMany).toHaveBeenCalledTimes(1);
  });

  it("the round's system decides without a tournament type: a round stamped RR_TEAM is scheduled", async () => {
    setup("", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 3, gamePoints: 3 });
  });

  it("standings after round 1 credit what the full table credits for round 1: a bye before a later appearance counts", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    // W holds the bye in round 1 and plays round 2, then withdraws.
    const all = [
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "RR_TEAM", teamPairings: [bye("W"), match("A", "B", 2, 0, ["WHITE_WIN", "WHITE_WIN"])] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "RR_TEAM", teamPairings: [match("W", "A", 1, 1, ["DRAW", "DRAW"]), bye("B")] },
      { roundNumber: 3, status: "COMPLETED", pairingSystem: "RR_TEAM", teamPairings: [match("B", "W", 2, 0, ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]), bye("A")] },
    ];
    mockedDb.round.findMany.mockImplementation(((args: { where: { roundNumber?: { lte: number } } }) =>
      Promise.resolve(args.where.roundNumber ? all.filter((r) => r.roundNumber <= args.where.roundNumber!.lte) : all)) as never);
    const after1 = byId((await calculateTeamStandings("t1", 1)).rows);
    expect(after1.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 2 });
    const full = byId((await calculateTeamStandings("t1")).rows);
    expect(full.get("W")).toMatchObject({ matchPoints: 3, gamePoints: 3 });
  });
});

describe("a team round-robin stage inside a pipeline", () => {
  /** The folded query (with `stageId` / `roundNumber`) and the all-rounds read answered by their `where`. */
  function answerByWhere(rounds: readonly object[]) {
    const all = rounds as readonly { roundNumber: number; stageId?: string }[];
    mockedDb.round.findMany.mockImplementation(((args: { where: { stageId?: string; roundNumber?: { lte: number } } }) =>
      Promise.resolve(
        all.filter(
          (r) =>
            (args.where.stageId === undefined || r.stageId === args.where.stageId) &&
            (args.where.roundNumber === undefined || r.roundNumber <= args.where.roundNumber.lte),
        ),
      )) as never);
  }

  it("SWISS_TEAM tournament, RR_TEAM stage: the stage's system makes its rounds a schedule", async () => {
    setup("SWISS_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    answerByWhere(rrTeamRounds({ pairingSystem: null, stageId: "s2", stage: { pairingSystem: "RR_TEAM" } }));
    const rows = byId((await calculateTeamStandings("t1", undefined, { stageId: "s2" })).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 3, gamePoints: 3 });
  });

  it("the stage's table reads the cut-off over every completed round: an appearance in a later stage keeps the stage's bye", async () => {
    setup("SWISS_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W", 3, false)] as never);
    const rr = { pairingSystem: "RR_TEAM", stageId: "s2", stage: { pairingSystem: "RR_TEAM" } };
    answerByWhere([
      { roundNumber: 1, status: "COMPLETED", ...rr, teamPairings: [bye("W"), match("A", "B", 1, 1, ["DRAW", "DRAW"])] },
      { roundNumber: 2, status: "COMPLETED", ...rr, teamPairings: [match("B", "W", 2, 0, ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]), bye("A")] },
      // A later Swiss stage: W played (reinstated then, withdrawn again after it).
      {
        roundNumber: 3,
        status: "COMPLETED",
        pairingSystem: "SWISS_TEAM",
        stageId: "s3",
        stage: { pairingSystem: "SWISS_TEAM" },
        teamPairings: [match("W", "A", 1, 1, ["DRAW", "DRAW"])],
      },
    ]);
    const rows = byId((await calculateTeamStandings("t1", undefined, { stageId: "s2" })).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 2 });
  });
});

/** Review finding 4: two withdrawn teams scheduled against each other. */
describe("RR_TEAM — two withdrawn teams meet after both withdrew", () => {
  it("neither came (forfeit draws): neither is credited the match, home or away", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W1", 3, false), team("W2", 4, false)] as never);
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairingSystem: "RR_TEAM",
        teamPairings: [match("W1", "A", 1, 1, ["DRAW", "DRAW"]), match("W2", "B", 1, 1, ["DRAW", "DRAW"])],
      },
      {
        roundNumber: 2,
        status: "COMPLETED",
        pairingSystem: "RR_TEAM",
        teamPairings: [match("W1", "W2", 1, 1, ["DRAW_FORFEIT", "DRAW_FORFEIT"]), match("A", "B", 2, 0, ["WHITE_WIN", "BLACK_WIN"])],
      },
    ] as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W1")).toMatchObject({ matchPoints: 1, gamePoints: 1 });
    expect(rows.get("W2")).toMatchObject({ matchPoints: 1, gamePoints: 1 });
  });
});

/** Review finding 4: the third scoring system. */
describe("RR_TEAM — game points 3-1-0", () => {
  it("the issue's scenario: W keeps rounds 1-2 (1 + 3 MP, 3 BP), not the round-4 bye", async () => {
    setup("RR_TEAM", "GAME_POINTS_3_1_0", 3);
    mockedDb.team.findMany.mockResolvedValue(FIELD(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rrTeamRounds() as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 4, gamePoints: 3 });
    // An active team's bye counts its 3 match points.
    expect(rows.get("D")).toMatchObject({ matchPoints: 3 + 1 + 0 + 1 });
  });
});

describe("rounds paired one at a time: every row of a withdrawn team counts", () => {
  it("SWISS_TEAM: the round-1 bye before the withdrawal stays; the forfeited round 2 scores nothing anyway", async () => {
    setup("SWISS_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W", 3, false)] as never);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "SWISS_TEAM", teamPairings: [match("A", "B", 2, 0, ["WHITE_WIN", "BLACK_WIN"]), bye("W")] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "SWISS_TEAM", teamPairings: [match("W", "A", 0, 2, ["BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT"]), bye("B")] },
      // Round 3: W is not paired any more.
      { roundNumber: 3, status: "COMPLETED", pairingSystem: "SWISS_TEAM", teamPairings: [match("A", "B", 1, 1, ["DRAW", "DRAW"])] },
    ] as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 2, withdrawn: true });
    expect(mockedDb.round.findMany).toHaveBeenCalledTimes(1);
  });

  it("SWISS_TEAM: a bye in a round made by hand after the withdrawal counts, like the individual Swiss rule", async () => {
    setup("SWISS_TEAM", "GAME_POINTS_1_HALF_0", 1);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W", 3, false)] as never);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "SWISS_TEAM", teamPairings: [match("W", "A", 1, 1, ["DRAW", "DRAW"]), bye("B")] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "SWISS_TEAM", teamPairings: [match("A", "B", 1, 1, ["DRAW", "DRAW"]), bye("W")] },
    ] as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 3 });
  });

  it("KNOCKOUT_TEAM: a withdrawn team's bracket bye (no boards) stays", async () => {
    setup("KNOCKOUT_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W", 3, false)] as never);
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairingSystem: "KNOCKOUT_TEAM",
        teamPairings: [
          { homeTeamId: "W", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
          match("A", "B", 2, 0, ["WHITE_WIN", "BLACK_WIN"]),
        ],
      },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "KNOCKOUT_TEAM", teamPairings: [match("A", "W", 2, 0, ["WHITE_WIN", "BLACK_WIN"])] },
    ] as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 2 });
  });
});

/**
 * Review finding 1: a board only one side can staff is written at schedule
 * time as a forfeit win of the present player with no opposing player
 * (`buildMatchBoards`). A withdrawn team's later fixture against a short team
 * therefore holds a forfeit win nobody earned: it is no evidence that the
 * team came.
 */
describe("RR_TEAM — a generated forfeit win on an unstaffed board is not an appearance", () => {
  const seat = (boardNumber: number, result: GameResult, blackPlayerId: string | null = `b${boardNumber}`) => ({
    boardNumber,
    whitePlayerId: `w${boardNumber}`,
    blackPlayerId,
    result,
    whiteIsHome: true,
  });
  const rounds = [
    {
      roundNumber: 1,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      teamPairings: [
        { homeTeamId: "W", awayTeamId: "A", homeScore: 2, awayScore: 2, boardPairings: [1, 2, 3, 4].map((n) => seat(n, "DRAW")) },
        { homeTeamId: "B", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
      ],
    },
    {
      roundNumber: 2,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      teamPairings: [
        { homeTeamId: "W", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
        { homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 2, boardPairings: [1, 2, 3, 4].map((n) => seat(n, "DRAW")) },
      ],
    },
    {
      roundNumber: 3,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      teamPairings: [
        {
          // W did not come: boards 1-3 forfeited to B; board 4 (B has three
          // players) stays as generated, a forfeit win of W's player.
          homeTeamId: "W",
          awayTeamId: "B",
          homeScore: 1,
          awayScore: 3,
          boardPairings: [seat(1, "BLACK_WIN_FORFEIT"), seat(2, "BLACK_WIN_FORFEIT"), seat(3, "BLACK_WIN_FORFEIT"), seat(4, "WHITE_WIN_FORFEIT", null)],
        },
        { homeTeamId: "A", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
      ],
    },
  ];
  const field = [team("A", 1), team("B", 2), team("W", 3, false)];

  it("match points 2-1-0: the cut-off stays at round 1 (W = 1 MP / 2 BP)", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 4,
    } as never);
    mockedDb.team.findMany.mockResolvedValue(field as never);
    mockedDb.round.findMany.mockResolvedValue(rounds as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 1, gamePoints: 2 });
  });

  it("board points 1-½-0: the cut-off stays at round 1 (W = 2 MP / 2 BP)", async () => {
    mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 4,
    } as never);
    mockedDb.team.findMany.mockResolvedValue(field as never);
    mockedDb.round.findMany.mockResolvedValue(rounds as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 2, gamePoints: 2 });
  });
});

/**
 * Review finding 3: `buildMatchBoards` writes no row for a board neither side
 * can staff, so a 0-0 match without board rows is a double no-show, not an
 * appearance.
 */
describe("RR_TEAM — a 0-0 match without boards is no appearance", () => {
  it("W plays R1, has the bye in R2, R3 W-B 0-0 without boards: the R2 bye is not credited", async () => {
    setup("RR_TEAM", "MATCH_POINTS_2_1_0", 2);
    mockedDb.team.findMany.mockResolvedValue([team("A", 1), team("B", 2), team("W", 3, false)] as never);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "RR_TEAM", teamPairings: [match("W", "A", 1, 1, ["DRAW", "DRAW"]), bye("B")] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "RR_TEAM", teamPairings: [bye("W"), match("A", "B", 1, 1, ["DRAW", "DRAW"])] },
      {
        roundNumber: 3,
        status: "COMPLETED",
        pairingSystem: "RR_TEAM",
        teamPairings: [{ homeTeamId: "W", awayTeamId: "B", homeScore: 0, awayScore: 0, boardPairings: [] }, bye("A")],
      },
    ] as never);
    const rows = byId((await calculateTeamStandings("t1")).rows);
    expect(rows.get("W")).toMatchObject({ matchPoints: 1, gamePoints: 1 });
  });
});

/**
 * Open issues A18 (owner's decision 2026-12-13): a round-robin round is part
 * of "a schedule written in one go" only when the round-robin mode in effect
 * is not manual AND the round is not made by hand (some row of it was not
 * placed by hand, `isManual`). Otherwise it is read like a round paired one at
 * a time: every row of a withdrawn team counts. The review's scenario: four
 * boards, W draws A 2-2 in round 1, holds the bye in round 2, then withdraws
 * and does not come to round 3.
 */
describe("RR_TEAM rounds paired one at a time (rrMode manual, rounds made by hand): every row counts", () => {
  const seat = (boardNumber: number, result: GameResult) => ({
    boardNumber,
    whitePlayerId: `w${boardNumber}`,
    blackPlayerId: `b${boardNumber}`,
    result,
    whiteIsHome: true,
  });
  /** `_count`: the round's rows NOT placed by hand (what the loader counts). */
  const generated = { _count: { pairings: 0, teamPairings: 2 } };
  const handMade = { _count: { pairings: 0, teamPairings: 0 } };
  const rounds = (marker: object) => [
    {
      roundNumber: 1,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      ...marker,
      teamPairings: [
        { homeTeamId: "W", awayTeamId: "A", homeScore: 2, awayScore: 2, boardPairings: [1, 2, 3, 4].map((n) => seat(n, "DRAW")) },
        { homeTeamId: "B", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
      ],
    },
    {
      roundNumber: 2,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      ...marker,
      teamPairings: [
        { homeTeamId: "W", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
        { homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 2, boardPairings: [1, 2, 3, 4].map((n) => seat(n, "DRAW")) },
      ],
    },
    {
      roundNumber: 3,
      status: "COMPLETED",
      pairingSystem: "RR_TEAM",
      ...marker,
      teamPairings: [
        {
          homeTeamId: "W",
          awayTeamId: "B",
          homeScore: 0,
          awayScore: 4,
          boardPairings: [1, 2, 3, 4].map((n) => seat(n, "BLACK_WIN_FORFEIT")),
        },
        { homeTeamId: "A", awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] },
      ],
    },
  ];
  const field = (wActive: boolean) => [team("A", 1), team("B", 2), team("W", 3, wActive)];
  function setupMode(rrMode: string, scoring: Scoring = "MATCH_POINTS_2_1_0") {
    mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      rrMode,
      pairingsAccordingTo: scoring,
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 4,
    } as never);
  }
  async function wRow(rrMode: string, marker: object, wActive = false, scoring: Scoring = "MATCH_POINTS_2_1_0") {
    setupMode(rrMode, scoring);
    mockedDb.team.findMany.mockResolvedValue(field(wActive) as never);
    mockedDb.round.findMany.mockResolvedValue(rounds(marker) as never);
    return byId((await calculateTeamStandings("t1")).rows).get("W");
  }

  it("rrMode manual (rounds pre-filled, not made by hand): W keeps the round-2 bye — 3 MP / 6 BP", async () => {
    expect(await wRow("manual", generated)).toMatchObject({ matchPoints: 3, gamePoints: 6, withdrawn: true });
  });

  it("rrMode manual, board points 1-½-0: W scores what it would score active", async () => {
    const active = await wRow("manual", generated, true, "GAME_POINTS_1_HALF_0");
    const withdrawn = await wRow("manual", generated, false, "GAME_POINTS_1_HALF_0");
    expect(withdrawn).toMatchObject({ matchPoints: active?.matchPoints, gamePoints: active?.gamePoints });
    expect(withdrawn?.gamePoints).toBe(6);
  });

  it("rrMode standard, every round made by hand: W keeps the round-2 bye — 3 MP / 6 BP", async () => {
    expect(await wRow("standard", handMade)).toMatchObject({ matchPoints: 3, gamePoints: 6 });
  });

  it("guard — rrMode standard, generated schedule: the round-2 bye after W's last appearance is cut (1 MP / 2 BP)", async () => {
    expect(await wRow("standard", generated)).toMatchObject({ matchPoints: 1, gamePoints: 2 });
  });

  it("guard — rrMode absent (older rows): read as standard, the bye is cut", async () => {
    setupMode("standard");
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 4,
    } as never);
    mockedDb.team.findMany.mockResolvedValue(field(false) as never);
    mockedDb.round.findMany.mockResolvedValue(rounds(generated) as never);
    const w = byId((await calculateTeamStandings("t1")).rows).get("W");
    expect(w).toMatchObject({ matchPoints: 1, gamePoints: 2 });
  });

  it("the loader counts each round's rows not placed by hand", async () => {
    await wRow("standard", generated);
    const args = mockedDb.round.findMany.mock.calls[0]![0] as { include: Record<string, unknown> };
    expect(args.include._count).toEqual({
      select: { pairings: { where: { isManual: false } }, teamPairings: { where: { isManual: false } } },
    });
    expect(mockedDb.tournament.findUnique.mock.calls[0]![0]).toMatchObject({ select: { rrMode: true } });
  });
});
