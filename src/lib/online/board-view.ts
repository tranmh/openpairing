// What the online board shows (docs/plans/online-play.md, UI): the pieces at
// a chosen ply, the last move, check, the move list and — for the player
// whose turn it is, on the live position — the legal targets. Pure and
// client-safe; built on the same replay the server validates with.

import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { makeSquare } from "chessops/util";
import { isChess960Start, isPromotion, legalTargets, replay } from "./rules";
import { seatToMove, type OnlineGameView, type Seat } from "./types";

/** A piece as the vendored piece set names it (`wK`, `bN`, …). */
export type BoardPieceCode = `${"w" | "b"}${"K" | "Q" | "R" | "B" | "N" | "P"}`;

export type PromotionPiece = "q" | "r" | "b" | "n";
export const PROMOTION_PIECES: readonly PromotionPiece[] = ["q", "r", "b", "n"];

export interface BoardView {
  /** Pieces by square name ("e4" → "wP"). */
  pieces: Record<string, BoardPieceCode>;
  /** The ply on show (0 = start position). */
  ply: number;
  /** Half-moves played. */
  totalPlies: number;
  /** Is the live position on show? */
  atLive: boolean;
  /** The move that led to the position on show. */
  lastMove: { from: string; to: string } | null;
  /** The square of the king in check, if the side to move is in check. */
  checkSquare: string | null;
  /** The side to move in the position on show. */
  toMove: Seat;
  /** Every move in SAN, in order. */
  sans: string[];
  /** Legal targets by origin square, for the viewer; empty when they may not move. */
  targets: Record<string, string[]>;
  /** `from+to` of the moves among `targets` that promote a pawn. */
  promotions: string[];
  /** The stored move list could not be replayed. */
  corrupt: boolean;
}

const ROLE_LETTER = { king: "K", queen: "Q", rook: "R", bishop: "B", knight: "N", pawn: "P" } as const;

function positionAt(fen: string): Chess | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const pos = Chess.fromSetup(setup.value);
  return pos.isErr ? null : pos.value;
}

function piecesOf(pos: Chess): Record<string, BoardPieceCode> {
  const pieces: Record<string, BoardPieceCode> = {};
  for (const [square, piece] of pos.board) {
    pieces[makeSquare(square)] = `${piece.color === "white" ? "w" : "b"}${ROLE_LETTER[piece.role]}`;
  }
  return pieces;
}

const startTurnOf = (fen: string): Seat => (fen.split(/\s+/)[1] === "b" ? "BLACK" : "WHITE");

/**
 * The board of `game` at `ply` (default and out of range: the live position)
 * as `seat` sees it. `seat` null is a spectator: never any targets.
 */
export function deriveBoardView(game: OnlineGameView, seat: Seat | null, ply?: number | null): BoardView {
  const total = game.moves.length;
  const shown = ply === undefined || ply === null || ply < 0 || ply > total ? total : ply;
  const replayed = replay(game.startFen, game.moves);
  if (!replayed) {
    const start = positionAt(game.startFen);
    return {
      pieces: start ? piecesOf(start) : {},
      ply: 0,
      totalPlies: total,
      atLive: shown === total,
      lastMove: null,
      checkSquare: null,
      toMove: seatToMove(startTurnOf(game.startFen), 0),
      sans: [],
      targets: {},
      promotions: [],
      corrupt: true,
    };
  }
  const atLive = shown === total;
  const pos = atLive ? replayed.pos : positionAt(shown === 0 ? game.startFen : replayed.plies[shown - 1].fen);
  const toMove = seatToMove(replayed.startTurn, shown);
  const last = shown > 0 ? replayed.plies[shown - 1] : null;

  let checkSquare: string | null = null;
  if (pos?.isCheck()) {
    const king = pos.board.kingOf(pos.turn);
    if (king !== undefined) checkSquare = makeSquare(king);
  }

  const targets: Record<string, string[]> = {};
  const promotions: string[] = [];
  const mayMove = atLive && seat !== null && game.status === "ACTIVE" && seat === toMove;
  if (mayMove) {
    for (const [from, tos] of legalTargets(replayed, game.chess960 || isChess960Start(game.startFen))) {
      if (tos.length === 0) continue;
      targets[from] = [...tos];
      for (const to of tos) if (isPromotion(replayed, from, to)) promotions.push(`${from}${to}`);
    }
  }

  return {
    pieces: pos ? piecesOf(pos) : {},
    ply: shown,
    totalPlies: total,
    atLive,
    lastMove: last ? { from: last.from, to: last.to } : null,
    checkSquare,
    toMove,
    sans: replayed.plies.map((p) => p.san),
    targets,
    promotions,
    corrupt: false,
  };
}

/** The move the board sends: `e2e4`, `e7e8q`; castling as the king's step or onto the rook. */
export function uciFor(from: string, to: string, promotion?: PromotionPiece): string {
  return `${from}${to}${promotion ?? ""}`;
}

export const needsPromotion = (view: BoardView, from: string, to: string): boolean =>
  view.promotions.includes(`${from}${to}`);

export const isLegalTarget = (view: BoardView, from: string, to: string): boolean =>
  view.targets[from]?.includes(to) ?? false;
