import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { calculateTeamStandings } from "../team-calculator";
import { decidingBorders, forfeitDeductibleBoardPoints, penaltiesInEffect } from "../league-options";
import { forfeitDeductions } from "../team-ranking";
import { miniTableValues } from "../direct-encounter-rank";
import type { TeamStandingsRow } from "../team-types";
import type { TeamCreditMatch } from "../withdrawal";

/**
 * The league regulation options of a division's table (docs/plans/team-leagues.md,
 * Phase 2b): point deductions (P5), withdrawn teams last (P6), the SVW WTO
 * § 15 (6) deduction (P8 / F4), the mini-table of the tied teams (P13) and the
 * per-division scoring (match points per outcome, the Bundesliga's half the
 * boards).
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn(), count: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    stage: { findUnique: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

/** A match with board rows: each board a played game ("1-0" etc.) or a forfeit to one side. */
function match(
  home: string,
  away: string,
  boards: ("1" | "0" | "=" | "+" | "-")[],
): TeamCreditMatch & { boardPairings: { result: string; blackPlayerId: string | null; whiteIsHome: boolean }[] } {
  const result = { "1": "WHITE_WIN", "0": "BLACK_WIN", "=": "DRAW", "+": "WHITE_WIN_FORFEIT", "-": "BLACK_WIN_FORFEIT" } as const;
  const points = { "1": [1, 0], "0": [0, 1], "=": [0.5, 0.5], "+": [1, 0], "-": [0, 1] } as const;
  const homeScore = boards.reduce((s, b) => s + points[b][0], 0);
  const awayScore = boards.reduce((s, b) => s + points[b][1], 0);
  return {
    homeTeamId: home,
    awayTeamId: away,
    homeScore,
    awayScore,
    // White is the home team on every board; the opponent's seat is filled.
    boardPairings: boards.map((b) => ({ result: result[b], blackPlayerId: "p", whiteIsHome: true })),
  };
}

function team(id: string, startingRank: number, active = true, withdrawnAfterRound: number | null = null) {
  return { id, name: id.toUpperCase(), shortName: null, startingRank, members: [], active, withdrawnAfterRound };
}

function setup(args: {
  teams: ReturnType<typeof team>[];
  rounds: ReturnType<typeof match>[][];
  settings?: Record<string, unknown>;
  penalties?: { teamId: string; matchPoints: number; boardPoints: number; fromRound: number | null }[];
  tiebreaks?: { tiebreakType: string; parameters?: unknown }[];
}) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type: "RR_TEAM",
    rrMode: "standard",
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 0,
    boardCount: 4,
    rounds: args.rounds.length,
    leagueStrikeWithdrawnPercent: null,
    promotionSlots: 1,
    relegationSlots: 1,
    teamPenalties: args.penalties ?? [],
    ...args.settings,
  } as never);
  mockedDb.team.findMany.mockResolvedValue(args.teams as never);
  mockedDb.round.findMany.mockResolvedValue(
    args.rounds.map((teamPairings, i) => ({ id: `r${i + 1}`, roundNumber: i + 1, status: "COMPLETED", stageId: null, teamPairings })) as never,
  );
  mockedDb.round.count.mockImplementation((async (q: { where: { status: unknown } }) =>
    typeof q.where.status === "string" ? args.rounds.length : 0) as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    (args.tiebreaks ?? [{ tiebreakType: "TEAM_GAME_POINTS" }]).map((tb, i) => ({ id: `tb${i}`, priority: i + 1, parameters: {}, ...tb })) as never,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("pure parts", () => {
  it("penaltiesInEffect: every deduction for the current table; from its round on for an earlier one", () => {
    const stored = [
      { teamId: "a", matchPoints: 2, boardPoints: 0, fromRound: null },
      { teamId: "b", matchPoints: 1, boardPoints: 1, fromRound: 3 },
    ];
    expect(penaltiesInEffect(stored, undefined).map((p) => p.teamId)).toEqual(["a", "b"]);
    expect(penaltiesInEffect(stored, 2).map((p) => p.teamId)).toEqual(["a"]);
    expect(penaltiesInEffect(stored, 3).map((p) => p.teamId)).toEqual(["a", "b"]);
  });

  it("forfeitDeductibleBoardPoints: a forfeit win above boards / 2 + ½ (SVW § 15 (6) / (7)); played matches and lost forfeits count nothing", () => {
    const rounds = [
      // 4 boards: a wins 4:0 because b did not come → 4 − 2.5 = 1.5 deductible.
      { teamPairings: [match("a", "b", ["+", "+", "+", "+"])] },
      // played 4:0 → nothing; d's lost forfeit → nothing for d.
      { teamPairings: [match("a", "c", ["1", "1", "1", "1"]), match("d", "e", ["-", "-", "-", "-"])] },
    ];
    expect(forfeitDeductibleBoardPoints(rounds, 4)).toEqual(new Map([["a", 1.5], ["e", 1.5]]));
    // 8 boards: up to 3.5 from an 8:0.
    expect(forfeitDeductibleBoardPoints([{ teamPairings: [match("a", "b", Array(8).fill("+"))] }], 8)).toEqual(new Map([["a", 3.5]]));
  });

  describe("§ 15 (6) and the official score (league WTO port, phase 4)", () => {
    /** A match the director scored n:0 for the home team through the official score; `played` = the boards as played. */
    function sanctioned(home: string, away: string, played: (["1" | "0" | "=", boolean] | null)[]): TeamCreditMatch {
      const result = { "1": "WHITE_WIN", "0": "BLACK_WIN", "=": "DRAW" } as const;
      return {
        homeTeamId: home,
        awayTeamId: away,
        homeScore: played.length,
        awayScore: 0,
        // Every board an official forfeit win for the home side (white = home);
        // a null entry: the away side left the board empty (no opposing player).
        boardPairings: played.map((b) =>
          b === null
            ? { result: "WHITE_WIN_FORFEIT", blackPlayerId: null, whiteIsHome: true }
            : { result: "WHITE_WIN_FORFEIT", playedResult: result[b[0]], blackPlayerId: "p", whiteIsHome: true },
        ),
      };
    }

    it("§ 15 (3) S. 1 sanction (fewer than half the boards): counted as Nichtantreten, floor the smallest win", () => {
      // 8 boards; the away side came with one player who drew on board 1; the rest were empty.
      const m = sanctioned("a", "b", [["=", true], null, null, null, null, null, null, null]);
      expect(forfeitDeductibleBoardPoints([{ teamPairings: [m] }], 8)).toEqual(new Map([["a", 3.5]]));
    });

    it("§ 15 (4) sanction (an ineligible player): counted, the board points won at the board are kept", () => {
      // 8 boards all played, a won 6:2 at the board; the director's official 8:0.
      const boards: ["1" | "0" | "=", boolean][] = [["1", true], ["1", true], ["1", true], ["1", true], ["1", true], ["1", true], ["0", true], ["0", true]];
      expect(forfeitDeductibleBoardPoints([{ teamPairings: [sanctioned("a", "b", boards)] }], 8)).toEqual(new Map([["a", 2]]));
      // Won 3:5 at the board: the smallest win (4½) is the floor.
      const lost: ["1" | "0" | "=", boolean][] = [["1", true], ["1", true], ["1", true], ["0", true], ["0", true], ["0", true], ["0", true], ["0", true]];
      expect(forfeitDeductibleBoardPoints([{ teamPairings: [sanctioned("a", "b", lost)] }], 8)).toEqual(new Map([["a", 3.5]]));
    });

    it("an 8:0 over the board is no forfeit win: nothing deducted", () => {
      expect(forfeitDeductibleBoardPoints([{ teamPairings: [match("a", "b", Array(8).fill("1"))] }], 8)).toEqual(new Map());
    });
  });

  it("decidingBorders: the promotion and relegation borders (relegation places over the active teams: a withdrawn team is relegated in addition, SVW WTO § 11 (3)); the title only as an option (review finding 10)", () => {
    expect(decidingBorders({ promotionSlots: 2, relegationSlots: 2 }, 10)).toEqual([2, 8]);
    expect(decidingBorders({ promotionSlots: 1, relegationSlots: 2 }, 9)).toEqual([1, 7]);
    // No zone: nothing decided — unless the first place is a title.
    expect(decidingBorders({ promotionSlots: null, relegationSlots: null }, 8)).toEqual([]);
    expect(decidingBorders({ promotionSlots: null, relegationSlots: null, leagueDeductionTitle: true }, 8)).toEqual([1]);
    // Places 1 and 2 both go up: the border after place 1 decides nothing by default.
    expect(decidingBorders({ promotionSlots: 2, relegationSlots: 0, leagueDeductionTitle: true }, 8)).toEqual([1, 2]);
  });

  it("decidingBorders: the play-off places' borders, as divisionZones draws them", () => {
    // 10 teams, 1 up + a play-off place (place 2), 2 down + a play-off place (place 8).
    expect(
      decidingBorders({ promotionSlots: 1, relegationSlots: 2, promotionPlayoff: true, relegationPlayoff: true }, 10),
    ).toEqual([1, 2, 7, 8]);
    // No promotion place, only its play-off place (place 1): the border after it.
    expect(decidingBorders({ promotionSlots: 0, relegationSlots: 0, promotionPlayoff: true }, 6)).toEqual([1]);
    // Only a relegation play-off place (the last place).
    expect(decidingBorders({ promotionSlots: 0, relegationSlots: 0, relegationPlayoff: true }, 6)).toEqual([5]);
  });

  it("forfeitDeductions: the teams above a deciding border lose forfeit board points, at most until level with the best team below", () => {
    const row = (teamId: string, matchPoints: number, gamePoints: number): TeamStandingsRow => ({
      rank: 0, teamId, name: teamId, shortName: null, averageRating: 0, startingRank: 0, matchPoints, gamePoints, tiebreaks: [],
    });
    const rows = [row("a", 10, 20), row("b", 10, 19), row("c", 8, 18)];
    // a may lose 3, needs only 1 to be level with b (then the next tiebreak decides).
    expect(forfeitDeductions(rows, new Map([["a", 3]]), [1])).toEqual(new Map([["a", 1]]));
    // a may lose only ½: it cannot draw level, so nothing is deducted ("gleichziehen können").
    expect(forfeitDeductions(rows, new Map([["a", 0.5]]), [1])).toEqual(new Map());
    // Not level on match points at the border: nothing.
    expect(forfeitDeductions(rows, new Map([["b", 3]]), [2])).toEqual(new Map());
    // A border outside the table: nothing.
    expect(forfeitDeductions(rows, new Map([["a", 3]]), [3])).toEqual(new Map());
  });

  it("forfeitDeductions: the target is the most board points below the border, whatever the chain ranked first (review finding 10)", () => {
    const row = (teamId: string, matchPoints: number, gamePoints: number): TeamStandingsRow => ({
      rank: 0, teamId, name: teamId, shortName: null, averageRating: 0, startingRank: 0, matchPoints, gamePoints, tiebreaks: [],
    });
    // A chain with the direct encounter first put c (17 BP) right below the
    // border, b (19 BP) after it: a (20 BP) is brought level with b, not c.
    const rows = [row("a", 10, 20), row("c", 10, 17), row("b", 10, 19)];
    expect(forfeitDeductions(rows, new Map([["a", 3]]), [1])).toEqual(new Map([["a", 1]]));
  });

  it("miniTableValues: the tied group ranked by match points, then board points, of their direct matches; only when every pair met", () => {
    const enc = (a: string, b: string, sa: number[], sb: number[]) => ({ a, b, scoresA: sa, scoresB: sb });
    const encounters = [enc("a", "b", [2, 3], [0, 1]), enc("b", "c", [2, 2.5], [0, 1.5]), enc("c", "a", [2, 2.5], [0, 1.5])];
    // Every team 2 MP; board points a 4.5, b 3, c 4 → a ahead of both, c of b.
    expect(miniTableValues(["a", "b", "c"], encounters, 2)).toEqual(new Map([["a", 2], ["b", 0], ["c", 1]]));
    // b and c never met: no mini-table.
    expect(miniTableValues(["a", "b", "c"], encounters.filter((e) => !(e.a === "b" && e.b === "c")), 2)).toEqual(
      new Map([["a", 0], ["b", 0], ["c", 0]]),
    );
    // A double round robin in its second leg: a–b twice, the other pairs once → unequal sums, no mini-table (review finding 7).
    expect(miniTableValues(["a", "b", "c"], [...encounters, enc("b", "a", [2, 4], [0, 0])], 2)).toEqual(
      new Map([["a", 0], ["b", 0], ["c", 0]]),
    );
    // Both legs of every pair: counted.
    expect(miniTableValues(["a", "b", "c"], [...encounters, ...encounters], 2)).toEqual(new Map([["a", 2], ["b", 0], ["c", 1]]));
  });
});

describe("calculateTeamStandings with the league options", () => {
  const field = () => [team("a", 1), team("b", 2), team("c", 3)];
  // a beats b 3:1, b beats c 3:1, c beats a 2.5:1.5 — 2 MP each.
  const cycle = () => [[match("a", "b", ["1", "1", "1", "0"])], [match("b", "c", ["1", "1", "1", "0"])], [match("c", "a", ["1", "1", "=", "0"])]];

  it("a point deduction comes off the team's totals and its rank; the row names it", async () => {
    setup({ teams: field(), rounds: cycle(), penalties: [{ teamId: "a", matchPoints: 2, boardPoints: 1, fromRound: null }] });
    const { rows } = await calculateTeamStandings("t1");
    const a = rows.find((r) => r.teamId === "a")!;
    expect(a).toMatchObject({ matchPoints: 0, gamePoints: 3.5, penalty: { matchPoints: 2, boardPoints: 1 }, rank: 3 });
  });

  it("review finding 17: a board-point deduction lowers the primary score under 1-½-0 (a match is worth its board points)", async () => {
    setup({
      teams: field(),
      rounds: cycle(),
      settings: { pairingsAccordingTo: "GAME_POINTS_1_HALF_0" },
      penalties: [{ teamId: "a", matchPoints: 0, boardPoints: 1, fromRound: null }],
    });
    const a = (await calculateTeamStandings("t1")).rows.find((r) => r.teamId === "a")!;
    // a: 3 + 1.5 = 4.5 board points, less 1.
    expect(a).toMatchObject({ matchPoints: 3.5, gamePoints: 3.5 });
  });

  it("review finding 17: deductions belong to the division's own table — stage 0, not a later stage", async () => {
    const penalties = [{ teamId: "a", matchPoints: 2, boardPoints: 0, fromRound: null }];
    setup({ teams: field(), rounds: cycle(), penalties });
    mockedDb.stage.findUnique.mockResolvedValue({ index: 1 } as never);
    const later = await calculateTeamStandings("t1", undefined, { stageId: "s2" });
    expect(later.rows.find((r) => r.teamId === "a")?.penalty).toBeUndefined();
    mockedDb.stage.findUnique.mockResolvedValue({ index: 0 } as never);
    const first = await calculateTeamStandings("t1", undefined, { stageId: "s1" });
    expect(first.rows.find((r) => r.teamId === "a")?.penalty).toEqual({ matchPoints: 2, boardPoints: 0 });
  });

  it("review finding 13: the points the teams are paired on leave the deductions out", async () => {
    setup({ teams: field(), rounds: cycle(), penalties: [{ teamId: "a", matchPoints: 2, boardPoints: 0, fromRound: null }] });
    const paired = await calculateTeamStandings("t1", 2, undefined, { penalties: false });
    expect(paired.rows.find((r) => r.teamId === "a")).toMatchObject({ matchPoints: 2 });
    expect(paired.rows.find((r) => r.teamId === "a")?.penalty).toBeUndefined();
  });

  it("a deduction from round 3 on is not in the table after round 2", async () => {
    setup({ teams: field(), rounds: cycle(), penalties: [{ teamId: "a", matchPoints: 2, boardPoints: 0, fromRound: 3 }] });
    const after2 = await calculateTeamStandings("t1", 2);
    expect(after2.rows.find((r) => r.teamId === "a")?.penalty).toBeUndefined();
  });

  it("withdrawn teams last: ranked below every active team whatever their points (P6)", async () => {
    const teams = [team("a", 1), team("b", 2), team("c", 3, false, 3)];
    // c withdrew after round 3 but won both its matches.
    const rounds = [[match("c", "a", ["1", "1", "1", "1"])], [match("c", "b", ["1", "1", "1", "1"])], [match("a", "b", ["1", "1", "0", "0"])]];
    setup({ teams, rounds, settings: { leagueWithdrawnLast: true } });
    const on = await calculateTeamStandings("t1");
    expect(on.rows.map((r) => [r.teamId, r.rank])).toEqual([["a", 1], ["b", 1], ["c", 3]]);
    setup({ teams, rounds, settings: { leagueWithdrawnLast: false } });
    const off = await calculateTeamStandings("t1");
    expect(off.rows[0].teamId).toBe("c");
  });

  it("the § 15 (6) deduction decides a promotion place won on forfeit board points (final table only)", async () => {
    // a and b both win twice; a's second win is 4:0 because d did not come.
    const teams = [team("a", 1), team("b", 2), team("c", 3), team("d", 4)];
    const rounds = [
      [match("a", "c", ["1", "1", "=", "0"]), match("b", "d", ["1", "1", "1", "0"])],
      [match("a", "d", ["+", "+", "+", "+"]), match("b", "c", ["1", "1", "1", "0"])],
    ];
    setup({ teams, rounds, settings: { leagueForfeitDeduction: true, promotionSlots: 1, relegationSlots: 0 } });
    const final = await calculateTeamStandings("t1");
    // a: 2.5 + 4 = 6.5 → minus up to 1.5 → level with b's 6 needs 0.5.
    const a = final.rows.find((r) => r.teamId === "a")!;
    expect(a.forfeitDeduction).toBe(0.5);
    expect(a.gamePoints).toBe(6);
    expect(final.rows.filter((r) => r.rank === 1).map((r) => r.teamId).sort()).toEqual(["a", "b"]);
    // The table after the last round is the final table too (every page names
    // the round it shows): the same deduction, the same order.
    const after2 = await calculateTeamStandings("t1", 2);
    expect(after2.rows.find((r) => r.teamId === "a")).toMatchObject({ forfeitDeduction: 0.5, gamePoints: 6 });
    // An earlier table is not final: no deduction.
    const after1 = await calculateTeamStandings("t1", 1);
    expect(after1.rows.find((r) => r.teamId === "a")?.forfeitDeduction).toBeUndefined();
  });

  it("§ 15 (6) reads the official score (league WTO port, phase 4): a sanctioned 4:0 counts, the played points are kept; an over-the-board 4:0 does not", async () => {
    const teams = [team("a", 1), team("b", 2), team("c", 3), team("d", 4)];
    // Round 2: a beat d 3:1 at the board; the director scored it 4:0 (§ 15 (4), official score).
    const official = {
      ...match("a", "d", ["1", "1", "1", "0"]),
      homeScore: 4,
      awayScore: 0,
      boardPairings: (["WHITE_WIN", "WHITE_WIN", "WHITE_WIN", "BLACK_WIN"] as const).map((result) => ({
        result,
        officialResult: "WHITE_WIN_FORFEIT",
        blackPlayerId: "p",
        whiteIsHome: true,
      })),
    };
    const rounds = [
      [match("a", "c", ["1", "=", "=", "0"]), match("b", "d", ["1", "1", "1", "0"])],
      [official, match("b", "c", ["1", "1", "1", "1"])],
    ];
    setup({ teams, rounds: rounds as never, settings: { leagueForfeitDeduction: true, promotionSlots: 1, relegationSlots: 0 } });
    const final = await calculateTeamStandings("t1");
    // a: 2 + 4 = 6, b: 3 + 4 = 7. Up to 4 − max(2½, 3 played) = 1 deductible, but a is not level-able with b
    // from above: a is below b, nothing deducted. Swap: b's over-the-board 4:0 is never deductible.
    expect(final.rows.find((r) => r.teamId === "b")?.forfeitDeduction).toBeUndefined();
    // The sanctioned win: a ahead of b on board points. Deductible = 4 − max(2½, 3 won at the board) = 1.
    const ahead = (bc: ("1" | "0" | "=")[]) => [
      [match("a", "c", ["1", "1", "=", "="]), match("b", "d", ["1", "1", "=", "0"])],
      [official, match("b", "c", bc)],
    ];
    // a 3 + 4 = 7, b 2½ + 3½ = 6: a gap of 1 — deducted, level.
    setup({ teams, rounds: ahead(["1", "1", "1", "="]) as never, settings: { leagueForfeitDeduction: true, promotionSlots: 1, relegationSlots: 0 } });
    const level = (await calculateTeamStandings("t1")).rows.find((r) => r.teamId === "a")!;
    expect(level).toMatchObject({ forfeitDeduction: 1, gamePoints: 6 });
    // b 2½ + 3 = 5½: a gap of 1½ — beyond the 1 the played points leave (the floor of the smallest win alone
    // would allow 1½): nothing deducted.
    setup({ teams, rounds: ahead(["1", "1", "1", "0"]) as never, settings: { leagueForfeitDeduction: true, promotionSlots: 1, relegationSlots: 0 } });
    expect((await calculateTeamStandings("t1")).rows.find((r) => r.teamId === "a")?.forfeitDeduction).toBeUndefined();
  });

  it("§ 15 (6): no final table while a postponed match of a league round robin is open, nor while a planned round is missing", async () => {
    const teams = [team("a", 1), team("b", 2), team("c", 3), team("d", 4)];
    const rounds = [
      [match("a", "c", ["1", "1", "=", "0"]), match("b", "d", ["1", "1", "1", "0"])],
      [match("a", "d", ["+", "+", "+", "+"]), match("b", "c", ["1", "1", "1", "0"])],
    ];
    const settings = { leagueForfeitDeduction: true, promotionSlots: 1, relegationSlots: 0, event: { kind: "LEAGUE_SEASON" } };
    setup({ teams, rounds, settings: { ...settings, rounds: 3 } });
    // Round 3 exists, its one match postponed (open), the other decided: the
    // league table counts the decided match, but the table is not final.
    const open = { ...match("c", "d", ["1", "1", "1", "1"]), boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: "p", whiteIsHome: true }] };
    const third = { id: "r3", roundNumber: 3, status: "IN_PROGRESS", stageId: null, teamPairings: [open] };
    const base = rounds.map((teamPairings, i) => ({ id: `r${i + 1}`, roundNumber: i + 1, status: "COMPLETED", stageId: null, teamPairings }));
    mockedDb.round.findMany.mockResolvedValue([...base, third] as never);
    const pending = await calculateTeamStandings("t1");
    expect(pending.rows.find((r) => r.teamId === "a")?.forfeitDeduction).toBeUndefined();
    // Three rounds planned, two written: not final either.
    setup({ teams, rounds, settings: { ...settings, rounds: 3 } });
    const short = await calculateTeamStandings("t1", 2);
    expect(short.rows.find((r) => r.teamId === "a")?.forfeitDeduction).toBeUndefined();
  });

  it("review finding 13: in the mini-table a loss by not coming scores the division's forfeit-loss value, as in the standings", async () => {
    // a beats b by forfeit (b did not come: -1), b beats c 4:0, c beats a 4:0,
    // b draws d: a, b, c on 2 match points each, every direct match 4:0.
    setup({
      teams: [team("a", 1), team("b", 2), team("c", 3), team("d", 4)],
      rounds: [
        [match("a", "b", ["+", "+", "+", "+"])],
        [match("b", "c", ["1", "1", "1", "1"])],
        [match("c", "a", ["1", "1", "1", "1"])],
        [match("b", "d", ["1", "1", "0", "0"])],
      ],
      settings: { leagueMatchPointsForfeitLoss: -1 },
      tiebreaks: [{ tiebreakType: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } }],
    });
    const { rows } = await calculateTeamStandings("t1");
    const de = (id: string) => rows.find((r) => r.teamId === id)!.tiebreaks[0].value;
    expect(rows.filter((r) => r.matchPoints === 2).map((r) => r.teamId).sort()).toEqual(["a", "b", "c"]);
    // Mini-table: a 2, c 2, b 2 − 2 − 1 = 1 match point: b is behind both.
    expect(de("b")).toBeLessThan(de("a"));
    expect(de("b")).toBeLessThan(de("c"));
  });

  it("the SVW mini-table orders a tied group of three by their direct matches (P13)", async () => {
    setup({
      teams: field(),
      rounds: cycle(),
      tiebreaks: [{ tiebreakType: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } }],
    });
    const { rows } = await calculateTeamStandings("t1");
    // Direct board points: a 3 + 1.5 = 4.5, b 1 + 3 = 4, c 1 + 2.5 = 3.5.
    expect(rows.map((r) => r.teamId)).toEqual(["a", "b", "c"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it("per-division match points: 3-1-0 by override, and a forfeit loss that costs a point", async () => {
    const teams = [team("a", 1), team("b", 2)];
    const rounds = [[match("a", "b", ["+", "+", "+", "+"])]];
    setup({ teams, rounds, settings: { leagueMatchPointsWin: 3, leagueMatchPointsForfeitLoss: -1 } });
    const { rows } = await calculateTeamStandings("t1");
    expect(rows.map((r) => [r.teamId, r.matchPoints])).toEqual([["a", 3], ["b", -1]]);
  });

  it("the Bundesliga's half the boards: 2:2 on four boards is a draw for both, 2:1 with a board unplayed a win only for the team above half", async () => {
    const teams = [team("a", 1), team("b", 2)];
    const unplayedBoard = match("a", "b", ["1", "1", "0"]);
    setup({ teams, rounds: [[unplayedBoard]], settings: { leagueOutcomeHalfBoards: true } });
    const { rows } = await calculateTeamStandings("t1");
    // a 2 of 4 boards = exactly half: a draw (1 MP) though it beat b 2:1; b 1 < 2: a loss.
    expect(rows.map((r) => [r.teamId, r.matchPoints])).toEqual([["a", 1], ["b", 0]]);
  });

  describe("the stored withdrawal round (P7, review finding 2): only a round the director named; else the inference as before", () => {
    const bye = (teamId: string) => ({ homeTeamId: teamId, awayTeamId: null, homeScore: 4, awayScore: 0, boardPairings: [] });
    const x = (round: number | null) => team("x", 4, false, round);
    const gpOf = (rows: { teamId: string; gamePoints: number; matchPoints: number }[]) => rows.find((r) => r.teamId === "x")!;

    it("a) team Swiss, nothing stored: the bye of the round the team was withdrawn in still counts (rounds paired one at a time)", async () => {
      const rounds = [
        [match("x", "a", ["0", "0", "0", "0"]), match("b", "c", ["1", "1", "1", "1"])],
        [match("x", "b", ["0", "0", "0", "0"]), match("a", "c", ["1", "1", "1", "1"])],
        [match("x", "c", ["0", "0", "0", "0"]), match("a", "b", ["1", "1", "1", "1"])],
        [bye("x"), match("a", "b", ["1", "1", "1", "1"])],
      ];
      const settings = { type: "SWISS_TEAM", matchPointsForBye: 2 };
      setup({ teams: [team("a", 1), team("b", 2), team("c", 3), x(null)], rounds, settings });
      const inferred = gpOf((await calculateTeamStandings("t1")).rows);
      expect(inferred).toMatchObject({ matchPoints: 2, gamePoints: 4 });
      // A round the director named does cut it (his decision, not a default).
      setup({ teams: [team("a", 1), team("b", 2), team("c", 3), x(3)], rounds, settings });
      expect(gpOf((await calculateTeamStandings("t1")).rows)).toMatchObject({ matchPoints: 0, gamePoints: 0 });
    });

    it("b) team round robin, nothing stored: a scheduled bye after the last appearance is not credited, whenever the team was withdrawn", async () => {
      const rounds = [
        [match("x", "a", ["0", "0", "0", "0"]), match("b", "c", ["1", "1", "1", "1"])],
        [match("x", "b", ["0", "0", "0", "0"]), match("a", "c", ["1", "1", "1", "1"])],
        [match("x", "c", ["=", "=", "=", "="]), match("a", "b", ["1", "1", "1", "1"])],
        [bye("x"), match("a", "b", ["1", "1", "1", "1"])],
      ];
      const settings = { matchPointsForBye: 2 };
      setup({ teams: [team("a", 1), team("b", 2), team("c", 3), x(null)], rounds, settings });
      // Cutoff inferred: round 3 (its last appearance) → the round-4 bye is not credited.
      expect(gpOf((await calculateTeamStandings("t1")).rows)).toMatchObject({ matchPoints: 1, gamePoints: 2 });
      // Named "after round 4": the bye stands.
      setup({ teams: [team("a", 1), team("b", 2), team("c", 3), x(4)], rounds, settings });
      expect(gpOf((await calculateTeamStandings("t1")).rows)).toMatchObject({ matchPoints: 3, gamePoints: 6 });
    });
  });
});
