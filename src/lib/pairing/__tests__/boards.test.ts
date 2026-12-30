/** Boards of individual rounds: fixed boards, one board per knockout match, moves without duplicates. */
import { describe, expect, it } from "vitest";
import { assignBoards, boardNotices, duplicateBoard, fixedBoardsOf, moveToBoard, seatPlannedRounds } from "../boards";
import type { PlannedPairing, PlannedRound } from "../round-generation/plan";

const t = (white: string, black: string | null) => ({ whitePlayerId: white, blackPlayerId: black });
const none = new Map<string, number>();

describe("assignBoards", () => {
  it("without fixed boards: 1..n in order", () => {
    expect(assignBoards([t("a", "b"), t("c", "d"), t("e", null)], none)).toEqual([1, 2, 3]);
  });
  it("the fixed board is kept, the others take the free ones", () => {
    expect(assignBoards([t("a", "b"), t("c", "d"), t("e", "f")], new Map([["f", 1]]))).toEqual([2, 3, 1]);
    expect(assignBoards([t("a", "b"), t("c", "d")], new Map([["a", 10]]))).toEqual([10, 1]);
  });
  it("two fixed boards at one table: the smaller; its other board stays free for the rest", () => {
    expect(assignBoards([t("a", "b"), t("c", "d")], new Map([["a", 5], ["b", 2]]))).toEqual([2, 1]);
  });
  it("a bye takes no fixed board", () => {
    expect(assignBoards([t("a", "b"), t("c", null)], new Map([["c", 1]]))).toEqual([1, 2]);
  });
});

describe("fixedBoardsOf", () => {
  it("a withdrawn player keeps none", () => {
    expect([...fixedBoardsOf([{ id: "a", boardNumberPair: 3 }, { id: "b", boardNumberPair: 4, active: false }, { id: "c" }])]).toEqual([["a", 3]]);
  });
});

const row = (white: string, black: string | null, board: number, slot?: number): PlannedPairing =>
  ({ whitePlayerId: white, blackPlayerId: black, boardNumber: board, result: "NOT_PLAYED", ...(slot ? { koBracketSlot: slot } : {}) }) as PlannedPairing;
const round = (pairings: PlannedPairing[], fields: object = {}) => ({ pairings, fields }) as unknown as PlannedRound;
const boards = (r: PlannedRound) => r.pairings.map((p) => p.boardNumber);

describe("seatPlannedRounds", () => {
  it("a Swiss round without fixed boards is the very same object", () => {
    const r = round([row("a", "b", 1), row("c", "d", 2)]);
    expect(seatPlannedRounds([r], none, false)[0]).toBe(r);
  });
  it("the games of a knockout match share one board", () => {
    const r = round([row("a", "b", 1, 1), row("b", "a", 2, 1), row("c", "d", 3, 2), row("d", "c", 4, 2)]);
    expect(boards(seatPlannedRounds([r], none, false)[0])).toEqual([1, 1, 2, 2]);
  });
  it("tiebreak games keep their board", () => {
    const r = round([row("a", "b", 7, 1)], { koTiebreakStage: "RAPID" });
    expect(boards(seatPlannedRounds([r], new Map([["a", 1]]), false)[0])).toEqual([7]);
  });
  it("rounds side by side never share a fixed board", () => {
    const [a, b] = seatPlannedRounds([round([row("a", "b", 1, 1)]), round([row("a", "c", 1, 1)])], new Map([["a", 4]]), true);
    expect([boards(a), boards(b)]).toEqual([[4], [1]]);
  });
});

describe("the final and the match for third place", () => {
  const row = (white: string, black: string, boardNumber = 1) =>
    ({ boardNumber, whitePlayerId: white, blackPlayerId: black, koBracketSlot: 1, koMatchNumber: 1, result: "NOT_PLAYED" }) as unknown as PlannedPairing;
  const round = (koBracketType: string, pairings: PlannedPairing[]) => ({ fields: { koBracketType }, pairings }) as unknown as PlannedRound;
  const boards = (rounds: PlannedRound[]) => rounds.map((r) => r.pairings.map((p) => p.boardNumber));
  const plan = () => [round("WINNER", [row("a", "b")]), round("THIRD_PLACE", [row("c", "d")])];
  it("stand in one list, on boards 1 and 2", () => {
    expect(boards(seatPlannedRounds(plan(), new Map(), true))).toEqual([[1], [2]]);
  });
  it("a fixed board stays; no board is given twice", () => {
    expect(boards(seatPlannedRounds(plan(), new Map([["c", 5]]), true))).toEqual([[1], [5]]);
    expect(boards(seatPlannedRounds(plan(), new Map([["a", 2]]), true))).toEqual([[2], [1]]);
  });
});

describe("boardNotices", () => {
  const p = (id: string) => ({ id, name: id });
  it("two fixed boards meet, or a fixed board is not the one played at", () => {
    const fixed = new Map([["a", 1], ["b", 2], ["c", 3]]);
    const rows = [
      { id: "g1", boardNumber: 1, whitePlayer: p("a"), blackPlayer: p("b") },
      { id: "g2", boardNumber: 4, whitePlayer: p("c"), blackPlayer: p("d") },
    ];
    expect(boardNotices(rows, fixed).map((n) => [n.pairingId, n.kind])).toEqual([["g1", "conflict"], ["g2", "elsewhere"]]);
  });
});

describe("moveToBoard", () => {
  const rows = [
    { id: "g1", boardNumber: 1, koBracketSlot: 1 },
    { id: "g2", boardNumber: 1, koBracketSlot: 1 },
    { id: "g3", boardNumber: 2, koBracketSlot: 2 },
  ];
  it("a match moves with all its games; the board taken changes places", () => {
    expect(moveToBoard(rows, "g3", 1)).toEqual({
      changes: [{ id: "g3", boardNumber: 1 }, { id: "g1", boardNumber: 2 }, { id: "g2", boardNumber: 2 }],
      swapped: true,
    });
    expect(moveToBoard(rows, "g1", 9)).toMatchObject({ swapped: false, changes: [{ boardNumber: 9 }, { boardNumber: 9 }] });
  });
  it("unknown game: null; its own board: nothing", () => {
    expect(moveToBoard(rows, "x", 1)).toBeNull();
    expect(moveToBoard(rows, "g1", 1)).toEqual({ changes: [], swapped: false });
  });
});

describe("duplicateBoard", () => {
  it("two tables on one board; a match's own games are no duplicate", () => {
    const r = (white: string, black: string, boardNumber: number) => ({ whitePlayerId: white, blackPlayerId: black, boardNumber });
    expect(duplicateBoard([r("a", "b", 1), r("b", "a", 1), r("c", "d", 2)])).toBeNull();
    expect(duplicateBoard([r("a", "b", 1), r("c", "d", 1)])).toBe(1);
  });
});
