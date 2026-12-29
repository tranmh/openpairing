import { describe, expect, it } from "vitest";
import { INITIAL_FEN } from "chessops/fen";
import { deriveBoardView, isLegalTarget, needsPromotion, uciFor } from "../board-view";
import type { OnlineGameView } from "../types";

function view(over: Partial<OnlineGameView> = {}): OnlineGameView {
  return {
    id: "g1",
    version: 1,
    status: "ACTIVE",
    startFen: INITIAL_FEN,
    moves: [],
    whiteMs: 600_000,
    blackMs: 600_000,
    incrementMs: 5_000,
    turnStartedAt: 1_000,
    serverNow: 1_000,
    drawOfferBy: null,
    termination: null,
    result: null,
    roundNumber: 1,
    boardNumber: 1,
    white: "Anna",
    black: "Ben",
    chess960: false,
    ...over,
  };
}

const ITALIAN = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"];

describe("deriveBoardView", () => {
  it("shows the start position with White to move", () => {
    const b = deriveBoardView(view(), "WHITE");
    expect(Object.keys(b.pieces)).toHaveLength(32);
    expect(b.pieces.e2).toBe("wP");
    expect(b.pieces.e8).toBe("bK");
    expect(b.pieces.d1).toBe("wQ");
    expect(b.toMove).toBe("WHITE");
    expect(b.ply).toBe(0);
    expect(b.atLive).toBe(true);
    expect(b.lastMove).toBeNull();
    expect(b.checkSquare).toBeNull();
    expect(b.corrupt).toBe(false);
  });

  it("gives the player to move their legal targets", () => {
    const b = deriveBoardView(view(), "WHITE");
    expect(b.targets.e2.sort()).toEqual(["e3", "e4"]);
    expect(b.targets.g1.sort()).toEqual(["f3", "h3"]);
    expect(b.targets.e1).toBeUndefined();
    expect(Object.keys(b.targets)).toHaveLength(10);
    expect(isLegalTarget(b, "e2", "e4")).toBe(true);
    expect(isLegalTarget(b, "e2", "e5")).toBe(false);
  });

  it("gives no targets to the other side, a spectator, a paused or finished game", () => {
    expect(deriveBoardView(view(), "BLACK").targets).toEqual({});
    expect(deriveBoardView(view(), null).targets).toEqual({});
    expect(deriveBoardView(view({ status: "PAUSED" }), "WHITE").targets).toEqual({});
    expect(deriveBoardView(view({ status: "FINISHED" }), "WHITE").targets).toEqual({});
  });

  it("follows the moves: last move, side to move, SAN list", () => {
    const b = deriveBoardView(view({ moves: ["e2e4", "e7e5", "g1f3"] }), "BLACK");
    expect(b.lastMove).toEqual({ from: "g1", to: "f3" });
    expect(b.toMove).toBe("BLACK");
    expect(b.sans).toEqual(["e4", "e5", "Nf3"]);
    expect(b.pieces.f3).toBe("wN");
    expect(b.targets.b8.sort()).toEqual(["a6", "c6"]);
  });

  it("shows an earlier ply without targets", () => {
    const b = deriveBoardView(view({ moves: ["e2e4", "e7e5"] }), "WHITE", 1);
    expect(b.ply).toBe(1);
    expect(b.atLive).toBe(false);
    expect(b.pieces.e4).toBe("wP");
    expect(b.pieces.e7).toBe("bP");
    expect(b.pieces.e5).toBeUndefined();
    expect(b.toMove).toBe("BLACK");
    expect(b.lastMove).toEqual({ from: "e2", to: "e4" });
    expect(b.targets).toEqual({});
    // White to move at ply 2 again, but the viewer looks at ply 0: no targets.
    expect(deriveBoardView(view({ moves: ["e2e4", "e7e5"] }), "WHITE", 0).targets).toEqual({});
  });

  it("treats an out-of-range ply as the live position", () => {
    const g = view({ moves: ["e2e4"] });
    expect(deriveBoardView(g, null, 9).ply).toBe(1);
    expect(deriveBoardView(g, null, -1).atLive).toBe(true);
    expect(deriveBoardView(g, null, null).atLive).toBe(true);
  });

  it("marks the king in check", () => {
    const b = deriveBoardView(view({ moves: ["f2f3", "e7e5", "g2g4", "d8h4"] }), "WHITE");
    expect(b.checkSquare).toBe("e1");
    expect(b.targets).toEqual({}); // checkmate: no legal move
    expect(deriveBoardView(view({ moves: ["e2e4"] }), "BLACK").checkSquare).toBeNull();
  });

  it("offers standard castling on the king's step and on the rook", () => {
    const b = deriveBoardView(view({ moves: ITALIAN }), "WHITE");
    expect(b.targets.e1).toEqual(expect.arrayContaining(["f1", "g1", "h1"]));
  });

  it("offers Chess960 castling on the rook only", () => {
    const b = deriveBoardView(view({ moves: ITALIAN, chess960: true }), "WHITE");
    expect(b.targets.e1).toContain("h1");
    expect(b.targets.e1).not.toContain("g1");
  });

  it("lists the promoting moves", () => {
    const b = deriveBoardView(view({ startFen: "8/P7/8/8/8/8/8/k6K w - - 0 1" }), "WHITE");
    expect(b.targets.a7).toEqual(["a8"]);
    expect(b.promotions).toEqual(["a7a8"]);
    expect(needsPromotion(b, "a7", "a8")).toBe(true);
    expect(needsPromotion(b, "h1", "g1")).toBe(false);
  });

  it("falls back to the start position for a move list that cannot be replayed", () => {
    const b = deriveBoardView(view({ moves: ["e2e5"] }), "WHITE");
    expect(b.corrupt).toBe(true);
    expect(b.pieces.e2).toBe("wP");
    expect(b.targets).toEqual({});
  });
});

describe("uciFor", () => {
  it("writes from, to and the promotion piece", () => {
    expect(uciFor("e2", "e4")).toBe("e2e4");
    expect(uciFor("a7", "a8", "q")).toBe("a7a8q");
    expect(uciFor("e1", "h1")).toBe("e1h1");
  });
});
