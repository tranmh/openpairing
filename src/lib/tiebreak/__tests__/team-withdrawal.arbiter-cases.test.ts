import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  teamCreditCutoffsMatter,
  teamMatchCredits,
  teamMatchUnplayed,
  teamUnplayedCreditCutoffs,
  type TeamCreditBoard,
  type TeamCreditMatch,
  type TeamCreditRound,
} from "../withdrawal";
import {
  isScheduledLoadedRound,
  resolveTeamCreditCutoffs,
  toTeamCreditRound,
} from "../withdrawal-cutoffs";
import { buildTeamContext } from "../team-context";
import {
  calculateTeamBuchholz,
  calculateTeamDirectEncounter,
  calculateTeamSonnebornBerger,
} from "../team-tiebreaks";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";
import { db } from "@/lib/db";

/**
 * A withdrawn team as the arbiter sees it (open issues A14; tiebreak/CLAUDE.md):
 * a team appeared in a match when a board of it was played at the board or
 * its player won a board by forfeit against a seated opponent; a board facing
 * an empty seat or a 0-0 match without boards proves nothing; a bye or a match
 * not come to after the cutoff credits neither match nor board points.
 */

vi.mock("@/lib/db", () => ({
  db: { round: { findMany: vi.fn() } },
}));
const mockedDb = vi.mocked(db, { partial: true, deep: true });
beforeEach(() => vi.clearAllMocks());

const b = (result: string, whiteIsHome?: boolean | null, blackPlayerId: string | null = "bp"): TeamCreditBoard => ({
  result,
  blackPlayerId,
  ...(whiteIsHome === undefined ? {} : { whiteIsHome }),
});

const m = (home: string, away: string | null, hs: number, as: number, boards: TeamCreditBoard[]): TeamCreditMatch => ({
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
  boardPairings: boards,
});

describe("teamMatchUnplayed — did the team come to the match", () => {
  it.each([
    // [label, match, homeUnplayed, awayUnplayed]
    ["a bye (no away team)", m("H", null, 4, 0, [b("BYE", true, null), b("BYE", true, null)]), true, null],
    ["a bye stored without boards", m("H", null, 0, 0, []), true, null],
    ["a match played at the board, one draw", m("H", "A", 0.5, 0.5, [b("DRAW", true)]), false, false],
    ["one decisive game decides both appeared", m("H", "A", 1, 0, [b("WHITE_WIN", true), b("NOT_PLAYED", false)]), false, false],
    ["a lost match at the board is still an appearance", m("H", "A", 0, 2, [b("BLACK_WIN", true), b("WHITE_WIN", false)]), false, false],
    [
      "home won every board by forfeit (home sat white on b1, black on b2): home came, away did not",
      m("H", "A", 2, 0, [b("WHITE_WIN_FORFEIT", true), b("BLACK_WIN_FORFEIT", false)]),
      false,
      true,
    ],
    [
      "away won every board by forfeit: away came, home did not",
      m("H", "A", 0, 2, [b("BLACK_WIN_FORFEIT", true), b("WHITE_WIN_FORFEIT", false)]),
      true,
      false,
    ],
    [
      "forfeits each way (b1 home wins, b2 away wins): both came",
      m("H", "A", 1, 1, [b("WHITE_WIN_FORFEIT", true), b("WHITE_WIN_FORFEIT", false)]),
      false,
      false,
    ],
    [
      "a forfeit win with no recorded side (older row) counts as there, for both teams",
      m("H", "A", 1, 0, [b("WHITE_WIN_FORFEIT", null)]),
      false,
      false,
    ],
    ["whiteIsHome absent: same as unknown", m("H", "A", 0, 1, [b("BLACK_WIN_FORFEIT")]), false, false],
    [
      "a forfeit win against an empty seat (board the other side could not staff) proves nothing",
      m("H", "A", 1, 0, [b("WHITE_WIN_FORFEIT", true, null)]),
      true,
      true,
    ],
    ["only double forfeits: neither came", m("H", "A", 0, 0, [b("DOUBLE_FORFEIT", true), b("DOUBLE_FORFEIT", false)]), true, true],
    ["only draws by forfeit: neither came", m("H", "A", 1, 1, [b("DRAW_FORFEIT", true), b("DRAW_FORFEIT", false)]), true, true],
    ["only NOT_PLAYED boards: neither came", m("H", "A", 0, 0, [b("NOT_PLAYED", true), b("NOT_PLAYED", false)]), true, true],
    ["a match stored with a score only (import) counts as played", m("H", "A", 2.5, 1.5, []), false, false],
    ["a 0-4 score only: still a result, both counted as there", m("H", "A", 0, 4, []), false, false],
    ["a 0-0 match without boards: a double no-show", m("H", "A", 0, 0, []), true, true],
  ] as [string, TeamCreditMatch, boolean, boolean | null][])("%s", (_label, match, homeUnplayed, awayUnplayed) => {
    expect(teamMatchUnplayed(match, "H")).toBe(homeUnplayed);
    if (awayUnplayed !== null) expect(teamMatchUnplayed(match, "A")).toBe(awayUnplayed);
  });
});

describe("teamMatchCredits", () => {
  const bye = m("W", null, 2, 0, [b("BYE", true, null)]);
  const forfeitLoss = m("X", "W", 2, 0, [b("WHITE_WIN_FORFEIT", true), b("BLACK_WIN_FORFEIT", false)]);
  const played = m("W", "X", 1, 1, [b("DRAW", true), b("DRAW", false)]);

  it.each([
    ["active team (no cutoff): a bye credits", bye, 9, undefined, true],
    ["withdrawn, bye at the cutoff round", bye, 3, 3, true],
    ["withdrawn, bye after the cutoff", bye, 4, 3, false],
    ["withdrawn, cutoff 0: even a round-1 bye is not credited", bye, 1, 0, false],
    ["withdrawn, match not come to after the cutoff", forfeitLoss, 5, 3, false],
    ["withdrawn, match played at the board after the cutoff still credits", played, 5, 3, true],
  ] as [string, TeamCreditMatch, number, number | undefined, boolean][])("%s", (_l, match, round, cutoff, expected) => {
    expect(teamMatchCredits(match, "W", round, cutoff)).toBe(expected);
  });
});

describe("teamUnplayedCreditCutoffs — small RR_TEAM events by hand", () => {
  const draw2 = (h: string, a: string) => m(h, a, 1, 1, [b("DRAW", true), b("DRAW", false)]);
  const noShowBy = (present: string, absent: string) =>
    m(present, absent, 2, 0, [b("WHITE_WIN_FORFEIT", true), b("BLACK_WIN_FORFEIT", false)]);
  const bye = (t: string) => m(t, null, 2, 0, [b("BYE", true, null), b("BYE", true, null)]);

  it("W plays R1, absent R2 and R3, bye R4 → cutoff 1", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [draw2("W", "A")] },
      { roundNumber: 2, scheduled: true, teamPairings: [noShowBy("B", "W")] },
      { roundNumber: 3, scheduled: true, teamPairings: [noShowBy("C", "W")] },
      { roundNumber: 4, scheduled: true, teamPairings: [bye("W")] },
    ];
    expect(teamUnplayedCreditCutoffs(["W"], rounds).get("W")).toBe(1);
  });

  it("W is home and wins every board by forfeit in R3 (the guests did not come): W appeared → cutoff 3", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [draw2("W", "A")] },
      { roundNumber: 3, scheduled: true, teamPairings: [noShowBy("W", "B")] },
      { roundNumber: 4, scheduled: true, teamPairings: [bye("W")] },
    ];
    expect(teamUnplayedCreditCutoffs(["W"], rounds).get("W")).toBe(3);
  });

  it("W withdrew before round 1: all its rows are no-shows → cutoff 0", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [noShowBy("A", "W")] },
      { roundNumber: 2, scheduled: true, teamPairings: [bye("W")] },
    ];
    expect(teamUnplayedCreditCutoffs(["W"], rounds).get("W")).toBe(0);
  });

  it("SWISS_TEAM (paired one at a time): the last row counts whatever it holds", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, teamPairings: [draw2("W", "A")] },
      { roundNumber: 2, teamPairings: [bye("W")] },
    ];
    expect(teamUnplayedCreditCutoffs(["W"], rounds).get("W")).toBe(2);
  });

  it("the opponent's appearance does not move the withdrawn team's cutoff", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [draw2("W", "A")] },
      { roundNumber: 2, scheduled: true, teamPairings: [noShowBy("A", "W")] },
    ];
    const cut = teamUnplayedCreditCutoffs(["W", "A"], rounds);
    expect(cut.get("W")).toBe(1);
    expect(cut.get("A")).toBe(2);
  });

  it("teamCreditCutoffsMatter: a withdrawn team's scheduled bye matters; its played match or a Swiss bye does not", () => {
    const ids = new Set(["W"]);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }])).toBe(true);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [noShowBy("A", "W")] }])).toBe(true);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [draw2("W", "A")] }])).toBe(false);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, teamPairings: [bye("W")] }])).toBe(false);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [bye("A")] }])).toBe(false);
    expect(teamCreditCutoffsMatter(new Set(), [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }])).toBe(false);
  });
});

describe("isScheduledLoadedRound / toTeamCreditRound — a loaded round", () => {
  const T = { type: "RR_TEAM", rrMode: "standard" };

  it.each([
    ["rows not placed by hand were not read (_count absent): generated", {}, T, true],
    ["no row placed by the generator (_count 0 / 0): made by hand", { _count: { pairings: 0, teamPairings: 0 } }, T, false],
    ["one team match generated: not made by hand", { _count: { pairings: 0, teamPairings: 1 } }, T, true],
    ["one individual pairing generated (count of the other kind)", { _count: { pairings: 2, teamPairings: 0 } }, T, true],
    ["stage system RR_TEAM in a SWISS_TEAM tournament", { stage: { pairingSystem: "RR_TEAM" } }, { type: "SWISS_TEAM", rrMode: null }, true],
    ["stage null in a SWISS_TEAM tournament", { stage: null }, { type: "SWISS_TEAM", rrMode: null }, false],
    ["the round's own system wins over its stage", { pairingSystem: "SWISS_TEAM", stage: { pairingSystem: "RR_TEAM" } }, T, false],
  ] as [string, Record<string, unknown>, { type: string; rrMode: string | null }, boolean][])("%s", (_l, extra, tournament, expected) => {
    expect(isScheduledLoadedRound({ roundNumber: 1, ...extra }, tournament)).toBe(expected);
  });

  it("toTeamCreditRound keeps the round number and the matches as they are", () => {
    const tp = [m("A", "B", 1, 1, [])];
    expect(toTeamCreditRound({ roundNumber: 7, teamPairings: tp }, T)).toEqual({ roundNumber: 7, scheduled: true, teamPairings: tp });
  });
});

describe("resolveTeamCreditCutoffs — when the loader reads every completed round", () => {
  const bye = (t: string) => m(t, null, 2, 0, [b("BYE", true, null)]);
  const T = { type: "RR_TEAM", rrMode: null };

  it("folded rounds are all the rounds: no read, cutoffs from the folded rounds", async () => {
    const folded: TeamCreditRound[] = [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }];
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t", tournament: T, withdrawnIds: new Set(["W"]), folded, foldedIsAll: true });
    expect(cut.get("W")).toBe(0);
    expect(mockedDb.round.findMany).not.toHaveBeenCalled();
  });

  it("a subset whose rows cannot change a total: no read", async () => {
    const folded: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("W", "A", 1, 1, [b("DRAW", true)])] },
    ];
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t", tournament: T, withdrawnIds: new Set(["W"]), folded, foldedIsAll: false });
    expect(cut.get("W")).toBe(1);
    expect(mockedDb.round.findMany).not.toHaveBeenCalled();
  });

  it("standings after round 1 with a scheduled bye: reads every completed round — a later appearance keeps the bye", async () => {
    const folded: TeamCreditRound[] = [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }];
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, pairingSystem: null, wamPhase: null, stage: null, teamPairings: [bye("W")] },
      { roundNumber: 2, pairingSystem: null, wamPhase: null, stage: null, teamPairings: [m("W", "A", 1, 1, [b("DRAW", true)])] },
    ] as never);
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t1", tournament: T, withdrawnIds: new Set(["W"]), folded, foldedIsAll: false });
    expect(cut.get("W")).toBe(2);
    const arg = mockedDb.round.findMany.mock.calls[0][0] as { where: Record<string, unknown>; orderBy: unknown };
    expect(arg.where).toMatchObject({ tournamentId: "t1", status: "COMPLETED" });
    expect(arg.orderBy).toEqual({ roundNumber: "asc" });
  });

  it("a league round robin reads the table's rounds: a decided match of a round still open moves the cutoff (Phase 3 review finding 3)", async () => {
    const folded: TeamCreditRound[] = [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }];
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: null, wamPhase: null, stage: null, teamPairings: [bye("W")] },
      // Round 2 is still open (a postponed match elsewhere); W's match was played.
      { roundNumber: 2, status: "IN_PROGRESS", pairingSystem: null, wamPhase: null, stage: null, teamPairings: [m("W", "A", 1, 1, [b("DRAW", true)])] },
    ] as never);
    const league = { ...T, event: { kind: "LEAGUE_SEASON" } };
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t1", tournament: league, withdrawnIds: new Set(["W"]), folded, foldedIsAll: false });
    expect(cut.get("W")).toBe(2);
    const arg = mockedDb.round.findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where).toMatchObject({ tournamentId: "t1", status: { in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] } });
  });

  it("…but a forfeit-only match of a round still open is no appearance yet (review finding 1)", async () => {
    const folded: TeamCreditRound[] = [{ roundNumber: 1, scheduled: true, teamPairings: [bye("W")] }];
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: null, wamPhase: null, stage: null, teamPairings: [bye("W")] },
      { roundNumber: 2, status: "PAIRED", pairingSystem: null, wamPhase: null, stage: null, teamPairings: [m("W", "A", 1, 0, [b("WHITE_WIN_FORFEIT", true, null)])] },
    ] as never);
    const league = { ...T, event: { kind: "LEAGUE_SEASON" } };
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t1", tournament: league, withdrawnIds: new Set(["W"]), folded, foldedIsAll: false });
    // No later appearance: the round-1 bye of the withdrawn team does not count (as with nothing after it).
    expect(cut.get("W")).toBe(0);
  });

  it("no withdrawn team: no read and an empty map", async () => {
    const folded: TeamCreditRound[] = [{ roundNumber: 1, scheduled: true, teamPairings: [bye("A")] }];
    const cut = await resolveTeamCreditCutoffs({ tournamentId: "t", tournament: T, withdrawnIds: new Set(), folded, foldedIsAll: false });
    expect(cut.size).toBe(0);
    expect(mockedDb.round.findMany).not.toHaveBeenCalled();
  });
});

describe("buildTeamContext — a withdrawn team in a small RR_TEAM, every scoring system", () => {
  // 4 teams + W (5 = odd → a bye per round), 2 boards, pointsForBye 1.
  // R1: W-A 1.5-0.5 (played), B-C 1-1, D bye
  // R2: B-W 2-0 by forfeit (W absent), C-D 2-0, A bye
  // R3: W bye (after withdrawal), A-C 0.5-1.5, B-D 1-1
  const teams: TeamData[] = ["A", "B", "C", "D", "W"].map((id, i) => ({
    id,
    name: id,
    shortName: null,
    startingRank: i + 1,
    averageRating: 0,
    ...(id === "W" ? { withdrawn: true } : {}),
  }));
  const played = (h: string, a: string, hs: number, as: number): TeamRoundData["teamPairings"][number] => ({
    homeTeamId: h,
    awayTeamId: a,
    homeScore: hs,
    awayScore: as,
    boardPairings: [
      { boardNumber: 1, whitePlayerId: "x", blackPlayerId: "y", result: "DRAW", whiteIsHome: true },
    ],
  });
  const byeTp = (h: string): TeamRoundData["teamPairings"][number] => ({
    homeTeamId: h,
    awayTeamId: null,
    homeScore: 2,
    awayScore: 0,
    boardPairings: [{ boardNumber: 1, whitePlayerId: "x", blackPlayerId: null, result: "BYE" }],
  });
  const rounds: TeamRoundData[] = [
    { roundNumber: 1, scheduled: true, teamPairings: [played("W", "A", 1.5, 0.5), played("B", "C", 1, 1), byeTp("D")] },
    {
      roundNumber: 2,
      scheduled: true,
      teamPairings: [
        {
          homeTeamId: "B",
          awayTeamId: "W",
          homeScore: 2,
          awayScore: 0,
          boardPairings: [
            { boardNumber: 1, whitePlayerId: "b1", blackPlayerId: "w1", result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
            { boardNumber: 2, whitePlayerId: "w2", blackPlayerId: "b2", result: "BLACK_WIN_FORFEIT", whiteIsHome: false },
          ],
        },
        played("C", "D", 2, 0),
        byeTp("A"),
      ],
    },
    { roundNumber: 3, scheduled: true, teamPairings: [byeTp("W"), played("A", "C", 0.5, 1.5), played("B", "D", 1, 1)] },
  ];
  const settings = (pairingsAccordingTo: TeamTournamentSettings["pairingsAccordingTo"], matchPointsForBye: number): TeamTournamentSettings => ({
    pairingsAccordingTo,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye,
    boardCount: 2,
  });

  it("2-1-0, bye = 2 MP: W keeps only R1 (2 MP, 1.5 BP); the R3 bye credits nothing", () => {
    const ctx = buildTeamContext(teams, rounds, settings("MATCH_POINTS_2_1_0", 2));
    expect(ctx.teamMatchPoints.get("W")).toBe(2);
    expect(ctx.teamGamePoints.get("W")).toBe(1.5);
  });

  it("2-1-0: the active teams' totals (A 0+2+0, B 1+2+1, C 1+2+2, D 2+0+1)", () => {
    const ctx = buildTeamContext(teams, rounds, settings("MATCH_POINTS_2_1_0", 2));
    expect(Object.fromEntries(["A", "B", "C", "D"].map((t) => [t, ctx.teamMatchPoints.get(t)]))).toEqual({ A: 2, B: 4, C: 5, D: 3 });
    expect(Object.fromEntries(["A", "B", "C", "D"].map((t) => [t, ctx.teamGamePoints.get(t)]))).toEqual({ A: 3, B: 4, C: 4.5, D: 3 });
  });

  it("3-1-0, bye = 3 MP: W 3 MP; B keeps its forfeit win (1 + 3 + 1 = 5)", () => {
    const ctx = buildTeamContext(teams, rounds, settings("GAME_POINTS_3_1_0", 3));
    expect(ctx.teamMatchPoints.get("W")).toBe(3);
    expect(ctx.teamMatchPoints.get("B")).toBe(5);
    expect(ctx.teamMatchPoints.get("D")).toBe(3 + 0 + 1);
  });

  it("1-½-0 (match points = board points), bye = 2: W keeps 1.5, not the bye's 2", () => {
    const ctx = buildTeamContext(teams, rounds, settings("GAME_POINTS_1_HALF_0", 2));
    expect(ctx.teamMatchPoints.get("W")).toBe(1.5);
    expect(ctx.teamGamePoints.get("W")).toBe(1.5);
    expect(ctx.teamMatchPoints.get("B")).toBe(1 + 2 + 1);
  });

  it("the same W reinstated (active): it keeps the R3 bye too (4 MP, 3.5 BP)", () => {
    const active = teams.map((t) => ({ ...t, withdrawn: false }));
    const ctx = buildTeamContext(active, rounds, settings("MATCH_POINTS_2_1_0", 2));
    expect(ctx.teamMatchPoints.get("W")).toBe(4);
    expect(ctx.teamGamePoints.get("W")).toBe(3.5);
  });

  it("A's Buchholz reads W's credited match points (W 2 + B 4 ... A met W, C)", () => {
    const ctx = buildTeamContext(teams, rounds, settings("MATCH_POINTS_2_1_0", 2));
    // A: opponents W (2) and C (5); the R2 bye is skipped by team Buchholz.
    expect(calculateTeamBuchholz(ctx, "A")).toBe(7);
    // B: opponents C (5), W (2), D (3).
    expect(calculateTeamBuchholz(ctx, "B")).toBe(10);
  });

  it("W's Sonneborn-Berger: beat A (2), lost to B by forfeit (a match in a schedule, 0), R3 round-robin bye adds nothing → 2", () => {
    // C.07 art. 15.2: pre-determined pairings — the forfeit is a match, the bye of the odd field no round.
    const ctx = buildTeamContext(teams, rounds, settings("MATCH_POINTS_2_1_0", 2));
    expect(calculateTeamSonnebornBerger(ctx, "W")).toBe(2);
  });

  it("an explicit cutoff map wins over the one derived from the folded rounds", () => {
    // Folded = R3 only (standings for a stage); the full table says W appeared in R1 → cutoff 1.
    const ctx = buildTeamContext(teams, [rounds[2]], settings("MATCH_POINTS_2_1_0", 2), new Map([["W", 1]]));
    expect(ctx.teamMatchPoints.get("W")).toBe(0);
    const ctxLate = buildTeamContext(teams, [rounds[2]], settings("MATCH_POINTS_2_1_0", 2), new Map([["W", 3]]));
    expect(ctxLate.teamMatchPoints.get("W")).toBe(2);
  });

  it("the same schedule paired one at a time (manual mode): W keeps its R3 bye", () => {
    const manual = rounds.map((r) => ({ ...r, scheduled: false }));
    const ctx = buildTeamContext(teams, manual, settings("MATCH_POINTS_2_1_0", 2));
    expect(ctx.teamMatchPoints.get("W")).toBe(4);
  });
});

describe("team direct encounter — a withdrawn team's match not come to after its cutoff", () => {
  // RR_TEAM, 3 teams, 2 boards. W withdraws after round 1.
  // R1: W-B 1.5-0.5 (played), A bye.
  // R2: W-A, neither came: the schedule wrote W's board 1 and A's board 2 as
  //     forfeit wins against empty seats (1-1). W's cutoff is round 1, so the
  //     standings credit W nothing for R2; A (active) keeps its 1 MP.
  const teams = (wWithdrawn: boolean): TeamData[] =>
    ["W", "A", "B"].map((id, i) => ({
      id,
      name: id,
      shortName: null,
      startingRank: i + 1,
      averageRating: 0,
      ...(id === "W" && wWithdrawn ? { withdrawn: true } : {}),
    }));
  const rounds: TeamRoundData[] = [
    {
      roundNumber: 1,
      scheduled: true,
      teamPairings: [
        {
          homeTeamId: "W",
          awayTeamId: "B",
          homeScore: 1.5,
          awayScore: 0.5,
          boardPairings: [
            { boardNumber: 1, whitePlayerId: "w1", blackPlayerId: "b1", result: "WHITE_WIN", whiteIsHome: true },
            { boardNumber: 2, whitePlayerId: "b2", blackPlayerId: "w2", result: "DRAW", whiteIsHome: false },
          ],
        },
        {
          homeTeamId: "A",
          awayTeamId: null,
          homeScore: 2,
          awayScore: 0,
          boardPairings: [{ boardNumber: 1, whitePlayerId: "a1", blackPlayerId: null, result: "BYE" }],
        },
      ],
    },
    {
      roundNumber: 2,
      scheduled: true,
      teamPairings: [
        {
          homeTeamId: "W",
          awayTeamId: "A",
          homeScore: 1,
          awayScore: 1,
          boardPairings: [
            { boardNumber: 1, whitePlayerId: "w1", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
            { boardNumber: 2, whitePlayerId: "a2", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: false },
          ],
        },
      ],
    },
  ];
  const settings: TeamTournamentSettings = {
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 2,
  };

  it("the standings credit W nothing for R2 and A its 1 MP", () => {
    const ctx = buildTeamContext(teams(true), rounds, settings);
    expect(ctx.teamMatchPoints.get("W")).toBe(2);
    expect(ctx.teamMatchPoints.get("A")).toBe(2 + 1);
  });

  it("direct encounter reads the same credits: W 0 MP, A 1 MP from R2 → A ranked ahead", () => {
    const ctx = buildTeamContext(teams(true), rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "A", { groupTeamIds: ["W", "A"] })).toBe(1);
    expect(calculateTeamDirectEncounter(ctx, "W", { groupTeamIds: ["W", "A"] })).toBe(0);
  });

  it("the same W not withdrawn: 1 : 1 MP and 1 : 1 boards, nobody ranked ahead", () => {
    const ctx = buildTeamContext(teams(false), rounds, settings);
    expect(calculateTeamDirectEncounter(ctx, "A", { groupTeamIds: ["W", "A"] })).toBe(0);
    expect(calculateTeamDirectEncounter(ctx, "W", { groupTeamIds: ["W", "A"] })).toBe(0);
  });
});
