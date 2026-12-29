// The chess rules of an online game, on chessops (no hand-written move
// generation). Pure and client-safe: the server validates a move with
// `applyMove`, the browser derives the board, the legal targets and the move
// list from the same replay.

import { pawnAttacks } from "chessops/attacks";
import { Chess, normalizeMove } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { INITIAL_FEN, makeBoardFen, makeCastlingFen, makeFen, parseFen } from "chessops/fen";
import { makeSanAndPlay } from "chessops/san";
import type { Move } from "chessops/types";
import { makeSquare, makeUci, opposite, parseUci } from "chessops/util";
import { spToFen, STANDARD_SP } from "@/lib/chess960/scharnagl";
import type { Seat, Termination } from "./types";

/** The start position of a game: the standard one, or a Chess960 position. */
export function startFenFor(chess960Sp: number | null): string {
  return chess960Sp === null || chess960Sp === STANDARD_SP ? INITIAL_FEN : spToFen(chess960Sp);
}

export const isChess960Start = (startFen: string): boolean => startFen !== INITIAL_FEN;

export interface ReplayedPly {
  uci: string;
  san: string;
  from: string;
  to: string;
  /** FEN after the move. */
  fen: string;
}

export interface Replay {
  pos: Chess;
  plies: ReplayedPly[];
  startTurn: Seat;
  /** How often each position occurred, by `repetitionKey`. */
  seen: Map<string, number>;
}

const seatOfColor = (color: "white" | "black"): Seat => (color === "white" ? "WHITE" : "BLACK");

function positionFromFen(fen: string): Chess | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const pos = Chess.fromSetup(setup.value);
  return pos.isErr ? null : pos.value;
}

/**
 * What makes two positions "the same" for the repetition rule: the pieces,
 * the side to move, the castling rights and an en passant capture that can
 * really be made (a double step nobody can take is not a difference).
 */
export function repetitionKey(pos: Chess): string {
  let ep = "-";
  const square = pos.epSquare;
  if (square !== undefined) {
    const takers = pawnAttacks(opposite(pos.turn), square)
      .intersect(pos.board.pawn)
      .intersect(pos.board[pos.turn]);
    for (const from of takers) {
      if (pos.dests(from).has(square)) {
        ep = makeSquare(square);
        break;
      }
    }
  }
  return `${makeBoardFen(pos.board)} ${pos.turn} ${makeCastlingFen(pos.board, pos.castles.castlingRights)} ${ep}`;
}

/** A move as the engine names it: castling is "king takes own rook". */
function legalMove(pos: Chess, uci: string): Move | null {
  const parsed = parseUci(uci);
  if (!parsed || !("from" in parsed)) return null;
  // A standard castling move may come as the king's two-square step.
  const move = normalizeMove(pos, parsed);
  return pos.isLegal(move) ? move : null;
}

/**
 * Replay a move list from its start position. Returns null when the start
 * position or a move is not legal — a stored game never is, so a caller
 * treats null as a corrupt row.
 */
export function replay(startFen: string, moves: readonly string[]): Replay | null {
  const pos = positionFromFen(startFen);
  if (!pos) return null;
  const startTurn = seatOfColor(pos.turn);
  const seen = new Map<string, number>([[repetitionKey(pos), 1]]);
  const plies: ReplayedPly[] = [];
  for (const uci of moves) {
    const move = legalMove(pos, uci);
    if (!move || !("from" in move)) return null;
    const from = makeSquare(move.from);
    const to = makeSquare(move.to);
    const normalized = makeUci(move);
    const san = makeSanAndPlay(pos, move);
    const key = repetitionKey(pos);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    plies.push({ uci: normalized, san, from, to, fen: makeFen(pos.toSetup()) });
  }
  return { pos, plies, startTurn, seen };
}

/** How the position on the board ends the game, if it does. */
export function boardTermination(game: Replay): Termination | null {
  const { pos } = game;
  if (pos.isCheckmate()) return "CHECKMATE";
  if (pos.isStalemate()) return "STALEMATE";
  if (pos.isInsufficientMaterial()) return "INSUFFICIENT";
  if ((game.seen.get(repetitionKey(pos)) ?? 0) >= 3) return "REPETITION";
  if (pos.halfmoves >= 100) return "FIFTY_MOVES";
  return null;
}

export type MoveOutcome =
  | {
      ok: true;
      /** The move as stored (castling as king takes rook). */
      uci: string;
      san: string;
      fen: string;
      mover: Seat;
      termination: Termination | null;
    }
  | { ok: false; code: "CORRUPT_GAME" | "ILLEGAL_MOVE" };

/** Validate and apply one move to a stored game. */
export function applyMove(startFen: string, moves: readonly string[], uci: string): MoveOutcome {
  const game = replay(startFen, moves);
  if (!game) return { ok: false, code: "CORRUPT_GAME" };
  const mover = seatOfColor(game.pos.turn);
  const next = replay(startFen, [...moves, uci]);
  if (!next) return { ok: false, code: "ILLEGAL_MOVE" };
  const last = next.plies[next.plies.length - 1];
  return {
    ok: true,
    uci: last.uci,
    san: last.san,
    fen: last.fen,
    mover,
    termination: boardTermination(next),
  };
}

/** Can `seat` still give mate with the material on the board? */
export function canWinOnTime(game: Replay, seat: Seat): boolean {
  return !game.pos.hasInsufficientMaterial(seat === "WHITE" ? "white" : "black");
}

/**
 * The legal targets of every piece of the side to move, by square name. A
 * castling move is offered on the rook's square and, in standard chess, on
 * the king's two-square step as well.
 */
export function legalTargets(game: Replay, chess960: boolean): Map<string, string[]> {
  return chessgroundDests(game.pos, { chess960 });
}

/** Does moving from → to promote a pawn (the client then asks for the piece)? */
export function isPromotion(game: Replay, from: string, to: string): boolean {
  const move = parseUci(`${from}${to}`);
  if (!move || !("from" in move)) return false;
  if (game.pos.board.get(move.from)?.role !== "pawn") return false;
  const rank = move.to >> 3;
  return rank === 0 || rank === 7;
}

export const sideToMove = (game: Replay): Seat => seatOfColor(game.pos.turn);
