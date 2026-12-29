/**
 * Arbiter cases: the boards of a team match. Colours: odd boards follow
 * colorForHome, even boards the opposite (FIDE / DSB alternating board
 * colours), unless allBoardsSameColor. A team short of boards loses each
 * board it cannot staff by forfeit; the empty boards are the last ones;
 * withdrawn members are skipped and the members below move up.
 */
import { describe, expect, it } from "vitest";
import {
  buildMatchBoards,
  byeBoardSeats,
  generateBoardPairings,
  hasSeatableMember,
  missingBoards,
  seatableMembers,
  type LineupMember,
} from "../team-board-generator";

const team = (prefix: string, n: number, inactive: number[] = []): LineupMember[] =>
  Array.from({ length: n }, (_, i) => ({
    playerId: `${prefix}${i + 1}`,
    boardNumber: i + 1,
    ...(inactive.includes(i + 1) ? { active: false } : {}),
  }));

const S = (boardCount: number, colorForHome: "WHITE" | "BLACK" = "WHITE", allBoardsSameColor = false) => ({
  boardCount,
  colorForHome,
  allBoardsSameColor,
});

describe("seatableMembers / missingBoards / hasSeatableMember", () => {
  it("members come back in board order whatever order the roster lists them in", () => {
    const m = [
      { playerId: "c", boardNumber: 3 },
      { playerId: "a", boardNumber: 1 },
      { playerId: "b", boardNumber: 2 },
    ];
    expect(seatableMembers(m).map((x) => x.playerId)).toEqual(["a", "b", "c"]);
  });

  it("a withdrawn member is skipped; active: undefined counts as active", () => {
    expect(seatableMembers(team("h", 4, [2])).map((x) => x.playerId)).toEqual(["h1", "h3", "h4"]);
  });

  it("does not reorder the caller's array", () => {
    const m = [
      { playerId: "b", boardNumber: 2 },
      { playerId: "a", boardNumber: 1 },
    ];
    seatableMembers(m);
    expect(m[0].playerId).toBe("b");
  });

  it.each([
    [4, [], 4, 0],
    [3, [], 4, 1],
    [6, [], 4, 0],
    [4, [1, 2], 4, 2],
    [0, [], 4, 4],
    [4, [1, 2, 3, 4], 4, 4],
    [2, [], 0, 0],
  ])("%i members (withdrawn %j) on %i boards: %i missing", (n, inactive, boards, missing) => {
    expect(missingBoards(team("t", n, inactive as number[]), boards)).toBe(missing);
  });

  it("a team whose every member withdrew has nobody to seat", () => {
    expect(hasSeatableMember(team("t", 3, [1, 2, 3]))).toBe(false);
    expect(hasSeatableMember([])).toBe(false);
    expect(hasSeatableMember(team("t", 3, [1, 2]))).toBe(true);
  });
});

describe("byeBoardSeats — a team bye", () => {
  it("the first boardCount seatable members on boards 1..n", () => {
    expect(byeBoardSeats(team("h", 6), 4)).toEqual([
      { boardNumber: 1, playerId: "h1" },
      { boardNumber: 2, playerId: "h2" },
      { boardNumber: 3, playerId: "h3" },
      { boardNumber: 4, playerId: "h4" },
    ]);
  });

  it("a withdrawn board-1 player: the reserve moves up, boards renumbered from 1", () => {
    expect(byeBoardSeats(team("h", 5, [1]), 4).map((s) => s.playerId)).toEqual(["h2", "h3", "h4", "h5"]);
  });

  it("a team short of boards seats only who it has", () => {
    expect(byeBoardSeats(team("h", 2), 4)).toHaveLength(2);
  });
});

describe("generateBoardPairings — colours", () => {
  it("4 boards, home has white: home white on 1 and 3, black on 2 and 4", () => {
    const b = generateBoardPairings(team("h", 4), team("a", 4), 4, "WHITE", false);
    expect(b.map((x) => [x.boardNumber, x.whitePlayerId, x.blackPlayerId, x.whiteIsHome])).toEqual([
      [1, "h1", "a1", true],
      [2, "a2", "h2", false],
      [3, "h3", "a3", true],
      [4, "a4", "h4", false],
    ]);
  });

  it("home has black: the pattern is mirrored", () => {
    const b = generateBoardPairings(team("h", 4), team("a", 4), 4, "BLACK", false);
    expect(b.map((x) => x.whiteIsHome)).toEqual([false, true, false, true]);
  });

  it("all boards same colour, home white: home white everywhere", () => {
    const b = generateBoardPairings(team("h", 6), team("a", 6), 6, "WHITE", true);
    expect(b.every((x) => x.whiteIsHome && x.whitePlayerId.startsWith("h"))).toBe(true);
  });

  it("all boards same colour, home black: away white everywhere", () => {
    const b = generateBoardPairings(team("h", 3), team("a", 3), 3, "BLACK", true);
    expect(b.every((x) => !x.whiteIsHome && x.whitePlayerId.startsWith("a"))).toBe(true);
  });

  it("an 8-board match keeps every member on their board number (board-order is binding)", () => {
    const b = generateBoardPairings(team("h", 8), team("a", 8), 8, "WHITE", false);
    for (const x of b) {
      const home = x.whiteIsHome ? x.whitePlayerId : x.blackPlayerId;
      const away = x.whiteIsHome ? x.blackPlayerId : x.whitePlayerId;
      expect(home).toBe(`h${x.boardNumber}`);
      expect(away).toBe(`a${x.boardNumber}`);
    }
  });

  it("board count 0: no boards", () => {
    expect(generateBoardPairings(team("h", 4), team("a", 4), 0, "WHITE", false)).toEqual([]);
  });

  it("stops at the first board one side cannot staff", () => {
    expect(generateBoardPairings(team("h", 4), team("a", 2), 4, "WHITE", false)).toHaveLength(2);
  });
});

describe("buildMatchBoards — short teams lose the empty boards by forfeit", () => {
  it("both complete: every board NOT_PLAYED, score 0–0, nobody short", () => {
    const m = buildMatchBoards(team("h", 4), team("a", 4), S(4));
    expect(m.boards.map((b) => b.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"]);
    expect([m.shortHome, m.shortAway, m.homeScore, m.awayScore]).toEqual([0, 0, 0, 0]);
  });

  it("away brings 3 of 4: board 4 is home's forfeit win, 1–0 before a move", () => {
    const m = buildMatchBoards(team("h", 4), team("a", 3), S(4));
    expect(m.boards[3]).toEqual({
      boardNumber: 4,
      whitePlayerId: "h4",
      blackPlayerId: null,
      result: "WHITE_WIN_FORFEIT",
      whiteIsHome: true,
    });
    expect([m.shortHome, m.shortAway, m.homeScore, m.awayScore]).toEqual([0, 1, 1, 0]);
  });

  it("home brings 2 of 4: boards 3 and 4 go to away, 0–2", () => {
    const m = buildMatchBoards(team("h", 2), team("a", 4), S(4));
    expect(m.boards.slice(2).map((b) => [b.boardNumber, b.whitePlayerId, b.whiteIsHome])).toEqual([
      [3, "a3", false],
      [4, "a4", false],
    ]);
    expect([m.shortHome, m.homeScore, m.awayScore]).toEqual([2, 0, 2]);
  });

  it("both short by different amounts: boards nobody can staff have no row (0–0)", () => {
    // home 2, away 3, 4 boards: boards 1–2 played, board 3 away forfeit win, board 4 nobody.
    const m = buildMatchBoards(team("h", 2), team("a", 3), S(4));
    expect(m.boards.map((b) => b.boardNumber)).toEqual([1, 2, 3]);
    expect([m.shortHome, m.shortAway, m.homeScore, m.awayScore]).toEqual([2, 1, 0, 1]);
  });

  it("both teams empty: no boards, 0–0", () => {
    const m = buildMatchBoards([], [], S(4));
    expect(m.boards).toEqual([]);
    expect([m.shortHome, m.shortAway, m.homeScore, m.awayScore]).toEqual([4, 4, 0, 0]);
  });

  it("a withdrawn board-2 player on the away side: away's board 3 and 4 players move up, board 4 lost", () => {
    const m = buildMatchBoards(team("h", 4), team("a", 4, [2]), S(4));
    const away = m.boards.slice(0, 3).map((b) => (b.whiteIsHome ? b.blackPlayerId : b.whitePlayerId));
    expect(away).toEqual(["a1", "a3", "a4"]);
    expect(m.boards[3]).toMatchObject({ boardNumber: 4, whitePlayerId: "h4", blackPlayerId: null, result: "WHITE_WIN_FORFEIT" });
    expect([m.homeScore, m.awayScore]).toEqual([1, 0]);
  });

  it("the forfeit row always has the present player as white, whatever the colour pattern of that board", () => {
    // Board 2 normally has home as black; away is missing there.
    const m = buildMatchBoards(team("h", 4), team("a", 1), S(4, "WHITE"));
    for (const b of m.boards.slice(1)) {
      expect(b.whitePlayerId.startsWith("h")).toBe(true);
      expect(b.whiteIsHome).toBe(true);
    }
    expect([m.homeScore, m.awayScore]).toEqual([3, 0]);
  });

  it("a big roster (10 members) on 4 boards: only the first four play, nobody short", () => {
    const m = buildMatchBoards(team("h", 10), team("a", 10), S(4));
    expect(m.boards).toHaveLength(4);
    expect(m.shortHome + m.shortAway).toBe(0);
  });

  it("invariant over seeded sizes: one row per staffed board, score = number of one-sided boards", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let k = 0; k < 40; k++) {
      const boards = 1 + Math.floor(rnd() * 8);
      const h = Math.floor(rnd() * (boards + 2));
      const a = Math.floor(rnd() * (boards + 2));
      const m = buildMatchBoards(team("h", h), team("a", a), S(boards, rnd() < 0.5 ? "WHITE" : "BLACK", rnd() < 0.3));
      const staffedH = Math.min(h, boards);
      const staffedA = Math.min(a, boards);
      expect(m.boards).toHaveLength(Math.max(staffedH, staffedA));
      expect(m.homeScore).toBe(Math.max(0, staffedH - staffedA));
      expect(m.awayScore).toBe(Math.max(0, staffedA - staffedH));
      expect(m.shortHome).toBe(boards - staffedH);
      expect(m.shortAway).toBe(boards - staffedA);
      const seated = m.boards.flatMap((b) => [b.whitePlayerId, b.blackPlayerId].filter(Boolean));
      expect(new Set(seated).size).toBe(seated.length);
    }
  });
});
