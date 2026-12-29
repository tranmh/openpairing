/**
 * Team leagues, Phase 6: the player statistics (src/lib/league/player-stats.ts)
 * on crafted boards — games at the board, forfeits, byes, an empty seat, a
 * substitute, a player in two teams of a club, the official score, a struck
 * match, the rating performance (DWZ rule) and the lists.
 */
import type { GameResult } from "@/generated/prisma/client";
import {
  bestPerBoard,
  bestPercentage,
  boardKind,
  personKeys,
  playerStatLines,
  statsMinGames,
  topScorers,
  withRanks,
  sameTopScore,
  type StatsBoard,
  type StatsPlayer,
  type StatsTeamRef,
} from "../player-stats";

const team = (id: string, clubId: string | null = null, tournamentId = "d1"): StatsTeamRef => ({ id, name: `Team ${id}`, tournamentId, clubId });
const p = (playerId: string, rating = 1500, personKey = playerId, extra: Partial<StatsPlayer> = {}): StatsPlayer => ({
  playerId,
  personKey,
  name: `Player ${playerId}`,
  title: null,
  rating,
  ...extra,
});

let n = 0;
function board(
  white: StatsPlayer,
  black: StatsPlayer | null,
  result: GameResult,
  opts: { whiteTeam?: StatsTeamRef; blackTeam?: StatsTeamRef | null; boardNumber?: number; official?: GameResult; struck?: boolean; tournamentId?: string } = {},
): StatsBoard {
  n += 1;
  return {
    tournamentId: opts.tournamentId ?? "d1",
    roundNumber: n,
    teamPairingId: `m${n}`,
    boardNumber: opts.boardNumber ?? 1,
    result,
    officialResult: opts.official ?? null,
    white,
    black,
    whiteTeam: opts.whiteTeam ?? team("A"),
    blackTeam: opts.blackTeam === undefined ? team("B") : opts.blackTeam,
    ...(opts.struck ? { struck: true } : {}),
  };
}

const line = (lines: ReturnType<typeof playerStatLines>, key: string) => lines.find((l) => l.personKey === key)!;

describe("boardKind", () => {
  it("a game, a forfeit, a bye / open board, an empty seat", () => {
    expect(boardKind({ result: "WHITE_WIN", officialResult: null, black: p("b") })).toBe("game");
    expect(boardKind({ result: "DRAW", officialResult: null, black: p("b") })).toBe("game");
    expect(boardKind({ result: "BLACK_WIN_FORFEIT", officialResult: null, black: p("b") })).toBe("forfeit");
    expect(boardKind({ result: "DOUBLE_FORFEIT", officialResult: null, black: p("b") })).toBe("forfeit");
    expect(boardKind({ result: "BYE", officialResult: null, black: null })).toBe("none");
    expect(boardKind({ result: "NOT_PLAYED", officialResult: null, black: p("b") })).toBe("none");
    // A board facing an empty seat: the seated player's forfeit win.
    expect(boardKind({ result: "WHITE_WIN_FORFEIT", officialResult: null, black: null })).toBe("forfeit");
    // The official score decides: a played game turned into a forfeit.
    expect(boardKind({ result: "WHITE_WIN", officialResult: "BLACK_WIN_FORFEIT", black: p("b") })).toBe("forfeit");
  });
});

describe("playerStatLines", () => {
  it("counts games at the board, keeps forfeits apart, skips byes, open and struck boards", () => {
    const a = p("a", 2000);
    const b = p("b", 1800);
    const c = p("c", 1600);
    const lines = playerStatLines([
      board(a, b, "WHITE_WIN"),
      board(b, a, "DRAW"),
      board(a, c, "WHITE_WIN_FORFEIT"), // a forfeit win
      board(c, a, "WHITE_WIN_FORFEIT"), // a's forfeit loss
      board(a, null, "WHITE_WIN_FORFEIT", { blackTeam: team("B") }), // empty seat: forfeit win, nobody loses it
      board(a, null, "BYE", { blackTeam: null }),
      board(a, b, "NOT_PLAYED"),
      board(a, b, "BLACK_WIN", { struck: true }),
    ]);
    const la = line(lines, "a");
    expect([la.games, la.points, la.percentage]).toEqual([2, 1.5, 75]);
    expect([la.forfeitWins, la.forfeitLosses, la.forfeitDraws]).toEqual([2, 1, 0]);
    expect(la.appearances).toBe(4);
    const lc = line(lines, "c");
    expect([lc.games, lc.forfeitWins, lc.forfeitLosses]).toEqual([0, 1, 1]);
    expect(lc.percentage).toBeNull();
  });

  it("scores the official score, marks the line, and keeps the played game for the performance (DWZ rule)", () => {
    const a = p("a", 2000);
    const b = p("b", 2000);
    // Played 1–0, the director's official score 0–1: an effective forfeit loss for a.
    const lines = playerStatLines([board(a, b, "WHITE_WIN", { official: "BLACK_WIN_FORFEIT" }), board(a, b, "DRAW")]);
    const la = line(lines, "a");
    expect([la.games, la.points, la.forfeitLosses]).toEqual([1, 0.5, 1]);
    expect(la.official).toBe(true);
    // Performance: both games as played (1 + 0.5 of 2 against 2000) → 75 % → +193.
    expect(la.ratedGames).toBe(2);
    expect(la.performance).toBe(2193);
    // The official score turning a draw into a win counts as a game.
    const lines2 = playerStatLines([board(a, b, "DRAW", { official: "WHITE_WIN" })]);
    expect([line(lines2, "a").games, line(lines2, "a").points]).toEqual([1, 1]);
  });

  it("performance: only rated opponents; none = null", () => {
    const a = p("a", 2000);
    const unrated = p("u", 0);
    const lines = playerStatLines([board(a, unrated, "WHITE_WIN")]);
    expect(line(lines, "a").performance).toBeNull();
    expect(line(lines, "a").games).toBe(1);
    // ARO rounded half up + dp(0.5) = 0.
    const lines2 = playerStatLines([board(a, p("x", 1500), "DRAW"), board(a, p("y", 1501), "DRAW")]);
    expect(line(lines2, "a").performance).toBe(1501);
  });

  it("a substitute counts for the team it sat for; a person in two teams of a club is one line with both teams", () => {
    const sub = p("s1", 1700, "person-s");
    const sameInOtherDivision = p("s2", 1750, "person-s");
    const lines = playerStatLines([
      board(sub, p("x"), "WHITE_WIN", { whiteTeam: team("A2", "club"), boardNumber: 3 }),
      board(sameInOtherDivision, p("y"), "DRAW", { whiteTeam: team("A1", "club", "d2"), boardNumber: 6, tournamentId: "d2" }),
    ]);
    const ls = line(lines, "person-s");
    expect(ls.playerIds).toEqual(["s1", "s2"]);
    expect(ls.teams.map((t) => t.id)).toEqual(["A2", "A1"]);
    expect([ls.games, ls.points]).toEqual([2, 1.5]);
    expect(ls.rating).toBe(1750);
    expect(ls.boards).toEqual([
      { board: 3, games: 1, points: 1 },
      { board: 6, games: 1, points: 0.5 },
    ]);
  });

  it("teamIds: only the seats of these teams count", () => {
    const a = p("a");
    const b = p("b");
    const lines = playerStatLines([board(a, b, "WHITE_WIN")], { teamIds: new Set(["A"]) });
    expect(lines.map((l) => l.personKey)).toEqual(["a"]);
  });
});

describe("lists", () => {
  const a = p("a");
  const b = p("b");
  const c = p("c");
  const d = p("d", 1500, "d", { optedOut: true });
  const boards = [
    board(a, b, "WHITE_WIN"),
    board(a, c, "WHITE_WIN"),
    board(a, b, "DRAW"),
    board(c, b, "WHITE_WIN"),
    board(c, b, "WHITE_WIN"),
    board(d, b, "WHITE_WIN"),
    board(d, b, "WHITE_WIN"),
    board(d, b, "WHITE_WIN"),
  ];
  const lines = playerStatLines(boards);

  it("top scorers: points, then the higher percentage; an erased person is left out", () => {
    expect(topScorers(lines).map((l) => l.personKey)).toEqual(["a", "c", "b"]);
    // a 2.5 / 3, c 2 / 3: a first; the erased d (3 / 3) is not listed.
  });

  it("best percentage: the minimum games apply", () => {
    expect(bestPercentage(lines, 3).map((l) => l.personKey)).toEqual(["a", "c", "b"]);
    expect(bestPercentage(lines, 4).map((l) => l.personKey)).toEqual(["b"]);
  });

  it("shared ranks", () => {
    const ranked = withRanks(
      [
        { points: 2, games: 2 },
        { points: 2, games: 2 },
        { points: 1, games: 2 },
      ] as never[],
      sameTopScore as never,
    );
    expect(ranked.map((r) => (r as { rank: number }).rank)).toEqual([1, 1, 3]);
  });

  it("best per board reuses the board performance over games at the board (no forfeits)", () => {
    const rows = bestPerBoard(
      [
        board(a, b, "WHITE_WIN", { boardNumber: 1 }),
        board(a, b, "WHITE_WIN", { boardNumber: 1 }),
        board(c, b, "WHITE_WIN_FORFEIT", { boardNumber: 1 }),
        board(c, b, "DRAW", { boardNumber: 2 }),
      ],
      2,
      2,
    );
    expect(rows.map((r) => r.board)).toEqual([1, 2]);
    expect(rows[0].entries.map((e) => [e.playerId, e.gamesPlayed, e.score])).toEqual([
      ["a", 2, 2],
      ["b", 2, 0],
    ]);
    expect(rows[1].entries).toEqual([]); // one game each: below the minimum
  });
});

describe("review m6: the statistics edge cases", () => {
  it("a game played at the board that the official score made a forfeit: an appearance, counted once", () => {
    const a = p("a");
    const b = p("b");
    const lines = playerStatLines([board(a, b, "WHITE_WIN", { official: "BLACK_WIN_FORFEIT" })]);
    // Both sat at the board: an appearance each; the score is the official forfeit.
    expect([line(lines, "a").appearances, line(lines, "a").forfeitLosses, line(lines, "a").games]).toEqual([1, 1, 0]);
    // Forfeits stay out of the points (module rule).
    expect([line(lines, "b").appearances, line(lines, "b").forfeitWins, line(lines, "b").points]).toEqual([1, 1, 0]);
    // A forfeit the board itself records (nobody played): the loser was not there.
    const plain = playerStatLines([board(a, b, "BLACK_WIN_FORFEIT")]);
    expect([line(plain, "a").appearances, line(plain, "b").appearances]).toEqual([0, 1]);
  });

  it("a forfeit scored as a draw for both is counted as a drawn forfeit", () => {
    const a = p("a");
    const b = p("b");
    const lines = playerStatLines([board(a, b, "WHITE_WIN", { official: "DOUBLE_FORFEIT" })]);
    expect(line(lines, "a").forfeitWins + line(lines, "a").forfeitLosses + line(lines, "a").forfeitDraws).toBe(1);
  });

  it("best per board: one person with two rows in the division is one entry", () => {
    const a1 = p("a1", 2000, "a1");
    const a2 = p("a2", 2050, "a1"); // the same person, a second row (moved out and back)
    const b = p("b", 1800);
    const rows = bestPerBoard(
      [
        board(a1, b, "WHITE_WIN", { boardNumber: 1 }),
        board(a2, b, "WHITE_WIN", { boardNumber: 1, whiteTeam: team("A") }),
      ],
      1,
      2,
    );
    const ids = rows[0].entries.map((e) => e.playerId);
    expect(ids.filter((id) => id === "a1")).toHaveLength(1);
    expect(ids).not.toContain("a2");
    expect(rows[0].entries.find((e) => e.playerId === "a1")).toMatchObject({ gamesPlayed: 2, score: 2 });
  });
});

describe("statsMinGames", () => {
  it("the setting, else half the counted rounds rounded up (at least 1)", () => {
    expect(statsMinGames(4, 9)).toBe(4);
    expect(statsMinGames(null, 9)).toBe(5);
    expect(statsMinGames(null, 0)).toBe(1);
  });
});

describe("personKeys", () => {
  it("joins rows of one squad entry, the same strong id, account + name; keeps others apart", () => {
    const keys = personKeys([
      { id: "1", name: "Anna Muster", squadEntryId: "sq1" },
      { id: "2", name: "Anna Muster", squadEntryId: "sq1" },
      { id: "3", name: "Bert", fideId: "123" },
      { id: "4", name: "Bert B.", fideId: "123" },
      { id: "5", name: "Carl", userId: "u1" },
      { id: "6", name: "carl", userId: "u1" },
      { id: "7", name: "Carl", userId: "u2" },
      { id: "8", name: "Dora", fideId: "9", nationalId: "x" },
      { id: "9", name: "Dora", fideId: "10" }, // the same name, another FIDE id: two people
    ]);
    expect(keys.get("1")).toBe(keys.get("2"));
    expect(keys.get("3")).toBe(keys.get("4"));
    expect(keys.get("5")).toBe(keys.get("6"));
    expect(keys.get("7")).not.toBe(keys.get("5"));
    expect(keys.get("8")).not.toBe(keys.get("9"));
  });
});
