// src/lib/reports/__tests__/knockout-progress.test.ts
import { describe, it, expect } from "vitest";
import {
  buildKnockoutProgressTable,
  formatKnockoutProgressCell,
  knockoutProgressColumnLabel,
  type KnockoutProgressGame,
  type KnockoutProgressRoundInput,
  type KnockoutProgressTable,
} from "../knockout-progress";
import { buildBracketRanking, gamePoints } from "@/lib/knockout/bracket-ranking";

/**
 * F-C3 (altbach-day follow-up): the progress table of a knockout — one column
 * per bracket round (tiebreak sub-rounds folded in), rows by the bracket
 * ranking, eliminated entrants' later cells empty.
 */

const LABELS = { white: "w", black: "b", tiebreak: (own: string, opp: string) => `TB ${own}–${opp}` };

function game(slot: number, a: string, b: string | null, result: string, matchNumber = 1): KnockoutProgressGame {
  const pts = b === null ? { white: 0, black: 0, open: 0 } : gamePoints(result);
  return { slot, matchNumber, a, b, aScore: pts.white, bScore: pts.black, open: pts.open, result };
}

function round(
  roundNumber: number,
  games: KnockoutProgressGame[],
  extra: Partial<KnockoutProgressRoundInput> = {},
): KnockoutProgressRoundInput {
  return {
    roundNumber,
    koBracketType: "WINNER",
    koRoundIndex: roundNumber - 1,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    games,
    ...extra,
  };
}

/** The ranks the arbiter standings give these rounds (the loader reads them through `loadBracketRanks`). */
function ranksOf(rounds: KnockoutProgressRoundInput[], double = false, mode: "SINGLE_FINAL" | "BRACKET_RESET" | null = null) {
  return new Map(
    buildBracketRanking({ rounds, koTotalRounds: null, doubleElimination: double, grandFinalMode: mode }).map((e) => [
      e.playerId,
      e.rank,
    ]),
  );
}

const entrants = (ids: string[], withdrawn: string[] = []) =>
  ids.map((id) => ({ id, name: id.toUpperCase(), ...(withdrawn.includes(id) ? { withdrawn: true } : {}) }));

const KNOCKOUT_T = (key: string, params?: Record<string, unknown>) => `ko:${key}${params ? JSON.stringify(params) : ""}`;
const REPORTS_T = (key: string, params?: Record<string, unknown>) => `rep:${key}${params ? JSON.stringify(params) : ""}`;
const labelsOf = (table: KnockoutProgressTable) =>
  table.columns.map((c) =>
    knockoutProgressColumnLabel(c, table, {
      knockout: KNOCKOUT_T as never,
      reports: REPORTS_T as never,
    }),
  );
const textOf = (table: KnockoutProgressTable) =>
  Object.fromEntries(table.rows.map((r) => [r.entrantId, r.cells.map((c) => formatKnockoutProgressCell(c, LABELS))]));

describe("single elimination with a third-place match", () => {
  // Seeds a..h: quarter-finals a-h, d-e, c-f, b-g (white = the better seed).
  const rounds = [
    round(1, [
      game(1, "a", "h", "WHITE_WIN"),
      game(2, "d", "e", "BLACK_WIN"),
      game(3, "c", "f", "WHITE_WIN_FORFEIT"),
      game(4, "b", "g", "WHITE_WIN"),
    ]),
    round(2, [game(1, "e", "a", "BLACK_WIN"), game(2, "c", "b", "DRAW")], {
      koManualResolutions: [{ slotNumber: 2, winnerId: "c" }],
    }),
    round(3, [game(1, "a", "c", "BLACK_WIN")]),
    round(4, [game(1, "e", "b", "WHITE_WIN")], { koBracketType: "THIRD_PLACE", koRoundIndex: 2 }),
  ];
  const table = buildKnockoutProgressTable({
    entrants: entrants(["a", "b", "c", "d", "e", "f", "g", "h"]),
    rounds,
    ranks: ranksOf(rounds),
    team: false,
    koTotalRounds: 3,
  });

  it("orders and ranks the rows by the bracket, the starting order within a rank", () => {
    expect(table.rows.map((r) => [r.entrantId, r.rank])).toEqual([
      ["c", 1],
      ["a", 2],
      ["e", 3],
      ["b", 4],
      ["d", 5],
      ["f", 5],
      ["g", 5],
      ["h", 5],
    ]);
    expect(table.rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("has one column per bracket round, labelled by its bracket position", () => {
    expect(table.columns.map((c) => c.roundNumber)).toEqual([1, 2, 3, 4]);
    expect(table.doubleElimination).toBe(false);
    expect(table.winnerRounds).toBe(3);
    expect(labelsOf(table)).toEqual([
      "ko:roundLabel.quarterFinal",
      "ko:roundLabel.semiFinal",
      "ko:roundLabel.final",
      "ko:roundLabel.thirdPlace",
    ]);
  });

  it("names the opponent by row, the colour and the result; a forfeit without colour; later cells of the eliminated empty", () => {
    expect(textOf(table)).toEqual({
      c: ["6+", "4w½", "2b1", ""],
      a: ["8w1", "3b1", "1w0", ""],
      e: ["5b1", "2w0", "", "4w1"],
      b: ["7w1", "1b½", "", "3b0"],
      d: ["3w0", "", "", ""],
      f: ["1-", "", "", ""],
      g: ["4b0", "", "", ""],
      h: ["2b0", "", "", ""],
    });
  });

  it("marks each match won or lost; the level semi-final the arbiter decided counts for the player picked", () => {
    const c = table.rows.find((r) => r.entrantId === "c")!;
    const b = table.rows.find((r) => r.entrantId === "b")!;
    expect(c.cells.map((cell) => cell.outcome)).toEqual(["won", "won", "won", null]);
    expect(b.cells.map((cell) => cell.outcome)).toEqual(["won", "lost", null, "lost"]);
    expect(c.cells[0]).toMatchObject({ kind: "match", color: null, result: "+", games: 1 });
  });
});

describe("byes and withdrawn entrants", () => {
  const rounds = [
    round(1, [game(1, "a", null, "BYE"), game(2, "b", "c", "WHITE_WIN")]),
    round(2, [game(1, "a", "b", "NOT_PLAYED")]),
  ];
  const table = buildKnockoutProgressTable({
    entrants: entrants(["a", "b", "c"], ["c"]),
    rounds,
    ranks: ranksOf(rounds),
    team: false,
  });

  it("a bye is '+', an open match has no result and stays open", () => {
    const a = table.rows.find((r) => r.entrantId === "a")!;
    expect(a.cells.map((c) => c.kind)).toEqual(["bye", "match"]);
    expect(a.cells[1]).toMatchObject({ outcome: "open", games: 0, result: "" });
    expect(textOf(table).a).toEqual(["+", "2"]);
  });

  it("keeps the withdrawn flag", () => {
    expect(table.rows.find((r) => r.entrantId === "c")).toMatchObject({ withdrawn: true, rank: 3 });
  });
});

describe("a match of several games with tiebreak sub-rounds", () => {
  // The final of two games: 1–1, then a rapid round (1–1) and an Armageddon draw (black wins).
  const rounds = [
    round(1, [game(1, "a", "b", "WHITE_WIN", 1), game(1, "b", "a", "WHITE_WIN", 2)], { koRoundIndex: 0 }),
    round(
      2,
      [game(1, "a", "b", "WHITE_WIN", 1), game(1, "b", "a", "WHITE_WIN", 2)],
      { koRoundIndex: 0, koTiebreakStage: "RAPID", koParentRoundNumber: 1 },
    ),
    round(3, [game(1, "a", "b", "DRAW", 1)], { koRoundIndex: 0, koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 2 }),
  ];
  const table = buildKnockoutProgressTable({
    entrants: entrants(["a", "b"]),
    rounds,
    ranks: ranksOf(rounds),
    team: false,
    koTotalRounds: 1,
  });

  it("folds the tiebreak sub-rounds into the round's column", () => {
    expect(table.columns).toEqual([{ roundNumber: 1, roundNumbers: [1, 2, 3], koBracketType: "WINNER", koRoundIndex: 0 }]);
    expect(labelsOf(table)).toEqual(["ko:roundLabel.final"]);
  });

  it("shows the match score of several games and the tiebreak score; the Armageddon draw goes to black", () => {
    expect(table.rows.map((r) => r.entrantId)).toEqual(["b", "a"]);
    expect(textOf(table)).toEqual({ b: ["2 1–1 TB 1½–1½"], a: ["1 1–1 TB 1½–1½"] });
    expect(table.rows.map((r) => r.cells[0].outcome)).toEqual(["won", "lost"]);
    expect(table.rows[0].cells[0]).toMatchObject({ games: 2, color: null, tiebreakScore: 1.5, opponentTiebreakScore: 1.5 });
  });
});

describe("best of three decided 2–0", () => {
  it("counts the two games played; game 3, never played, is not a game", () => {
    const rounds = [
      round(1, [game(1, "a", "b", "WHITE_WIN", 1), game(1, "b", "a", "BLACK_WIN", 2), game(1, "a", "b", "NOT_PLAYED", 3)]),
    ];
    const table = buildKnockoutProgressTable({ entrants: entrants(["a", "b"]), rounds, ranks: ranksOf(rounds), team: false });
    expect(textOf(table)).toEqual({ a: ["2 2–0"], b: ["1 0–2"] });
    expect(table.rows[0].cells[0]).toMatchObject({ games: 2, outcome: "won", tiebreakScore: null });
  });
});

describe("double elimination", () => {
  // Four players: W-R1 a-d, b-c; L-R1 the two losers; W-R2 the winners;
  // L-R2 the W-R2 loser vs the L-R1 winner; the grand final; the reset.
  const rounds = [
    round(1, [game(1, "a", "d", "WHITE_WIN"), game(2, "b", "c", "WHITE_WIN")], { koBracketType: "WINNER", koRoundIndex: 0 }),
    round(2, [game(1, "d", "c", "WHITE_WIN")], { koBracketType: "LOSER", koRoundIndex: 0 }),
    round(3, [game(1, "a", "b", "WHITE_WIN")], { koBracketType: "WINNER", koRoundIndex: 1 }),
    round(4, [game(1, "b", "d", "WHITE_WIN")], { koBracketType: "LOSER", koRoundIndex: 1 }),
    round(5, [game(1, "a", "b", "BLACK_WIN")], { koBracketType: "GRAND_FINAL", koRoundIndex: 0 }),
    round(6, [game(1, "a", "b", "BLACK_WIN")], { koBracketType: "GRAND_FINAL_RESET", koRoundIndex: 0 }),
  ];

  it.each(["SINGLE_FINAL", "BRACKET_RESET"] as const)("%s: winner / loser rounds labelled, rows by the bracket", (mode) => {
    const shown = mode === "SINGLE_FINAL" ? rounds.slice(0, 5) : rounds;
    const table = buildKnockoutProgressTable({
      entrants: entrants(["a", "b", "c", "d"]),
      rounds: shown,
      ranks: ranksOf(shown, true, mode),
      team: false,
      doubleElimination: true,
    });
    expect(table.doubleElimination).toBe(true);
    expect(labelsOf(table)).toEqual([
      'rep:progressKoWinnerRound{"n":1}',
      'rep:progressKoLoserRound{"n":1}',
      'rep:progressKoWinnerRound{"n":2}',
      'rep:progressKoLoserRound{"n":2}',
      "ko:roundLabel.grandFinal",
      ...(mode === "BRACKET_RESET" ? ["ko:roundLabel.grandFinalReset"] : []),
    ]);
    // The loser-bracket champion wins the grand final (and the reset): champion.
    expect(table.rows.map((r) => [r.entrantId, r.rank])).toEqual([
      ["b", 1],
      ["a", 2],
      ["d", 3],
      ["c", 4],
    ]);
    const text = textOf(table);
    // A player is empty in the other bracket's rounds and after going out.
    expect(text.b).toEqual(["4w1", "", "2b0", "3w1", "2b1", ...(mode === "BRACKET_RESET" ? ["2b1"] : [])]);
    expect(text.c).toEqual(["1b0", "3b0", "", "", "", ...(mode === "BRACKET_RESET" ? [""] : [])]);
    expect(text.d).toEqual(["2b0", "4w1", "", "1b0", "", ...(mode === "BRACKET_RESET" ? [""] : [])]);
  });

  it("a loser round alone in a bracket still makes it double elimination", () => {
    const table = buildKnockoutProgressTable({
      entrants: entrants(["a", "b", "c", "d"]),
      rounds: rounds.slice(0, 2),
      ranks: ranksOf(rounds.slice(0, 2), true),
      team: false,
    });
    expect(table.doubleElimination).toBe(true);
  });
});

describe("team knockout (KNOCKOUT_TEAM)", () => {
  const teamGame = (slot: number, a: string, b: string | null, aScore: number, bScore: number): KnockoutProgressGame => ({
    slot,
    matchNumber: 1,
    a,
    b,
    aScore,
    bScore,
    open: 0,
  });
  const rounds = [
    round(1, [teamGame(1, "t1", "t4", 3, 1), teamGame(2, "t2", "t3", 1.5, 2.5)]),
    round(2, [teamGame(1, "t1", "t3", 2, 2)], { koManualResolutions: [{ slotNumber: 1, winnerId: "t3" }] }),
  ];
  const table = buildKnockoutProgressTable({
    entrants: entrants(["t1", "t2", "t3", "t4"]),
    rounds,
    ranks: ranksOf(rounds),
    team: true,
    koTotalRounds: 2,
  });

  it("shows the board points of each match, no colour; the arbiter's pick decides the level final", () => {
    expect(table.rows.map((r) => [r.entrantId, r.rank])).toEqual([
      ["t3", 1],
      ["t1", 2],
      ["t2", 3],
      ["t4", 3],
    ]);
    expect(textOf(table)).toEqual({
      t3: ["3 2½–1½", "2 2–2"],
      t1: ["4 3–1", "1 2–2"],
      t2: ["1 1½–2½", ""],
      t4: ["2 1–3", ""],
    });
    expect(table.rows[0].cells.map((c) => c.outcome)).toEqual(["won", "won"]);
    expect(labelsOf(table)).toEqual(["ko:roundLabel.semiFinal", "ko:roundLabel.final"]);
  });
});

describe("placement bracket (a stage of a pipeline)", () => {
  const rounds = [
    round(1, [game(1, "a", "d", "WHITE_WIN"), game(2, "b", "c", "BLACK_WIN")], { koBracketType: "PLACEMENT", koRoundIndex: 0 }),
    round(2, [game(1, "a", "c", "WHITE_WIN"), game(2, "d", "b", "DRAW")], {
      koBracketType: "PLACEMENT",
      koRoundIndex: 1,
      koManualResolutions: [{ slotNumber: 2, winnerId: "b" }],
    }),
  ];
  const ranks = new Map([
    ["a", 1],
    ["c", 2],
    ["b", 3],
    ["d", 4],
  ]);
  const table = buildKnockoutProgressTable({ entrants: entrants(["a", "b", "c", "d"]), rounds, ranks, team: false });

  it("every entrant plays every round; the columns are placement rounds", () => {
    expect(labelsOf(table)).toEqual(['ko:roundLabel.placementRound{"n":1}', 'ko:roundLabel.placementRound{"n":2}']);
    expect(textOf(table)).toEqual({
      a: ["4w1", "2w1"],
      c: ["3b1", "1b0"],
      b: ["2w0", "4b½"],
      d: ["1b0", "3w½"],
    });
    expect(table.rows.find((r) => r.entrantId === "b")!.cells[1].outcome).toBe("won");
  });
});

describe("rounds without a bracket index", () => {
  it("count by their place among the rounds of their bracket", () => {
    const rounds = [
      round(1, [game(1, "a", "b", "WHITE_WIN"), game(2, "c", "d", "WHITE_WIN")], { koBracketType: null, koRoundIndex: null }),
      round(2, [game(1, "a", "c", "WHITE_WIN")], { koBracketType: null, koRoundIndex: null }),
    ];
    const table = buildKnockoutProgressTable({ entrants: entrants(["a", "b", "c", "d"]), rounds, ranks: ranksOf(rounds), team: false });
    expect(table.columns.map((c) => c.koRoundIndex)).toEqual([0, 1]);
    expect(labelsOf(table)).toEqual(["ko:roundLabel.semiFinal", "ko:roundLabel.final"]);
  });
});

describe("an entrant without a rank or a game", () => {
  it("is left out; one in a game without a rank goes last", () => {
    const rounds = [round(1, [game(1, "a", "b", "WHITE_WIN")])];
    const table = buildKnockoutProgressTable({
      entrants: entrants(["a", "b", "x"]),
      rounds,
      ranks: new Map([["a", 1]]),
      team: false,
    });
    expect(table.rows.map((r) => [r.entrantId, r.rank])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });

  it("no completed round: no columns, no rows", () => {
    const table = buildKnockoutProgressTable({ entrants: entrants(["a", "b"]), rounds: [], ranks: new Map(), team: false });
    expect(table).toMatchObject({ columns: [], rows: [] });
  });
});
