import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isFeedMessage,
  liveChessFeedToPgn,
  normalizeLiveChessFeed,
  parseLiveChessMessage,
  type LiveChessFeedParam,
} from "../protocol";

const CRAFTED = join(__dirname, "fixtures/crafted");
const load = (name: string) => readFileSync(join(CRAFTED, name), "utf-8");

describe("parseLiveChessMessage / isFeedMessage", () => {
  it("parses a JSON string and recognises a feed", () => {
    const msg = parseLiveChessMessage(load("feed-basic.json"));
    expect(isFeedMessage(msg)).toBe(true);
  });

  it("accepts an already-parsed object", () => {
    const obj = JSON.parse(load("feed-basic.json"));
    expect(isFeedMessage(parseLiveChessMessage(obj))).toBe(true);
  });

  it("returns null for malformed JSON and rejects non-feed messages", () => {
    expect(parseLiveChessMessage("{not json")).toBeNull();
    expect(isFeedMessage(parseLiveChessMessage(load("not-a-feed.json")))).toBe(false);
  });
});

describe("normalizeLiveChessFeed", () => {
  it("normalizes a live game with names, board, clocks", () => {
    const game = normalizeLiveChessFeed(load("feed-basic.json"))!;
    expect(game).not.toBeNull();
    expect(game.whiteName).toBe("Anderson, Paul");
    expect(game.blackName).toBe("Bergmann, Klara");
    expect(game.venueBoard).toBe(3);
    expect(game.resultTag).toBeNull(); // "*"
    expect(game.sanMoves).toEqual(["e4", "e5", "Nf3"]);
    expect(game.moveCount).toBe(3);
    // Last %clk per side: white after Nf3 = 1:29:30, black after e5 = 1:29:50.
    expect(game.whiteClockSec).toBe(1 * 3600 + 29 * 60 + 30);
    expect(game.blackClockSec).toBe(1 * 3600 + 29 * 60 + 50);
    expect(game.chess960Sp).toBe(518);
    expect(game.error).toBeNull();
  });

  it("carries the finished result through", () => {
    const game = normalizeLiveChessFeed(load("feed-result.json"))!;
    expect(game.resultTag).toBe("1-0");
    expect(game.sanMoves.at(-1)).toBe("Qxf7#");
    expect(game.venueBoard).toBe(1);
  });

  it("replays Chess960 FRC castling and derives the SP", () => {
    const game = normalizeLiveChessFeed(load("feed-chess960.json"))!;
    expect(game.chess960Sp).toBe(192);
    expect(game.sanMoves.filter((m) => m === "O-O")).toHaveLength(2);
    // After 1. Nh3 Nh6 2. O-O O-O (both sides castled kingside in SP 192).
    expect(game.currentFen).toBe("bbqnrrk1/pppppppp/7n/8/8/7N/PPPPPPPP/BBQNRRK1 w - - 4 3");
    // ms clocks → seconds (895000 ms = 895 s = 0:14:55).
    expect(game.whiteClockSec).toBe(880);
    expect(game.blackClockSec).toBe(871);
    expect(game.error).toBeNull();
  });

  it("supports ms `time` and seconds `clock`, and round-as-object", () => {
    const game = normalizeLiveChessFeed(load("feed-clock-ms.json"))!;
    expect(game.venueBoard).toBe(5);
    expect(game.whiteClockSec).toBe(5400); // 5_400_000 ms
    expect(game.blackClockSec).toBe(5390); // clock seconds
  });

  it("truncates at an illegal move and flags it without dropping the game", () => {
    const game = normalizeLiveChessFeed(load("feed-illegal-move.json"))!;
    expect(game.sanMoves).toEqual(["e4", "e5"]);
    expect(game.error).toContain("Ke3");
    expect(game.venueBoard).toBe(2);
  });

  it("handles a 0-move game at the starting position", () => {
    const game = normalizeLiveChessFeed(load("feed-no-moves.json"))!;
    expect(game.moveCount).toBe(0);
    expect(game.currentFen).toBe(game.startFen);
    expect(game.whiteName).toBe("Costa, Maria");
  });

  it("returns null for a non-feed message", () => {
    expect(normalizeLiveChessFeed(load("not-a-feed.json"))).toBeNull();
  });
});

describe("takeback / clock-only / reconnect diffs (via PGN identity)", () => {
  it("a takeback yields a shorter, distinct PGN", () => {
    const before = normalizeLiveChessFeed(load("feed-basic.json"))!;
    const after = normalizeLiveChessFeed(load("feed-takeback.json"))!;
    expect(after.moveCount).toBe(2);
    expect(before.moveCount).toBe(3);
    expect(after.pgn).not.toBe(before.pgn);
  });

  it("a clock-only update keeps moves but changes the PGN + clock", () => {
    const before = normalizeLiveChessFeed(load("feed-basic.json"))!;
    const after = normalizeLiveChessFeed(load("feed-clock-only.json"))!;
    expect(after.sanMoves).toEqual(before.sanMoves);
    expect(after.whiteClockSec).not.toBe(before.whiteClockSec);
    expect(after.pgn).not.toBe(before.pgn);
  });

  it("a reconnect (identical feed) produces an identical PGN — zero-write", () => {
    const a = normalizeLiveChessFeed(load("feed-basic.json"))!;
    const b = normalizeLiveChessFeed(load("feed-basic.json"))!;
    expect(a.pgn).toBe(b.pgn);
    expect(a.currentFen).toBe(b.currentFen);
  });
});

describe("liveChessFeedToPgn", () => {
  it("emits Board + Round sub-number and escapes quotes in names", () => {
    const param: LiveChessFeedParam = {
      round: 4,
      board: 2,
      result: "*",
      pairing: [{ lname: 'O"Hara', fname: "Sean" }, { lname: "Berg", fname: "Pieter" }],
      moves: [{ san: "e4" }],
    };
    const pgn = liveChessFeedToPgn(param);
    expect(pgn).toContain('[Round "4.2"]');
    expect(pgn).toContain('[Board "2"]');
    expect(pgn).toContain('[White "O\\"Hara, Sean"]');
    expect(pgn.trimEnd().endsWith("*")).toBe(true);
  });

  it("omits a missing player as ?", () => {
    const pgn = liveChessFeedToPgn({ board: 1, result: "*", pairing: [], moves: [] });
    expect(pgn).toContain('[White "?"]');
    expect(pgn).toContain('[Black "?"]');
  });
});
