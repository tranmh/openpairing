import { describe, expect, it } from "vitest";
import { INITIAL_FEN } from "chessops/fen";
import { applyMove, canWinOnTime, isPromotion, legalTargets, replay, startFenFor } from "../rules";

const START = startFenFor(null);

function play(startFen: string, moves: string[]) {
  const stored: string[] = [];
  let last = null as ReturnType<typeof applyMove> | null;
  for (const uci of moves) {
    last = applyMove(startFen, stored, uci);
    if (!last.ok) throw new Error(`illegal ${uci}`);
    stored.push(last.uci);
  }
  return { stored, last };
}

describe("startFenFor", () => {
  it("is the standard position without Chess960 and for position 518", () => {
    expect(startFenFor(null)).toBe(INITIAL_FEN);
    expect(startFenFor(518)).toBe(INITIAL_FEN);
  });

  it("is the drawn position for Chess960", () => {
    expect(startFenFor(0)).toMatch(/^bbqnnrkr\/pppppppp/);
  });
});

describe("applyMove", () => {
  it("accepts a legal move and names the mover", () => {
    const out = applyMove(START, [], "e2e4");
    expect(out).toMatchObject({ ok: true, uci: "e2e4", san: "e4", mover: "WHITE", termination: null });
  });

  it("refuses an illegal move, a move of the wrong side and nonsense", () => {
    expect(applyMove(START, [], "e2e5")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
    expect(applyMove(START, [], "e7e5")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
    expect(applyMove(START, [], "hello")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
  });

  it("refuses a move that leaves the own king in check", () => {
    const { stored } = play(START, ["e2e4", "e7e5", "d1h5", "b8c6", "h5f7"]);
    // Black is in check from the queen on f7; a7a6 does not answer it.
    expect(applyMove(START, stored, "a7a6")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
  });

  it("reports a corrupt stored move list", () => {
    expect(applyMove(START, ["e2e5"], "e7e5")).toEqual({ ok: false, code: "CORRUPT_GAME" });
    expect(applyMove("not a fen", [], "e2e4")).toEqual({ ok: false, code: "CORRUPT_GAME" });
  });

  it("ends the game by checkmate", () => {
    const { last } = play(START, ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"]);
    expect(last).toMatchObject({ ok: true, san: "Qxf7#", mover: "WHITE", termination: "CHECKMATE" });
  });

  it("stores standard castling as king takes rook, whichever way it is sent", () => {
    const opening = ["e2e4", "e7e5", "g1f3", "g8f6", "f1c4", "f8c5"];
    const { stored } = play(START, opening);
    const step = applyMove(START, stored, "e1g1");
    const rook = applyMove(START, stored, "e1h1");
    expect(step).toMatchObject({ ok: true, uci: "e1h1", san: "O-O" });
    expect(rook).toMatchObject({ ok: true, uci: "e1h1", san: "O-O" });
  });

  it("promotes with the piece asked for and refuses a promotion without one", () => {
    const fen = "8/P6k/8/8/8/8/7K/8 w - - 0 1";
    expect(applyMove(fen, [], "a7a8q")).toMatchObject({ ok: true, san: "a8=Q" });
    expect(applyMove(fen, [], "a7a8n")).toMatchObject({ ok: true, san: "a8=N" });
    expect(applyMove(fen, [], "a7a8")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
  });
});

describe("draws on the board", () => {
  it("stalemate", () => {
    const out = applyMove("7k/5Q2/8/8/8/8/8/K7 w - - 0 1", [], "f7g6");
    expect(out).toMatchObject({ ok: true, termination: "STALEMATE" });
  });

  it("insufficient material after a capture", () => {
    const out = applyMove("8/8/8/8/8/2k5/1p6/K7 w - - 0 1", [], "a1b2");
    expect(out).toMatchObject({ ok: false });
    const taken = applyMove("8/8/8/8/8/k7/1p6/K7 w - - 0 1", [], "a1b1");
    expect(taken).toMatchObject({ ok: true, termination: null });
    const bare = applyMove("8/8/8/8/8/8/1pk5/K7 w - - 0 1".replace("1pk5", "1p1k4"), [], "a1b2");
    expect(bare).toMatchObject({ ok: true, termination: "INSUFFICIENT" });
  });

  it("the third occurrence of a position", () => {
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    const { last: second } = play(START, shuffle);
    expect(second).toMatchObject({ termination: null });
    const { last: third } = play(START, [...shuffle, ...shuffle]);
    expect(third).toMatchObject({ termination: "REPETITION" });
  });

  it("does not count a position with other castling rights as the same", () => {
    // The king steps out and back: the position looks the same, the rights differ.
    const moves = ["e2e4", "e7e5", "e1e2", "e8e7", "e2e1", "e7e8", "g1f3", "g8f6", "f3g1", "f6g8"];
    const { last } = play(START, moves);
    expect(last).toMatchObject({ termination: null });
  });

  it("fifty moves without a capture or a pawn move", () => {
    const fen = "8/8/8/8/8/k7/8/KR6 w - - 99 80";
    expect(applyMove(fen, [], "b1b2")).toMatchObject({ ok: true, termination: "FIFTY_MOVES" });
    expect(applyMove("8/8/8/8/8/k7/8/KR6 w - - 98 80", [], "b1b2")).toMatchObject({ termination: null });
  });

  it("checkmate on the hundredth half-move is a win, not a draw", () => {
    const mate = applyMove("6k1/8/6K1/8/8/8/8/R7 w - - 99 80", [], "a1a8");
    expect(mate).toMatchObject({ termination: "CHECKMATE" });
  });
});

describe("Chess960", () => {
  // Position 0: BBQNNRKR — king g1, rooks f1 and h1.
  const fen = startFenFor(0);

  it("castles by king takes rook once the way is clear", () => {
    const game = replay(fen, []);
    expect(game).not.toBeNull();
    // Kingside castling: king g1, rook h1 → king g1, rook f1; needs f1 empty.
    expect(applyMove(fen, [], "g1h1")).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
  });

  it("castles in a position whose squares are free", () => {
    const open = "r3k2r/8/8/8/8/8/8/1R2K1R1 w GBkq - 0 1";
    expect(applyMove(open, [], "e1g1")).toMatchObject({ ok: true, uci: "e1g1", san: "O-O" });
    expect(applyMove(open, [], "e1b1")).toMatchObject({ ok: true, uci: "e1b1", san: "O-O-O" });
  });

  it("offers castling on the rook's square", () => {
    const open = "r3k2r/8/8/8/8/8/8/1R2K1R1 w GBkq - 0 1";
    const game = replay(open, []);
    const targets = game && legalTargets(game, true).get("e1");
    expect(targets).toEqual(expect.arrayContaining(["g1", "b1"]));
  });
});

describe("helpers", () => {
  it("offers the king's two-square step in standard chess", () => {
    const { stored } = play(START, ["e2e4", "e7e5", "g1f3", "g8f6", "f1c4", "f8c5"]);
    const game = replay(START, stored);
    expect(game && legalTargets(game, false).get("e1")).toEqual(expect.arrayContaining(["g1", "h1", "f1", "e2"]));
  });

  it("knows a promotion", () => {
    const game = replay("8/P6k/8/8/8/8/7K/8 w - - 0 1", []);
    expect(game && isPromotion(game, "a7", "a8")).toBe(true);
    expect(game && isPromotion(game, "h2", "h1")).toBe(false);
  });

  it("knows whether a side can still win on time", () => {
    const game = replay("8/8/8/8/8/k7/8/KR6 w - - 0 1", []);
    expect(game && canWinOnTime(game, "WHITE")).toBe(true);
    expect(game && canWinOnTime(game, "BLACK")).toBe(false);
  });
});
