import { describe, expect, it } from "vitest";
import { decideControl, decideFlag, decideMove, decidePlayerAction, type GameColumns, type GamePatch } from "../decide";
import { startFenFor } from "../rules";

const T0 = new Date("2026-12-15T10:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

function newGame(over: Partial<GameColumns> = {}): GameColumns {
  const startFen = over.startFen ?? startFenFor(null);
  return {
    status: "ACTIVE",
    startFen,
    currentFen: startFen,
    moves: "",
    clocks: "",
    ply: 0,
    whiteMs: 60_000,
    blackMs: 60_000,
    incrementMs: 2_000,
    turnStartedAt: T0,
    drawOfferBy: null,
    ...over,
  };
}

const apply = (game: GameColumns, patch: GamePatch): GameColumns => ({ ...game, ...patch }) as GameColumns;

function patchOf(decision: ReturnType<typeof decideMove>): GamePatch {
  if (!decision.ok) throw new Error(`refused: ${decision.code}`);
  return decision.patch;
}

/** Play moves alternately, one second each. */
function playAll(game: GameColumns, moves: string[]): GameColumns {
  let g = game;
  moves.forEach((uci, i) => {
    g = apply(g, patchOf(decideMove(g, i % 2 === 0 ? "WHITE" : "BLACK", uci, at(i + 1))));
  });
  return g;
}

describe("decideMove", () => {
  it("writes the move, the clock and the next deadline", () => {
    const patch = patchOf(decideMove(newGame(), "WHITE", "e2e4", at(10)));
    expect(patch).toMatchObject({
      moves: "e2e4",
      clocks: "52000",
      ply: 1,
      whiteMs: 52_000,
      blackMs: 60_000,
      turnStartedAt: at(10),
      deadlineAt: at(70),
      drawOfferBy: null,
    });
    expect(patch.status).toBeUndefined();
  });

  it("refuses the side not to move, an illegal move and a game not running", () => {
    expect(decideMove(newGame(), "BLACK", "e7e5", at(1))).toEqual({ ok: false, code: "NOT_YOUR_TURN" });
    expect(decideMove(newGame(), "WHITE", "e2e5", at(1))).toEqual({ ok: false, code: "ILLEGAL_MOVE" });
    expect(decideMove(newGame({ status: "PAUSED", turnStartedAt: null }), "WHITE", "e2e4", at(1))).toEqual({
      ok: false,
      code: "GAME_NOT_ACTIVE",
    });
    expect(decideMove(newGame({ status: "FINISHED" }), "WHITE", "e2e4", at(1))).toEqual({ ok: false, code: "GAME_OVER" });
    expect(decideMove(newGame({ status: "ABORTED" }), "WHITE", "e2e4", at(1))).toEqual({ ok: false, code: "GAME_OVER" });
  });

  it("ends the game by mate with the clocks stopped", () => {
    const game = playAll(newGame(), ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"]);
    expect(game).toMatchObject({
      status: "FINISHED",
      termination: "CHECKMATE",
      result: "WHITE_WIN",
      turnStartedAt: null,
      deadlineAt: null,
      ply: 7,
    });
    expect(game.moves.split(" ")).toHaveLength(7);
    expect(game.clocks.split(" ")).toHaveLength(7);
  });

  it("ends the game on time when the move comes too late", () => {
    const game = playAll(newGame(), ["e2e4", "e7e5"]);
    const late = patchOf(decideMove(game, "WHITE", "g1f3", at(500)));
    expect(late).toMatchObject({ status: "FINISHED", termination: "TIMEOUT", result: "BLACK_WIN", whiteMs: 0 });
    expect(late.moves).toBeUndefined();
  });

  it("keeps the mover's own draw offer and drops the opponent's", () => {
    const own = patchOf(decideMove(newGame({ drawOfferBy: "WHITE" }), "WHITE", "e2e4", at(1)));
    expect(own.drawOfferBy).toBe("WHITE");
    const theirs = patchOf(decideMove(newGame({ drawOfferBy: "BLACK" }), "WHITE", "e2e4", at(1)));
    expect(theirs.drawOfferBy).toBeNull();
  });
});

describe("decideFlag", () => {
  it("does nothing while there is time", () => {
    expect(decideFlag(newGame(), at(59))).toEqual({ ok: false, code: "NOTHING_TO_DO" });
    expect(decideFlag(newGame({ status: "PAUSED", turnStartedAt: null }), at(9999))).toEqual({
      ok: false,
      code: "GAME_NOT_ACTIVE",
    });
  });

  it("is a forfeit for a player who never moved", () => {
    expect(patchOf(decideFlag(newGame(), at(60)))).toMatchObject({
      status: "FINISHED",
      termination: "NO_SHOW",
      result: "BLACK_WIN_FORFEIT",
    });
    const afterOne = playAll(newGame(), ["e2e4"]);
    expect(patchOf(decideFlag(afterOne, at(600)))).toMatchObject({ termination: "NO_SHOW", result: "WHITE_WIN_FORFEIT" });
  });

  it("is a loss on time once both have moved", () => {
    const game = playAll(newGame(), ["e2e4", "e7e5"]);
    expect(patchOf(decideFlag(game, at(600)))).toMatchObject({ termination: "TIMEOUT", result: "BLACK_WIN" });
  });

  it("is a draw when the opponent has only a king", () => {
    // White to move with king and rook, Black a bare king; ply 2 = both moved.
    const fen = "8/8/8/8/8/k7/8/KR6 w - - 0 1";
    const game = newGame({ startFen: fen, currentFen: fen, ply: 0 });
    const moved = apply(game, patchOf(decideMove(game, "WHITE", "b1b2", at(1))));
    const again = apply(moved, patchOf(decideMove(moved, "BLACK", "a3a4", at(2))));
    expect(patchOf(decideFlag(again, at(900)))).toMatchObject({ termination: "TIMEOUT", result: "DRAW" });
  });
});

describe("decidePlayerAction", () => {
  it("resigns", () => {
    expect(patchOf(decidePlayerAction(newGame(), "BLACK", "resign", at(5)))).toMatchObject({
      status: "FINISHED",
      termination: "RESIGN",
      result: "WHITE_WIN",
      whiteMs: 55_000,
      finishedAt: at(5),
    });
  });

  it("offers, declines and accepts a draw", () => {
    const offered = apply(newGame(), patchOf(decidePlayerAction(newGame(), "WHITE", "offer-draw", at(1))));
    expect(offered.drawOfferBy).toBe("WHITE");
    expect(decidePlayerAction(offered, "WHITE", "offer-draw", at(2))).toEqual({ ok: false, code: "NOTHING_TO_DO" });
    expect(decidePlayerAction(offered, "WHITE", "accept-draw", at(2))).toEqual({ ok: false, code: "NO_DRAW_OFFER" });
    expect(patchOf(decidePlayerAction(offered, "BLACK", "decline-draw", at(2)))).toEqual({ drawOfferBy: null });
    expect(patchOf(decidePlayerAction(offered, "BLACK", "accept-draw", at(2)))).toMatchObject({
      status: "FINISHED",
      termination: "AGREED",
      result: "DRAW",
    });
  });

  it("treats an offer from both sides as an agreement", () => {
    const offered = newGame({ drawOfferBy: "BLACK" });
    expect(patchOf(decidePlayerAction(offered, "WHITE", "offer-draw", at(2)))).toMatchObject({ result: "DRAW" });
  });

  it("refuses anything in a game that is over", () => {
    expect(decidePlayerAction(newGame({ status: "FINISHED" }), "WHITE", "resign", at(1))).toEqual({
      ok: false,
      code: "GAME_OVER",
    });
  });
});

describe("decideControl", () => {
  it("pauses and resumes without changing the time", () => {
    const paused = apply(newGame(), patchOf(decideControl(newGame(), { action: "pause" }, at(20))));
    expect(paused).toMatchObject({ status: "PAUSED", whiteMs: 40_000, blackMs: 60_000, turnStartedAt: null, deadlineAt: null });
    expect(decideControl(paused, { action: "pause" }, at(21))).toEqual({ ok: false, code: "GAME_NOT_ACTIVE" });
    const resumed = patchOf(decideControl(paused, { action: "resume" }, at(100)));
    expect(resumed).toEqual({ status: "ACTIVE", turnStartedAt: at(100), deadlineAt: at(140) });
    expect(decideControl(newGame(), { action: "resume" }, at(1))).toEqual({ ok: false, code: "NOT_PAUSED" });
  });

  it("sets the clocks of a running and of a paused game", () => {
    const running = patchOf(decideControl(newGame(), { action: "set-clocks", whiteMs: 30_000, blackMs: 45_000 }, at(7)));
    expect(running).toEqual({ whiteMs: 30_000, blackMs: 45_000, turnStartedAt: at(7), deadlineAt: at(37) });
    const paused = newGame({ status: "PAUSED", turnStartedAt: null });
    expect(patchOf(decideControl(paused, { action: "set-clocks", whiteMs: 1, blackMs: 2 }, at(7)))).toEqual({
      whiteMs: 1,
      blackMs: 2,
      turnStartedAt: null,
      deadlineAt: null,
    });
  });

  it("adjudicates and aborts", () => {
    expect(patchOf(decideControl(newGame(), { action: "adjudicate", result: "DRAW" }, at(3)))).toMatchObject({
      status: "FINISHED",
      termination: "ADJUDICATED",
      result: "DRAW",
    });
    const aborted = patchOf(decideControl(newGame(), { action: "abort" }, at(3)));
    expect(aborted).toMatchObject({ status: "ABORTED", deadlineAt: null, finishedAt: at(3) });
    expect(aborted.result).toBeUndefined();
    expect(decideControl(newGame({ status: "ABORTED" }), { action: "abort" }, at(4))).toEqual({ ok: false, code: "GAME_OVER" });
  });
});
