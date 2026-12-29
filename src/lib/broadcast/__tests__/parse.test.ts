import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMultiGamePgn } from "../parse";

const CRAFTED = join(__dirname, "fixtures/crafted");

function load(name: string): string {
  return readFileSync(join(CRAFTED, name), "utf-8");
}

describe("parseMultiGamePgn", () => {
  it("parses multi-game PGN with tags, clocks, and results", () => {
    const games = parseMultiGamePgn(load("two-games-clk.pgn"));
    expect(games).toHaveLength(2);

    const [finished, live] = games;
    expect(finished.venueBoard).toBe(1);
    expect(finished.whiteName).toBe("Anderson, Paul");
    expect(finished.blackName).toBe("Bergmann, Klara");
    expect(finished.resultTag).toBe("1-0");
    expect(finished.moveCount).toBe(7);
    expect(finished.sanMoves).toEqual(["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"]);
    expect(finished.currentFen).toBe(
      "r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4",
    );
    // Last %clk per side: white 1:22:00, black 1:20:30.
    expect(finished.whiteClockSec).toBe(1 * 3600 + 22 * 60);
    expect(finished.blackClockSec).toBe(1 * 3600 + 20 * 60 + 30);
    expect(finished.error).toBeNull();

    expect(live.venueBoard).toBe(2);
    expect(live.resultTag).toBeNull(); // "*" = ongoing
    expect(live.moveCount).toBe(3);
    // %clk extracted even when sharing the comment with %emt.
    expect(live.whiteClockSec).toBe(1 * 3600 + 25 * 60);
    expect(live.blackClockSec).toBe(1 * 3600 + 28 * 60 + 45);
    expect(live.currentFen).toContain("rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b");
  });

  it("treats a standard start as Scharnagl SP 518", () => {
    const games = parseMultiGamePgn(load("two-games-clk.pgn"));
    expect(games[0].chess960Sp).toBe(518);
    expect(games[0].startFen).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  });

  it("drops only the truncated tail game of a mid-write fetch", () => {
    const games = parseMultiGamePgn(load("truncated-tail.pgn"));
    expect(games).toHaveLength(1);
    expect(games[0].venueBoard).toBe(1);
    expect(games[0].moveCount).toBe(4);
  });

  it("keeps a complete single game (Result tag present) intact", () => {
    const games = parseMultiGamePgn(load("result-update-before.pgn"));
    expect(games).toHaveLength(1);
    expect(games[0].resultTag).toBeNull();
    expect(games[0].moveCount).toBe(4);
  });

  it("replays Chess960 with FRC castling and derives the Scharnagl SP", () => {
    const games = parseMultiGamePgn(load("chess960-frc-castling.pgn"));
    expect(games).toHaveLength(1);
    const game = games[0];
    expect(game.chess960Sp).toBe(192);
    // chessops normalizes Shredder castling letters (HEhe) to X-FEN (KQkq).
    expect(game.startFen).toBe("bbqnrknr/pppppppp/8/8/8/8/PPPPPPPP/BBQNRKNR w KQkq - 0 1");
    expect(game.sanMoves.filter((m) => m === "O-O")).toHaveLength(2);
    expect(game.currentFen).toBe("bbqnrrk1/ppp1pppp/7n/3p4/3P4/7N/PPP1PPPP/BBQNRRK1 w - - 0 4");
    expect(game.error).toBeNull();
  });

  it("handles games without Board tags", () => {
    const games = parseMultiGamePgn(load("missing-board-tags.pgn"));
    expect(games).toHaveLength(2);
    expect(games[0].venueBoard).toBeNull();
    expect(games[1].venueBoard).toBeNull();
    expect(games[1].resultTag).toBe("1/2-1/2");
    expect(games[1].moveCount).toBe(8);
  });

  it("replays promotion and underpromotion", () => {
    const games = parseMultiGamePgn(load("promotion.pgn"));
    expect(games).toHaveLength(2);
    expect(games[0].sanMoves.at(-1)).toBe("bxa8=Q");
    expect(games[0].currentFen).toBe("Q1bqkb1r/p2npppp/5n2/8/8/8/PPPP1PPP/RNBQKBNR b KQk - 0 5");
    expect(games[1].sanMoves.at(-1)).toBe("bxa8=N");
    expect(games[1].currentFen).toBe("N1bqkb1r/p2npppp/5n2/8/8/8/PPPP1PPP/RNBQKBNR b KQk - 0 5");
    expect(games[0].error).toBeNull();
    expect(games[1].error).toBeNull();
  });

  it("parses a 0-move game at the starting position", () => {
    const games = parseMultiGamePgn(load("zero-move.pgn"));
    expect(games).toHaveLength(1);
    expect(games[0].moveCount).toBe(0);
    expect(games[0].currentFen).toBe(games[0].startFen);
    expect(games[0].resultTag).toBeNull();
  });

  it("truncates at an illegal move and flags it without discarding the game", () => {
    const games = parseMultiGamePgn(load("illegal-move.pgn"));
    expect(games).toHaveLength(1);
    expect(games[0].sanMoves).toEqual(["e4", "e5"]);
    expect(games[0].moveCount).toBe(2);
    expect(games[0].error).toContain("Ke3");
    expect(games[0].error).toContain("ply 3");
  });

  it("sees a result-tag-only update as a tag change", () => {
    const before = parseMultiGamePgn(load("result-update-before.pgn"))[0];
    const after = parseMultiGamePgn(load("result-update-after.pgn"))[0];
    expect(before.resultTag).toBeNull();
    expect(after.resultTag).toBe("0-1");
    expect(before.sanMoves).toEqual(after.sanMoves);
    expect(before.currentFen).toBe(after.currentFen);
  });

  it("falls back to the Round-tag sub-number for the venue board (Lichess convention)", () => {
    const games = parseMultiGamePgn('[Round "6.3"]\n[Result "*"]\n\n1. e4 *');
    expect(games[0].venueBoard).toBe(3);
    // Plain round number is not a board.
    expect(parseMultiGamePgn('[Round "6"]\n[Result "*"]\n\n1. e4 *')[0].venueBoard).toBeNull();
    // An explicit Board tag wins over the Round sub-number.
    expect(
      parseMultiGamePgn('[Round "6.3"]\n[Board "7"]\n[Result "*"]\n\n1. e4 *')[0].venueBoard,
    ).toBe(7);
  });

  it("returns [] for empty input", () => {
    expect(parseMultiGamePgn("")).toEqual([]);
    expect(parseMultiGamePgn("   \n\n  ")).toEqual([]);
  });

  it("flags an unparseable FEN tag instead of throwing", () => {
    const games = parseMultiGamePgn('[FEN "not-a-fen"]\n[Result "*"]\n\n1. e4 *');
    expect(games).toHaveLength(1);
    expect(games[0].error).toContain("invalid starting position");
    expect(games[0].moveCount).toBe(0);
  });
});
