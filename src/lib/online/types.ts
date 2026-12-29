// Online play (docs/plans/online-play.md): the shapes the pure engine, the
// writers and the client share. No imports from the database client, so the
// browser can use them.

export type Seat = "WHITE" | "BLACK";

export type OnlineStatus = "ACTIVE" | "PAUSED" | "FINISHED" | "ABORTED";

export type Termination =
  | "CHECKMATE"
  | "STALEMATE"
  | "INSUFFICIENT"
  | "REPETITION"
  | "FIFTY_MOVES"
  | "AGREED"
  | "RESIGN"
  | "TIMEOUT"
  | "NO_SHOW"
  | "ADJUDICATED";

/** The results an online game can end with. */
export type OnlineResult =
  | "WHITE_WIN"
  | "BLACK_WIN"
  | "DRAW"
  | "WHITE_WIN_FORFEIT"
  | "BLACK_WIN_FORFEIT"
  | "DOUBLE_FORFEIT";

/** The clock columns of a game row. */
export interface ClockState {
  whiteMs: number;
  blackMs: number;
  incrementMs: number;
  /** When the side to move started thinking; null while paused or over. */
  turnStartedAt: Date | null;
}

/** What a client is sent about a game (players, arbiters). */
export interface OnlineGameView {
  id: string;
  version: number;
  status: OnlineStatus;
  startFen: string;
  moves: string[];
  whiteMs: number;
  blackMs: number;
  incrementMs: number;
  /** Epoch milliseconds; null while paused or over. */
  turnStartedAt: number | null;
  /** The server's clock when the view was built, for the client's offset. */
  serverNow: number;
  drawOfferBy: Seat | null;
  termination: Termination | null;
  result: OnlineResult | null;
  roundNumber: number;
  boardNumber: number;
  white: string;
  black: string;
  chess960: boolean;
}

export const otherSeat = (seat: Seat): Seat => (seat === "WHITE" ? "BLACK" : "WHITE");

/** The side to move after `ply` half-moves from a start position with `startTurn`. */
export function seatToMove(startTurn: Seat, ply: number): Seat {
  return ply % 2 === 0 ? startTurn : otherSeat(startTurn);
}

export function splitMoves(moves: string): string[] {
  return moves === "" ? [] : moves.split(" ");
}

export function splitClocks(clocks: string): number[] {
  return clocks === "" ? [] : clocks.split(" ").map(Number);
}

/** A chat message as clients see it. */
export interface OnlineChatView {
  id: string;
  sender: Seat | "ARBITER";
  text: string;
  /** ISO timestamp. */
  createdAt: string;
}

/** Which seats have a player connected right now. */
export interface OnlinePresence {
  WHITE: boolean;
  BLACK: boolean;
}
