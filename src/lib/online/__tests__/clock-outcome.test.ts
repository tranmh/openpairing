import { describe, expect, it } from "vitest";
import { clockAfterMove, deadlineOf, hasFlagged, initialClock, pauseClock, remainingMs, resumeClock } from "../clock";
import { boardResult, hasMoved, resignResult, resultTag, timeoutOutcome } from "../outcome";
import { buildPgn } from "../pgn";
import { startFenFor } from "../rules";
import { seatOf } from "../seat";
import { seatToMove, splitClocks, splitMoves } from "../types";

const T0 = new Date("2026-12-15T10:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

describe("clock", () => {
  it("starts both sides on the base time with White running", () => {
    const clock = initialClock(15, 10, T0);
    expect(clock).toEqual({ whiteMs: 900_000, blackMs: 900_000, incrementMs: 10_000, turnStartedAt: T0 });
    expect(remainingMs(clock, "WHITE", "WHITE", at(30))).toBe(870_000);
    expect(remainingMs(clock, "BLACK", "WHITE", at(30))).toBe(900_000);
    expect(deadlineOf(clock, "WHITE")).toEqual(at(900));
  });

  it("takes the used time off, adds the increment and starts the other side", () => {
    const after = clockAfterMove(initialClock(15, 10, T0), "WHITE", at(30));
    expect(after).toMatchObject({ whiteMs: 880_000, blackMs: 900_000, turnStartedAt: at(30), moverMs: 880_000 });
    expect(deadlineOf(after, "BLACK")).toEqual(at(930));
  });

  it("flags exactly when the time is used up", () => {
    const clock = initialClock(1, 0, T0);
    expect(hasFlagged(clock, "WHITE", at(59))).toBe(false);
    expect(hasFlagged(clock, "WHITE", at(60))).toBe(true);
    expect(remainingMs(clock, "WHITE", "WHITE", at(600))).toBe(0);
  });

  it("stops and restarts without losing or gaining time", () => {
    const paused = pauseClock(initialClock(5, 0, T0), "WHITE", at(100));
    expect(paused).toMatchObject({ whiteMs: 200_000, blackMs: 300_000, turnStartedAt: null });
    expect(deadlineOf(paused, "WHITE")).toBeNull();
    expect(hasFlagged(paused, "WHITE", at(100_000))).toBe(false);
    const resumed = resumeClock(paused, at(500));
    expect(remainingMs(resumed, "WHITE", "WHITE", at(510))).toBe(190_000);
  });
});

describe("outcome", () => {
  it("knows who has moved", () => {
    expect(hasMoved("WHITE", "WHITE", 0)).toBe(false);
    expect(hasMoved("WHITE", "WHITE", 1)).toBe(true);
    expect(hasMoved("BLACK", "WHITE", 1)).toBe(false);
    expect(hasMoved("BLACK", "WHITE", 2)).toBe(true);
  });

  it("gives a mate to the mover and every other board end as a draw", () => {
    expect(boardResult("CHECKMATE", "BLACK")).toBe("BLACK_WIN");
    expect(boardResult("STALEMATE", "BLACK")).toBe("DRAW");
    expect(boardResult("REPETITION", "WHITE")).toBe("DRAW");
  });

  it("is a forfeit when the flagged player never moved", () => {
    expect(timeoutOutcome({ flagged: "WHITE", flaggedHasMoved: false, opponentCanWin: true })).toEqual({
      termination: "NO_SHOW",
      result: "BLACK_WIN_FORFEIT",
    });
    expect(timeoutOutcome({ flagged: "BLACK", flaggedHasMoved: false, opponentCanWin: true })).toEqual({
      termination: "NO_SHOW",
      result: "WHITE_WIN_FORFEIT",
    });
  });

  it("is a win on time, or a draw against bare material", () => {
    expect(timeoutOutcome({ flagged: "BLACK", flaggedHasMoved: true, opponentCanWin: true })).toEqual({
      termination: "TIMEOUT",
      result: "WHITE_WIN",
    });
    expect(timeoutOutcome({ flagged: "BLACK", flaggedHasMoved: true, opponentCanWin: false })).toEqual({
      termination: "TIMEOUT",
      result: "DRAW",
    });
  });

  it("maps a resignation and the PGN tags", () => {
    expect(resignResult("WHITE")).toBe("BLACK_WIN");
    expect(resultTag("WHITE_WIN_FORFEIT")).toBe("1-0");
    expect(resultTag("BLACK_WIN")).toBe("0-1");
    expect(resultTag("DRAW")).toBe("1/2-1/2");
    expect(resultTag("DOUBLE_FORFEIT")).toBe("*");
    expect(resultTag(null)).toBe("*");
  });
});

describe("seat", () => {
  const game = { whitePlayerId: "w", blackPlayerId: "b" };

  it("finds the visitor's seat", () => {
    expect(seatOf(game, new Set(["w"]))).toBe("WHITE");
    expect(seatOf(game, new Set(["x", "b"]))).toBe("BLACK");
    expect(seatOf(game, new Set(["x"]))).toBeNull();
    expect(seatOf(game, new Set())).toBeNull();
  });

  it("gives no seat to a visitor who is both players", () => {
    expect(seatOf(game, new Set(["w", "b"]))).toBeNull();
  });
});

describe("stored lists", () => {
  it("splits moves and clocks, empty included", () => {
    expect(splitMoves("")).toEqual([]);
    expect(splitMoves("e2e4 e7e5")).toEqual(["e2e4", "e7e5"]);
    expect(splitClocks("")).toEqual([]);
    expect(splitClocks("880000 895000")).toEqual([880000, 895000]);
    expect(seatToMove("WHITE", 3)).toBe("BLACK");
  });
});

describe("buildPgn", () => {
  const base = {
    startFen: startFenFor(null),
    moves: ["e2e4", "e7e5", "g1f3"],
    clocks: [895_000, 890_500, 880_000],
    result: null,
    event: "Test Open",
    round: 2,
    board: 3,
    white: "Weiss, Anna",
    black: "Schwarz, Ben",
    timeControl: "900+10",
    date: new Date("2026-12-15T10:00:00Z"),
  };

  it("writes tags, moves and clocks", () => {
    const pgn = buildPgn(base);
    expect(pgn).toContain('[Event "Test Open"]');
    expect(pgn).toContain('[Round "2.3"]');
    expect(pgn).toContain('[Board "3"]');
    expect(pgn).toContain('[Date "2026.12.15"]');
    expect(pgn).toContain('[Result "*"]');
    expect(pgn).toContain("1. e4 { [%clk 0:14:55] } e5 { [%clk 0:14:50] } 2. Nf3 { [%clk 0:14:40] } *");
    expect(pgn).not.toContain("[FEN ");
  });

  it("writes the result and the Chess960 start position", () => {
    const pgn = buildPgn({ ...base, startFen: startFenFor(0), moves: [], clocks: [], result: "BLACK_WIN" });
    expect(pgn).toContain('[Result "0-1"]');
    expect(pgn).toContain('[Variant "Chess960"]');
    expect(pgn).toContain('[FEN "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1"]');
    expect(pgn.trim().endsWith("0-1")).toBe(true);
  });
});
