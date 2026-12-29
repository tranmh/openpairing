import { describe, it, expect } from "vitest";
import { spToBackRank, spToFen, fenToSp } from "../scharnagl";
import { resolveChess960Sp, type Chess960TournamentFields } from "../resolve";

/**
 * Chess960 as the arbiter sets the boards up: every one of the 960 starting
 * positions must be a legal Fischer Random start (FIDE Laws, Guidelines II:
 * bishops on opposite colours, king between the rooks, black mirrors white),
 * and the position shown for a board follows the tournament's draw mode.
 */

const ALL = Array.from({ length: 960 }, (_, sp) => sp);
const isLight = (file: number) => file % 2 === 1; // b1, d1, f1, h1 are light squares

describe("all 960 starting positions are legal Fischer Random starts", () => {
  const ranks = ALL.map((sp) => spToBackRank(sp));

  it("each rank has exactly K, Q, 2R, 2B, 2N", () => {
    for (const r of ranks) expect([...r].sort().join("")).toBe("BBKNNQRR");
  });

  it("the two bishops always stand on opposite colours", () => {
    for (const r of ranks) {
      const [b1, b2] = [r.indexOf("B"), r.lastIndexOf("B")];
      expect(isLight(b1)).not.toBe(isLight(b2));
    }
  });

  it("the king always stands between the two rooks", () => {
    for (const r of ranks) {
      const k = r.indexOf("K");
      expect(r.indexOf("R")).toBeLessThan(k);
      expect(r.lastIndexOf("R")).toBeGreaterThan(k);
    }
  });

  it("black's back rank mirrors white's in every FEN, white to move, pawns in place", () => {
    for (const sp of ALL) {
      const [board, side] = spToFen(sp).split(" ");
      const rows = board.split("/");
      expect(rows[0]).toBe(rows[7].toLowerCase());
      expect(rows[1]).toBe("pppppppp");
      expect(rows[6]).toBe("PPPPPPPP");
      expect(side).toBe("w");
    }
  });

  it("the castling field names the rook files of every position (kingside first)", () => {
    for (const sp of ALL) {
      const rank = spToBackRank(sp);
      const castling = spToFen(sp).split(" ")[2];
      const files = "abcdefgh";
      expect(castling).toBe(
        `${files[rank.lastIndexOf("R")].toUpperCase()}${files[rank.indexOf("R")].toUpperCase()}${files[rank.lastIndexOf("R")]}${files[rank.indexOf("R")]}`,
      );
    }
  });

  it("exactly 4 × 4 × 6 × 10 = 960 distinct arrangements, each reachable once", () => {
    expect(new Set(ranks).size).toBe(960);
  });

  it.each([
    [0, "BBQNNRKR"],
    [518, "RNBQKBNR"],
    [959, "RKRNNQBB"],
  ])("SP %i is %s", (sp, rank) => {
    expect(spToBackRank(sp)).toBe(rank);
  });

  it.each([-1, 960, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("SP %s is refused", (sp) => {
    expect(() => spToBackRank(sp)).toThrow(RangeError);
  });

  it("a FEN with white's rank in lower case is not a start position", () => {
    expect(fenToSp("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/rnbqkbnr w - - 0 1")).toBeNull();
  });

  it("a FEN with only seven ranks is refused", () => {
    expect(fenToSp("rnbqkbnr/pppppppp/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")).toBeNull();
  });
});

describe("which position the arbiter sees for a board", () => {
  const t = (over: Partial<Chess960TournamentFields>): Chess960TournamentFields => ({
    chess960: true,
    chess960Mode: "TOURNAMENT",
    chess960Sp: null,
    ...over,
  });

  it("TOURNAMENT mode: the one tournament position on every board of every round", () => {
    const tour = t({ chess960Sp: 959 });
    expect(resolveChess960Sp({ tournament: tour, round: { chess960Sp: 3 }, game: { chess960Sp: 4 } })).toBe(959);
    expect(resolveChess960Sp({ tournament: tour })).toBe(959);
  });

  it("ROUND mode with no round given: none (a page outside a round)", () => {
    expect(resolveChess960Sp({ tournament: t({ chess960Mode: "ROUND", chess960Sp: 10 }) })).toBeNull();
  });

  it("GAME mode: a bye row (never stamped) shows no position", () => {
    expect(resolveChess960Sp({ tournament: t({ chess960Mode: "GAME" }), round: { chess960Sp: 5 }, game: { chess960Sp: null } })).toBeNull();
  });

  it("turning Chess960 off hides a drawn position", () => {
    expect(resolveChess960Sp({ tournament: t({ chess960: false, chess960Sp: 518 }) })).toBeNull();
  });
});
