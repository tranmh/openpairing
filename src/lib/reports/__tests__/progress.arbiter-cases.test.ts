// Arbiter cases: the progress table ("Fortschrittstabelle",
// src/lib/reports/progress.ts). Small tournaments worked out by hand; every
// cell of the printed table is asserted, as well as the running score.
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  buildProgressTable,
  buildTeamProgressTable,
  formatProgressCell,
  formatProgressPoints,
  formatTeamProgressCell,
  type ProgressPlayerInput,
  type ProgressTable,
  type TeamProgressRoundInput,
  type TeamProgressTable,
} from "../progress";

const COLORS = { white: "w", black: "s" };
const g = (w: string, b: string | null, result: GameResult) => ({
  whitePlayerId: w,
  blackPlayerId: b,
  result,
});
const p = (id: string, over: Partial<ProgressPlayerInput> = {}): ProgressPlayerInput => ({
  playerId: id,
  name: id,
  rank: 1,
  score: 0,
  ...over,
});
const texts = (t: ProgressTable) => t.rows.map((r) => r.cells.map((c) => formatProgressCell(c, COLORS)));
const cums = (t: ProgressTable) => t.rows.map((r) => r.cells.map((c) => c.cumulative));

describe("Swiss, 4 players, 3 rounds — every cell", () => {
  // R1: A-C 1-0, B-D ½   R2: B-A 0-1, D-C +/- (D wins by forfeit)   R3: A-D ½, C-B 0-1
  // Final: A 2½, D 2, B 1½, C 0 → table order A, D, B, C (positions 1..4)
  const players = [p("A"), p("D"), p("B"), p("C")];
  const rounds = [
    { roundNumber: 1, pairings: [g("A", "C", "WHITE_WIN"), g("B", "D", "DRAW")] },
    { roundNumber: 2, pairings: [g("B", "A", "BLACK_WIN"), g("D", "C", "WHITE_WIN_FORFEIT")] },
    { roundNumber: 3, pairings: [g("A", "D", "DRAW"), g("C", "B", "BLACK_WIN")] },
  ];

  it("prints the opponent's row number, the colour and the result", () => {
    expect(texts(buildProgressTable(players, rounds))).toEqual([
      ["4w1", "3s1", "2w½"],
      ["3s½", "4+", "1s½"],
      ["2w½", "1w0", "4s1"],
      ["1s0", "2-", "3w0"],
    ]);
  });

  it("the running score after each round (1 / ½ / 0)", () => {
    expect(cums(buildProgressTable(players, rounds))).toEqual([
      [1, 2, 2.5],
      [0.5, 1.5, 2],
      [0.5, 0.5, 1.5],
      [0, 0, 0],
    ]);
  });

  it("on the 3-1-0 scale (GAME_POINTS_3_1_0) a win is 3 and a draw 1", () => {
    const t = buildProgressTable(players, rounds, { pairingsAccordingTo: "GAME_POINTS_3_1_0" });
    expect(cums(t)).toEqual([
      [3, 6, 7],
      [1, 4, 5],
      [1, 1, 4],
      [0, 0, 0],
    ]);
  });

  it("on the 2-1-0 scale (MATCH_POINTS_2_1_0) a win is 2 and a draw 1", () => {
    const t = buildProgressTable(players, rounds, { pairingsAccordingTo: "MATCH_POINTS_2_1_0" });
    expect(cums(t).map((r) => r[2])).toEqual([5, 4, 3, 0]);
  });

  it("the forfeit cells carry kind 'forfeit'; the colour is kept but not printed", () => {
    const t = buildProgressTable(players, rounds);
    expect(t.rows[1].cells[1]).toMatchObject({ kind: "forfeit", color: "white", opponentPosition: 4, points: 1 });
    expect(formatProgressCell(t.rows[1].cells[1], COLORS)).not.toContain("w");
    expect(t.rows[3].cells[1]).toMatchObject({ kind: "forfeit", result: "-", points: 0 });
  });

  it("the round columns are the round numbers, ascending", () => {
    expect(buildProgressTable(players, [...rounds].reverse()).roundNumbers).toEqual([1, 2, 3]);
  });

  it("rounds given in reverse order give the same table", () => {
    expect(texts(buildProgressTable(players, [...rounds].reverse()))).toEqual(
      texts(buildProgressTable(players, rounds)),
    );
  });
});

describe("byes, absences, double forfeit, unplayed", () => {
  // 5 players. R1: A-B 1-0, C-D ½, E bye(1)
  // R2: A-C double forfeit, B half-point bye, D zero-point bye, E not paired (absent)
  // R3: E-A NOT_PLAYED (game never played), B-C ½ff (forfeit draw), D bye
  const players = [p("A"), p("B"), p("C"), p("D"), p("E")];
  const rounds = [
    { roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN"), g("C", "D", "DRAW"), g("E", null, "BYE")] },
    {
      roundNumber: 2,
      pairings: [g("A", "C", "DOUBLE_FORFEIT"), g("B", null, "HALF_POINT_BYE"), g("D", null, "ZERO_POINT_BYE")],
    },
    { roundNumber: 3, pairings: [g("E", "A", "NOT_PLAYED"), g("B", "C", "DRAW_FORFEIT"), g("D", null, "BYE")] },
  ];
  const t = buildProgressTable(players, rounds);

  it("prints every cell", () => {
    expect(texts(t)).toEqual([
      ["2w1", "3-", "5-"],
      ["1s0", "½", "3½ff"],
      ["4w½", "1-", "2½ff"],
      ["3s½", "-", "+"],
      ["+", "", "1-"],
    ]);
  });

  it("the running scores: the double forfeit and the unplayed game credit nobody", () => {
    expect(cums(t)).toEqual([
      [1, 1, 1],
      [0, 0.5, 1],
      [0.5, 0.5, 1],
      [0.5, 0.5, 1.5],
      [1, 1, 1],
    ]);
  });

  it("an absent round is an empty cell of kind 'absent' that keeps the running score", () => {
    expect(t.rows[4].cells[1]).toEqual({
      roundNumber: 2,
      kind: "absent",
      opponentId: null,
      opponentPosition: null,
      color: null,
      result: "",
      points: 0,
      cumulative: 1,
    });
  });

  it("an unplayed game against a named opponent is shown as a forfeit loss on both sides", () => {
    expect(t.rows[4].cells[2]).toMatchObject({ kind: "forfeit", result: "-", points: 0, opponentPosition: 1 });
    expect(t.rows[0].cells[2]).toMatchObject({ kind: "forfeit", result: "-", points: 0, opponentPosition: 5 });
  });

  it("byes show the SwissChess symbols: + full, ½ half, - zero", () => {
    expect(t.rows[4].cells[0]).toMatchObject({ kind: "bye", result: "+", points: 1 });
    expect(t.rows[1].cells[1]).toMatchObject({ kind: "bye", result: "½", points: 0.5 });
    expect(t.rows[3].cells[1]).toMatchObject({ kind: "bye", result: "-", points: 0 });
  });

  it("a bye on the 3-1-0 scale is worth 3, a half-point bye 1", () => {
    const t3 = buildProgressTable(players, rounds, { pairingsAccordingTo: "GAME_POINTS_3_1_0" });
    expect(t3.rows[4].cells[0].points).toBe(3);
    expect(t3.rows[1].cells[1].points).toBe(1);
  });
});

describe("manual points adjustment (pointsAdd)", () => {
  const rounds = [{ roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN")] }];

  it.each([
    [1, [2], [1]],
    [-1, [0], [-1]],
    [0.5, [1.5], [0.5]],
    [null, [1], [0]],
  ])("pointsAdd %s: running scores start from it", (add, a, b) => {
    const t = buildProgressTable([p("A", { pointsAdd: add }), p("B", { pointsAdd: add })], rounds);
    expect(cums(t)).toEqual([a, b]);
  });

  // D1 Q5 (progressive score counts the adjustment once) does not apply
  // here: each running score is the standings score after that round, and
  // the standings of every round include the adjustment.
  it("pointsAdd +1 over three rounds: every running score includes it (1+1, 1+1, 2+1)", () => {
    const three = [
      { roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN")] },
      { roundNumber: 2, pairings: [g("B", "A", "WHITE_WIN")] },
      { roundNumber: 3, pairings: [g("A", "B", "WHITE_WIN")] },
    ];
    const t = buildProgressTable([p("A", { pointsAdd: 1 }), p("B", { pointsAdd: -1 })], three);
    expect(cums(t)).toEqual([[2, 2, 3], [-1, 0, 0]]);
  });

  it("pointsAdd with no completed round: no cells at all", () => {
    const t = buildProgressTable([p("A", { pointsAdd: 2 })], []);
    expect(t.rows[0].cells).toEqual([]);
    expect(t.roundNumbers).toEqual([]);
  });
});

describe("withdrawn players", () => {
  // Round robin, 3 players, a schedule written in one go (scheduled: true).
  // W withdraws after round 1.
  // R1: W-X ½, Y bye   R2: Y-W +/- (W absent), X bye   R3: X-Y ½, W bye
  const rr = [
    { roundNumber: 1, scheduled: true, pairings: [g("W", "X", "DRAW"), g("Y", null, "BYE")] },
    { roundNumber: 2, scheduled: true, pairings: [g("Y", "W", "WHITE_WIN_FORFEIT"), g("X", null, "BYE")] },
    { roundNumber: 3, scheduled: true, pairings: [g("X", "Y", "DRAW"), g("W", null, "BYE")] },
  ];

  it("a scheduled bye after the withdrawal credits nothing but is still printed", () => {
    const t = buildProgressTable([p("Y"), p("X"), p("W", { withdrawn: true })], rr);
    expect(texts(t)[2]).toEqual(["2w½", "1-", "+"]);
    expect(cums(t)[2]).toEqual([0.5, 0.5, 0.5]);
    expect(t.rows[2].cells[2].points).toBe(0);
    expect(t.rows[2].withdrawn).toBe(true);
  });

  it("the opponent keeps the forfeit win against the withdrawn player", () => {
    const t = buildProgressTable([p("Y"), p("X"), p("W", { withdrawn: true })], rr);
    expect(cums(t)[0]).toEqual([1, 2, 2.5]);
    expect(cums(t)[1]).toEqual([0.5, 1.5, 2]);
  });

  it("the same player, not withdrawn, gets the bye's point", () => {
    const t = buildProgressTable([p("Y"), p("X"), p("W")], rr);
    expect(cums(t)[2]).toEqual([0.5, 0.5, 1.5]);
    expect(t.rows[2].withdrawn).toBeUndefined();
  });

  it("rounds paired one at a time (Swiss): every bye of a withdrawn player counts", () => {
    const swiss = rr.map(({ scheduled: _s, ...r }) => r);
    const t = buildProgressTable([p("Y"), p("X"), p("W", { withdrawn: true })], swiss);
    expect(cums(t)[2]).toEqual([0.5, 0.5, 1.5]);
  });

  it("a forfeit WIN in a scheduled round proves presence: the cutoff moves to that round", () => {
    const rounds = [
      { roundNumber: 1, scheduled: true, pairings: [g("W", "X", "DRAW")] },
      { roundNumber: 2, scheduled: true, pairings: [g("X", "W", "BLACK_WIN_FORFEIT")] },
      { roundNumber: 3, scheduled: true, pairings: [g("W", null, "BYE")] },
    ];
    const t = buildProgressTable([p("X"), p("W", { withdrawn: true })], rounds);
    expect(cums(t)[1]).toEqual([0.5, 1.5, 1.5]);
  });

  it("explicit credit cutoffs from the standings win over the derived ones", () => {
    const rounds = [
      { roundNumber: 1, pairings: [g("W", "X", "WHITE_WIN_FORFEIT")] },
      { roundNumber: 2, pairings: [g("W", "X", "WHITE_WIN")] },
    ];
    const t = buildProgressTable([p("W", { withdrawn: true }), p("X")], rounds, {
      creditCutoffs: new Map([["W", 0]]),
    });
    // R1's forfeit win is after cutoff 0 → nothing; R2's played game always counts
    expect(cums(t)[0]).toEqual([0, 1]);
    expect(t.rows[0].cells[0]).toMatchObject({ kind: "forfeit", result: "+", points: 0 });
  });

  it("a cutoff map entry for an ACTIVE player is ignored", () => {
    const rounds = [{ roundNumber: 1, pairings: [g("A", null, "BYE")] }];
    const t = buildProgressTable([p("A")], rounds, { creditCutoffs: new Map([["A", 0]]) });
    expect(cums(t)[0]).toEqual([1]);
  });

  it("everybody withdrawn in a scheduled round robin: only the games at the board count", () => {
    const rounds = [
      { roundNumber: 1, scheduled: true, pairings: [g("A", "B", "WHITE_WIN")] },
      { roundNumber: 2, scheduled: true, pairings: [g("B", "A", "DOUBLE_FORFEIT")] },
    ];
    const t = buildProgressTable([p("A", { withdrawn: true }), p("B", { withdrawn: true })], rounds);
    expect(cums(t)).toEqual([
      [1, 1],
      [0, 0],
    ]);
  });
});

describe("opponent off the table", () => {
  it("an opponent not in this table (other stage / group) prints the result without a row number", () => {
    const t = buildProgressTable([p("A")], [{ roundNumber: 1, pairings: [g("Z", "A", "BLACK_WIN")] }]);
    expect(t.rows[0].cells[0]).toMatchObject({ opponentId: "Z", opponentPosition: null, color: "black" });
    expect(formatProgressCell(t.rows[0].cells[0], COLORS)).toBe("s1");
  });

  it("row data: position 1..n, rating defaults to 0 for an unrated player, rank kept as given", () => {
    const t = buildProgressTable(
      [p("A", { rank: 1, score: 1, rating: 2100 }), p("B", { rank: 1, score: 1 })],
      [],
    );
    expect(t.rows.map((r) => [r.position, r.rating, r.rank, r.score])).toEqual([
      [1, 2100, 1, 1],
      [2, 0, 1, 1],
    ]);
  });
});

describe("formatProgressCell — colour labels", () => {
  it.each([
    [{ white: "w", black: "s" }, "2w1", "1s0"],
    [{ white: "W", black: "B" }, "2W1", "1B0"],
    [{ white: "أ", black: "ب" }, "2أ1", "1ب0"],
  ])("labels %j", (colors, a, b) => {
    const t = buildProgressTable([p("A"), p("B")], [{ roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN")] }]);
    expect(formatProgressCell(t.rows[0].cells[0], colors)).toBe(a);
    expect(formatProgressCell(t.rows[1].cells[0], colors)).toBe(b);
  });

  it("two-digit row numbers are printed in full (12w1)", () => {
    const players = Array.from({ length: 12 }, (_, i) => p(`p${i + 1}`));
    const t = buildProgressTable(players, [{ roundNumber: 1, pairings: [g("p1", "p12", "WHITE_WIN")] }]);
    expect(formatProgressCell(t.rows[0].cells[0], COLORS)).toBe("12w1");
    expect(formatProgressCell(t.rows[11].cells[0], COLORS)).toBe("1s0");
  });
});

describe("formatProgressPoints", () => {
  it.each([
    [0, "0"],
    [0.5, "½"],
    [1, "1"],
    [2.5, "2½"],
    [10.5, "10½"],
    [-0.5, "-½"],
    [-1.5, "-1½"],
    [-2, "-2"],
    [7, "7"],
    [0.25, "0.25"],
    [1.75, "1.75"],
    [0.1, "0.1"],
    [2.3, "2.3"],
  ])("%d → %j", (value, label) => {
    expect(formatProgressPoints(value)).toBe(label);
  });

  it("float noise near a half point still prints the ½ glyph", () => {
    expect(formatProgressPoints(0.1 + 0.2 + 0.2)).toBe("½");
  });
});

// ─── Team ──────────────────────────────────────────────────────────────────

const m = (h: string, a: string | null, hs: number, as: number, boards: { result: string; blackPlayerId: string | null }[] = []) => ({
  homeTeamId: h,
  awayTeamId: a,
  homeScore: hs,
  awayScore: as,
  boardPairings: boards,
});
const tt = (id: string, withdrawn = false) => ({
  teamId: id,
  name: `Team ${id}`,
  rank: 1,
  matchPoints: 0,
  gamePoints: 0,
  ...(withdrawn ? { withdrawn } : {}),
});
const ttexts = (t: TeamProgressTable) => t.rows.map((r) => r.cells.map(formatTeamProgressCell));

describe("team round robin, 3 teams, 4 boards, one bye per round", () => {
  // R1: A-B 3:1, C bye   R2: C-A 2:2, B bye   R3: B-C ½:3½, A bye
  const rounds: TeamProgressRoundInput[] = [
    { roundNumber: 1, teamPairings: [m("A", "B", 3, 1), m("C", null, 0, 0)] },
    { roundNumber: 2, teamPairings: [m("C", "A", 2, 2), m("B", null, 0, 0)] },
    { roundNumber: 3, teamPairings: [m("B", "C", 0.5, 3.5), m("A", null, 0, 0)] },
  ];
  const settings = {
    pairingsAccordingTo: "MATCH_POINTS_2_1_0" as const,
    matchPointsForBye: 1,
    pointsForBye: 0.5,
    boardCount: 4,
  };
  const t = buildTeamProgressTable([tt("A"), tt("C"), tt("B")], rounds, settings);

  it("prints every cell: '<opponent row> <own board points>', '+' for a bye", () => {
    expect(ttexts(t)).toEqual([
      ["3 3", "2 2", "+"],
      ["+", "1 2", "3 3½"],
      ["1 1", "+", "2 ½"],
    ]);
  });

  it("running match points (2-1-0) and board points, the bye worth 1 MP and 4 × ½ BP", () => {
    expect(t.rows.map((r) => r.cells.map((c) => [c.cumulativeMatchPoints, c.cumulativeGamePoints]))).toEqual([
      [[2, 3], [3, 5], [4, 7]],
      [[1, 2], [2, 4], [4, 7.5]],
      [[0, 1], [1, 3], [1, 3.5]],
    ]);
  });

  it("the match cell keeps both sides' board points", () => {
    expect(t.rows[2].cells[2]).toMatchObject({ gamePoints: 0.5, opponentGamePoints: 3.5, matchPoints: 0 });
  });

  it("on the 3-1-0 scale a won match is 3, a drawn match 1", () => {
    const t3 = buildTeamProgressTable([tt("A"), tt("C"), tt("B")], rounds, {
      ...settings,
      pairingsAccordingTo: "GAME_POINTS_3_1_0",
    });
    expect(t3.rows[0].cells.map((c) => c.matchPoints)).toEqual([3, 1, 1]);
  });

  it("on board points (GAME_POINTS_1_HALF_0) the 'match points' are the board points", () => {
    const tb = buildTeamProgressTable([tt("A"), tt("C"), tt("B")], rounds, {
      ...settings,
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    });
    expect(tb.rows[1].cells.map((c) => c.matchPoints)).toEqual([1, 2, 3.5]);
  });

  it("a bye worth 0 match points and 0 board points (e.g. matchPointsForBye 0)", () => {
    const t0 = buildTeamProgressTable([tt("A"), tt("C"), tt("B")], rounds, {
      ...settings,
      matchPointsForBye: 0,
      pointsForBye: 0,
    });
    expect(t0.rows[0].cells[2]).toMatchObject({ kind: "bye", matchPoints: 0, gamePoints: 0, cumulativeMatchPoints: 3 });
  });
});

describe("team corner cases", () => {
  const settings = {
    pairingsAccordingTo: "MATCH_POINTS_2_1_0" as const,
    matchPointsForBye: 2,
    pointsForBye: 1,
    boardCount: 4,
  };

  it("a team not paired in a round gets an empty 'absent' cell", () => {
    const t = buildTeamProgressTable([tt("A"), tt("B"), tt("C")], [
      { roundNumber: 1, teamPairings: [m("A", "B", 2.5, 1.5)] },
    ], settings);
    expect(ttexts(t)[2]).toEqual([""]);
    expect(t.rows[2].cells[0]).toMatchObject({ kind: "absent", cumulativeMatchPoints: 0 });
  });

  it("an opponent off the table prints only the board points", () => {
    const t = buildTeamProgressTable([tt("A")], [{ roundNumber: 1, teamPairings: [m("Z", "A", 1, 3)] }], settings);
    expect(ttexts(t)).toEqual([["3"]]);
  });

  it("a withdrawn team: a scheduled bye after its last match credits nothing", () => {
    const played = [{ result: "WHITE_WIN", blackPlayerId: "x" }];
    const rounds: TeamProgressRoundInput[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("W", "X", 2, 2, played)] },
      { roundNumber: 2, scheduled: true, teamPairings: [m("W", null, 0, 0)] },
    ];
    const t = buildTeamProgressTable([tt("X"), tt("W", true)], rounds, settings);
    expect(t.rows[1].cells.map((c) => [c.matchPoints, c.gamePoints])).toEqual([
      [1, 2],
      [0, 0],
    ]);
    expect(ttexts(t)[1]).toEqual(["1 2", "+"]);
    expect(t.rows[1].withdrawn).toBe(true);
  });

  it("a withdrawn team's match it did not come to after its last appearance credits nothing; the opponent keeps its win", () => {
    const played = [{ result: "DRAW", blackPlayerId: "x" }];
    // R2: W never came — every board a forfeit win for X facing an empty seat
    const noShow = [{ result: "BLACK_WIN_FORFEIT", blackPlayerId: null }];
    const rounds: TeamProgressRoundInput[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("W", "X", 2, 2, played)] },
      { roundNumber: 2, scheduled: true, teamPairings: [m("W", "X", 0, 4, noShow)] },
    ];
    const t = buildTeamProgressTable([tt("X"), tt("W", true)], rounds, settings);
    expect(t.rows[0].cells.map((c) => c.cumulativeMatchPoints)).toEqual([1, 3]);
    expect(t.rows[1].cells.map((c) => c.cumulativeMatchPoints)).toEqual([1, 1]);
  });

  it("team rows: position 1..n, standings figures copied", () => {
    const t = buildTeamProgressTable(
      [{ teamId: "A", name: "Schachfreunde Köln", rank: 2, matchPoints: 7, gamePoints: 19.5 }],
      [],
      settings,
    );
    expect(t.rows[0]).toEqual({
      position: 1,
      teamId: "A",
      name: "Schachfreunde Köln",
      rank: 2,
      matchPoints: 7,
      gamePoints: 19.5,
      cells: [],
    });
  });
});
