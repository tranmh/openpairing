import { describe, it, expect } from "vitest";
import {
  spToBackRank,
  spToFen,
  fenToSp,
  isStandardStart,
  STANDARD_SP,
} from "../scharnagl";

// Anchor positions from the Scharnagl numbering scheme reference table:
// https://www.chessprogramming.org/Reinhard_Scharnagl (New Fischer Random
// Chess Numbering Scheme), cross-checked 2026-06-12 against
// https://en.wikipedia.org/wiki/Fischer_random_chess_numbering_scheme
const ANCHORS: Array<[number, string]> = [
  [0, "BBQNNRKR"],
  [518, "RNBQKBNR"], // classical chess
  [959, "RKRNNQBB"],
];

describe("spToBackRank", () => {
  it.each(ANCHORS)("SP %i -> %s", (sp, backRank) => {
    expect(spToBackRank(sp)).toBe(backRank);
  });

  it("throws on out-of-range or non-integer input", () => {
    expect(() => spToBackRank(-1)).toThrow();
    expect(() => spToBackRank(960)).toThrow();
    expect(() => spToBackRank(1.5)).toThrow();
    expect(() => spToBackRank(NaN)).toThrow();
  });

  it("produces 960 distinct legal arrangements", () => {
    const seen = new Set<string>();
    for (let sp = 0; sp < 960; sp++) {
      const rank = spToBackRank(sp);
      expect(rank).toMatch(/^[KQRBN]{8}$/);
      // exact piece multiset
      const counts: Record<string, number> = {};
      for (const ch of rank) counts[ch] = (counts[ch] ?? 0) + 1;
      expect(counts).toEqual({ K: 1, Q: 1, R: 2, B: 2, N: 2 });
      // king strictly between the rooks
      const king = rank.indexOf("K");
      const rook1 = rank.indexOf("R");
      const rook2 = rank.lastIndexOf("R");
      expect(rook1).toBeLessThan(king);
      expect(king).toBeLessThan(rook2);
      // bishops on opposite-colored squares
      const bishop1 = rank.indexOf("B");
      const bishop2 = rank.lastIndexOf("B");
      expect((bishop1 + bishop2) % 2).toBe(1);
      seen.add(rank);
    }
    expect(seen.size).toBe(960);
  });
});

describe("spToFen", () => {
  it("emits the classical start as Shredder-FEN for SP 518", () => {
    expect(spToFen(518)).toBe(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1",
    );
  });

  it("uses the rook files as castling letters (kingside first)", () => {
    // SP 959 = RKRNNQBB: rooks on a and c, king on b
    expect(spToFen(959)).toBe(
      "rkrnnqbb/pppppppp/8/8/8/8/PPPPPPPP/RKRNNQBB w CAca - 0 1",
    );
  });
});

describe("fenToSp", () => {
  it("is the inverse of spToFen for all 960 positions", () => {
    for (let sp = 0; sp < 960; sp++) {
      expect(fenToSp(spToFen(sp))).toBe(sp);
    }
  });

  it("accepts X-FEN style KQkq castling for the classical start", () => {
    expect(
      fenToSp("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"),
    ).toBe(518);
  });

  it("accepts a bare position without move counters", () => {
    expect(
      fenToSp("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha -"),
    ).toBe(518);
  });

  it("tolerates surrounding whitespace", () => {
    expect(fenToSp("  " + spToFen(0) + "  ")).toBe(0);
  });

  it.each([
    ["garbage", "not a fen"],
    ["empty", ""],
    ["wrong piece count", "rnbqkbnn/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNN w - - 0 1"],
    [
      "black rank not mirrored",
      "nrbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1",
    ],
    [
      "king outside the rooks",
      "krnbqnbr/pppppppp/8/8/8/8/PPPPPPPP/KRNBQNBR w - - 0 1",
    ],
    [
      "bishops on same color",
      "bnbrkqrn/pppppppp/8/8/8/8/PPPPPPPP/BNBRKQRN w - - 0 1",
    ],
    [
      "missing pawns",
      "rnbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1",
    ],
    [
      "non-empty middle",
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1",
    ],
    [
      "black to move",
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b HAha - 0 1",
    ],
    [
      "pawns on the back rank",
      "rnbqkbnp/pppppppr/8/8/8/8/RPPPPPPP/PNBQKBNR w - - 0 1",
    ],
  ])("rejects %s", (_label, fen) => {
    expect(fenToSp(fen)).toBeNull();
  });
});

describe("isStandardStart", () => {
  it("recognizes only SP 518", () => {
    expect(STANDARD_SP).toBe(518);
    expect(isStandardStart(518)).toBe(true);
    expect(isStandardStart(0)).toBe(false);
    expect(isStandardStart(959)).toBe(false);
  });
});
