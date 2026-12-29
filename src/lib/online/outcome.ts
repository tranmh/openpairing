// How an online game's end becomes the result the tournament counts. Pure.

import type { OnlineResult, Seat, Termination } from "./types";

const win = (seat: Seat): OnlineResult => (seat === "WHITE" ? "WHITE_WIN" : "BLACK_WIN");
const forfeitWin = (seat: Seat): OnlineResult => (seat === "WHITE" ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT");

/** Has `seat` made a move in a game of `ply` half-moves that `startTurn` began? */
export function hasMoved(seat: Seat, startTurn: Seat, ply: number): boolean {
  return ply >= (seat === startTurn ? 1 : 2);
}

/** The result of a game the position itself ended. `mover` made the last move. */
export function boardResult(termination: Termination, mover: Seat): OnlineResult {
  return termination === "CHECKMATE" ? win(mover) : "DRAW";
}

export interface TimeoutFacts {
  /** The side whose time ran out. */
  flagged: Seat;
  /** Did the flagged side ever make a move? */
  flaggedHasMoved: boolean;
  /** Can the other side still give mate with its material? */
  opponentCanWin: boolean;
}

/**
 * A clock that ran out. A player who never moved did not come: the opponent
 * wins by forfeit (no game was played). Otherwise the opponent wins, unless
 * no series of legal moves could give mate — then it is a draw.
 */
export function timeoutOutcome(facts: TimeoutFacts): { termination: Termination; result: OnlineResult } {
  const opponent: Seat = facts.flagged === "WHITE" ? "BLACK" : "WHITE";
  if (!facts.flaggedHasMoved) return { termination: "NO_SHOW", result: forfeitWin(opponent) };
  return { termination: "TIMEOUT", result: facts.opponentCanWin ? win(opponent) : "DRAW" };
}

export const resignResult = (resigner: Seat): OnlineResult => win(resigner === "WHITE" ? "BLACK" : "WHITE");

/** The PGN result tag of a result. */
export function resultTag(result: OnlineResult | null): "1-0" | "0-1" | "1/2-1/2" | "*" {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
      return "1-0";
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return "0-1";
    case "DRAW":
      return "1/2-1/2";
    default:
      return "*";
  }
}

/** The results an arbiter may adjudicate a game with. */
export const ADJUDICATION_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
] as const satisfies readonly OnlineResult[];
