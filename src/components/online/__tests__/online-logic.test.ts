import { describe, expect, it } from "vitest";
import {
  availableActions,
  clockMs,
  drawOfferState,
  formatClockMs,
  gameReducer,
  hasVersionGap,
  INITIAL_GAME_STATE,
  isNewer,
  mergeChat,
  moveRows,
  optimisticMove,
  outcomeFor,
  resultLabel,
  runningSide,
  shownGame,
  statusKey,
  toMoveOf,
} from "../online-logic";
import { gameView } from "./fixtures";

describe("gameReducer", () => {
  it("takes a newer server view, sets the clock offset and drops the optimistic view", () => {
    const v1 = gameView();
    let s = gameReducer(INITIAL_GAME_STATE, { type: "server", view: v1, clientNow: 400 });
    expect(s.game).toBe(v1);
    expect(s.offset).toBe(600); // serverNow 1000 − clientNow 400
    const optimistic = optimisticMove(v1, "e2e4", 2_000)!;
    s = gameReducer(s, { type: "optimistic", view: optimistic });
    expect(shownGame(s)).toBe(optimistic);
    const v2 = gameView({ version: 2, moves: ["e2e4"], serverNow: 3_000 });
    s = gameReducer(s, { type: "server", view: v2, clientNow: 2_500 });
    expect(s.game).toBe(v2);
    expect(s.pending).toBeNull();
    expect(s.offset).toBe(500);
  });

  it("ignores an older or equal version (a late echo)", () => {
    const v2 = gameView({ version: 2 });
    const s = gameReducer(INITIAL_GAME_STATE, { type: "server", view: v2, clientNow: 0 });
    expect(gameReducer(s, { type: "server", view: gameView({ version: 2 }), clientNow: 0 })).toBe(s);
    expect(gameReducer(s, { type: "server", view: gameView({ version: 1 }), clientNow: 0 })).toBe(s);
  });

  it("rolls the optimistic move back", () => {
    const v1 = gameView();
    let s = gameReducer(INITIAL_GAME_STATE, { type: "server", view: v1, clientNow: 1_000 });
    s = gameReducer(s, { type: "optimistic", view: optimisticMove(v1, "e2e4", 1_000)! });
    s = gameReducer(s, { type: "rollback" });
    expect(shownGame(s)).toBe(v1);
    expect(gameReducer(s, { type: "rollback" })).toBe(s);
  });

  it("isNewer / hasVersionGap", () => {
    expect(isNewer(null, gameView())).toBe(true);
    expect(isNewer(gameView({ id: "a", version: 5 }), gameView({ id: "b", version: 1 }))).toBe(true);
    expect(hasVersionGap(gameView({ version: 1 }), gameView({ version: 2 }))).toBe(false);
    expect(hasVersionGap(gameView({ version: 1 }), gameView({ version: 3 }))).toBe(true);
    expect(hasVersionGap(null, gameView({ version: 3 }))).toBe(false);
  });
});

describe("clocks", () => {
  it("knows the side to move and the running clock", () => {
    expect(toMoveOf(gameView())).toBe("WHITE");
    expect(toMoveOf(gameView({ moves: ["e2e4"] }))).toBe("BLACK");
    expect(runningSide(gameView({ moves: ["e2e4"] }))).toBe("BLACK");
    expect(runningSide(gameView({ status: "PAUSED", turnStartedAt: null }))).toBeNull();
    expect(runningSide(gameView({ status: "FINISHED", turnStartedAt: null }))).toBeNull();
  });

  it("runs the clock of the side to move on the server's time", () => {
    const g = gameView({ turnStartedAt: 10_000 });
    // client 5 000 + offset 8 000 = server 13 000: White has used 3 s.
    expect(clockMs(g, "WHITE", 5_000, 8_000)).toBe(597_000);
    expect(clockMs(g, "BLACK", 5_000, 8_000)).toBe(600_000);
    expect(clockMs(g, "WHITE", 1_000_000, 0)).toBe(0);
  });

  it("formats with tenths under ten seconds", () => {
    expect(formatClockMs(600_000)).toBe("10:00");
    expect(formatClockMs(3_723_000)).toBe("1:02:03");
    expect(formatClockMs(10_000)).toBe("0:10");
    expect(formatClockMs(9_870)).toBe("9.8");
    expect(formatClockMs(450)).toBe("0.4");
    expect(formatClockMs(-5)).toBe("0.0");
  });
});

describe("optimisticMove", () => {
  it("plays the move, takes the time used and adds the increment", () => {
    const next = optimisticMove(gameView({ turnStartedAt: 1_000 }), "e2e4", 4_000)!;
    expect(next.moves).toEqual(["e2e4"]);
    expect(next.whiteMs).toBe(600_000 - 3_000 + 5_000);
    expect(next.blackMs).toBe(600_000);
    expect(next.turnStartedAt).toBe(4_000);
    expect(next.version).toBe(1);
  });

  it("stores castling as king takes rook, like the server", () => {
    const g = gameView({ moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"] });
    expect(optimisticMove(g, "e1g1", 1_000)!.moves.at(-1)).toBe("e1h1");
  });

  it("answers an opponent's draw offer with no, keeps one's own", () => {
    expect(optimisticMove(gameView({ drawOfferBy: "BLACK" }), "e2e4", 1_000)!.drawOfferBy).toBeNull();
    expect(optimisticMove(gameView({ drawOfferBy: "WHITE" }), "e2e4", 1_000)!.drawOfferBy).toBe("WHITE");
  });

  it("stops the clock on a mating move and refuses an illegal one", () => {
    const g = gameView({ moves: ["f2f3", "e7e5", "g2g4"] });
    expect(optimisticMove(g, "d8h4", 2_000)!.turnStartedAt).toBeNull();
    expect(optimisticMove(gameView(), "e2e5", 1_000)).toBeNull();
  });
});

describe("labels", () => {
  it("status line", () => {
    expect(statusKey(gameView(), "WHITE")).toBe("status.yourMove");
    expect(statusKey(gameView(), "BLACK")).toBe("status.opponentMove");
    expect(statusKey(gameView(), null)).toBe("status.whiteToMove");
    expect(statusKey(gameView({ moves: ["e2e4"] }), null)).toBe("status.blackToMove");
    expect(statusKey(gameView({ status: "PAUSED" }), "WHITE")).toBe("status.paused");
    expect(statusKey(gameView({ status: "FINISHED" }), "WHITE")).toBe("status.over");
    expect(statusKey(gameView({ status: "ABORTED" }), "WHITE")).toBe("status.aborted");
  });

  it("draw offer and actions", () => {
    expect(drawOfferState(gameView({ drawOfferBy: "BLACK" }), "WHITE")).toBe("incoming");
    expect(drawOfferState(gameView({ drawOfferBy: "WHITE" }), "WHITE")).toBe("sent");
    expect(drawOfferState(gameView({ drawOfferBy: "BLACK" }), null)).toBeNull();
    expect(availableActions(gameView(), "WHITE")).toEqual({ resign: true, offerDraw: true, answerDraw: false });
    expect(availableActions(gameView({ drawOfferBy: "BLACK" }), "WHITE")).toEqual({
      resign: true,
      offerDraw: false,
      answerDraw: true,
    });
    expect(availableActions(gameView({ status: "PAUSED" }), "WHITE")).toEqual({
      resign: true,
      offerDraw: false,
      answerDraw: false,
    });
    expect(availableActions(gameView({ status: "FINISHED" }), "WHITE").resign).toBe(false);
    expect(availableActions(gameView(), null).resign).toBe(false);
  });

  it("result and outcome", () => {
    expect(resultLabel("WHITE_WIN")).toBe("1-0");
    expect(resultLabel("BLACK_WIN")).toBe("0-1");
    expect(resultLabel("DRAW")).toBe("½-½");
    expect(resultLabel("WHITE_WIN_FORFEIT")).toBe("+/-");
    expect(resultLabel("BLACK_WIN_FORFEIT")).toBe("-/+");
    expect(resultLabel("DOUBLE_FORFEIT")).toBe("-/-");
    expect(resultLabel(null)).toBe("*");
    expect(outcomeFor("WHITE_WIN", "WHITE")).toBe("won");
    expect(outcomeFor("WHITE_WIN_FORFEIT", "BLACK")).toBe("lost");
    expect(outcomeFor("DRAW", "BLACK")).toBe("draw");
    expect(outcomeFor("BLACK_WIN", null)).toBeNull();
  });

  it("move rows", () => {
    expect(moveRows(["e4", "e5", "Nf3"], "WHITE")).toEqual([
      { number: 1, white: 0, black: 1 },
      { number: 2, white: 2, black: null },
    ]);
    expect(moveRows(["e5", "Nf3"], "BLACK")).toEqual([
      { number: 1, white: null, black: 0 },
      { number: 2, white: 1, black: null },
    ]);
    expect(moveRows([], "WHITE")).toEqual([]);
  });
});

describe("mergeChat", () => {
  it("adds each message once, in time order", () => {
    const a = { id: "a", sender: "WHITE" as const, text: "hi", createdAt: "2026-12-15T10:00:00.000Z" };
    const b = { id: "b", sender: "ARBITER" as const, text: "ok", createdAt: "2026-12-15T10:01:00.000Z" };
    expect(mergeChat([b], [a, b])).toEqual([a, b]);
  });
});
