import { INITIAL_FEN } from "chessops/fen";
import type { OnlineGameView } from "@/lib/online/types";

/** An online game view with White to move at the start, clocks at 10 min + 5 s. */
export function gameView(over: Partial<OnlineGameView> = {}): OnlineGameView {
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
    roundNumber: 3,
    boardNumber: 2,
    white: "Anna",
    black: "Ben",
    chess960: false,
    ...over,
  };
}
