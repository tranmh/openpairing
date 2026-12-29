// Pure decisions of the player's game screen (docs/plans/online-play.md, UI):
// which server view wins, the optimistic move, the clocks with the server's
// time offset, and the labels of status / termination / result.

import { formatClock } from "@/lib/broadcast/clock";
import { remainingMs } from "@/lib/online/clock";
import { resultTag } from "@/lib/online/outcome";
import { applyMove } from "@/lib/online/rules";
import { otherSeat, seatToMove, type OnlineGameView, type OnlineResult, type Seat, type Termination } from "@/lib/online/types";

// ── Game state ─────────────────────────────────────────────────────────────

export interface GameState {
  /** The last view the server confirmed. */
  game: OnlineGameView | null;
  /** The view with the player's own move applied, until the server answers. */
  pending: OnlineGameView | null;
  /** Server clock − client clock, in ms (from `serverNow` on receipt). */
  offset: number;
}

export const INITIAL_GAME_STATE: GameState = { game: null, pending: null, offset: 0 };

export type GameAction =
  | { type: "server"; view: OnlineGameView; clientNow: number }
  | { type: "optimistic"; view: OnlineGameView }
  | { type: "rollback" };

/** Is `incoming` newer than what is held? (An older or equal version is a late echo.) */
export function isNewer(current: OnlineGameView | null, incoming: OnlineGameView): boolean {
  return current === null || current.id !== incoming.id || incoming.version > current.version;
}

/** A gap: the incoming view skipped versions (events were missed — re-fetch). */
export function hasVersionGap(current: OnlineGameView | null, incoming: OnlineGameView): boolean {
  return current !== null && current.id === incoming.id && incoming.version > current.version + 1;
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "server":
      if (!isNewer(state.game, action.view)) return state;
      // Any newer confirmed state replaces the optimistic one (it either
      // contains the move or the move was refused).
      return { game: action.view, pending: null, offset: action.view.serverNow - action.clientNow };
    case "optimistic":
      return { ...state, pending: action.view };
    case "rollback":
      return state.pending ? { ...state, pending: null } : state;
  }
}

/** What the screen shows: the optimistic view while a move is on its way. */
export const shownGame = (state: GameState): OnlineGameView | null => state.pending ?? state.game;

// ── Side to move and clocks ────────────────────────────────────────────────

const startTurnOf = (fen: string): Seat => (fen.split(/\s+/)[1] === "b" ? "BLACK" : "WHITE");

export const toMoveOf = (view: OnlineGameView): Seat => seatToMove(startTurnOf(view.startFen), view.moves.length);

/** The side whose clock is running, or null (paused, over, not started). */
export function runningSide(view: OnlineGameView): Seat | null {
  return view.status === "ACTIVE" && view.turnStartedAt !== null ? toMoveOf(view) : null;
}

/** A side's remaining time at `clientNow`, on the server's clock. */
export function clockMs(view: OnlineGameView, seat: Seat, clientNow: number, offset: number): number {
  return remainingMs(
    {
      whiteMs: view.whiteMs,
      blackMs: view.blackMs,
      incrementMs: view.incrementMs,
      turnStartedAt: view.turnStartedAt === null ? null : new Date(view.turnStartedAt),
    },
    seat,
    toMoveOf(view),
    new Date(clientNow + offset),
  );
}

/** h:mm:ss / m:ss, and s.t (tenths) under ten seconds. */
export function formatClockMs(ms: number): string {
  const safe = Math.max(0, ms);
  if (safe < 10_000) return `${Math.floor(safe / 1000)}.${Math.floor((safe % 1000) / 100)}`;
  return formatClock(Math.floor(safe / 1000));
}

/**
 * The view after `uci` is played by the side to move at `serverNow`, as the
 * server will most likely answer; null when the move is not legal. The
 * version stays: the server's answer is newer and replaces it.
 */
export function optimisticMove(view: OnlineGameView, uci: string, serverNow: number): OnlineGameView | null {
  const applied = applyMove(view.startFen, view.moves, uci);
  if (!applied.ok) return null;
  const mover = applied.mover;
  const used = view.turnStartedAt === null ? 0 : Math.max(0, serverNow - view.turnStartedAt);
  const moverMs = Math.max(0, (mover === "WHITE" ? view.whiteMs : view.blackMs) - used) + view.incrementMs;
  return {
    ...view,
    moves: [...view.moves, applied.uci],
    whiteMs: mover === "WHITE" ? moverMs : view.whiteMs,
    blackMs: mover === "BLACK" ? moverMs : view.blackMs,
    turnStartedAt: applied.termination ? null : serverNow,
    drawOfferBy: view.drawOfferBy === mover ? mover : null,
  };
}

// ── Labels ─────────────────────────────────────────────────────────────────

export const isOver = (view: OnlineGameView): boolean => view.status === "FINISHED" || view.status === "ABORTED";

/** The `online.play` key of a termination. */
export const TERMINATION_KEYS: Record<Termination, string> = {
  CHECKMATE: "termination.CHECKMATE",
  STALEMATE: "termination.STALEMATE",
  INSUFFICIENT: "termination.INSUFFICIENT",
  REPETITION: "termination.REPETITION",
  FIFTY_MOVES: "termination.FIFTY_MOVES",
  AGREED: "termination.AGREED",
  RESIGN: "termination.RESIGN",
  TIMEOUT: "termination.TIMEOUT",
  NO_SHOW: "termination.NO_SHOW",
  ADJUDICATED: "termination.ADJUDICATED",
};

/** The result as it is written on a score sheet ("1-0", "+/-" for a forfeit). */
export function resultLabel(result: OnlineResult | null): string {
  switch (result) {
    case "WHITE_WIN_FORFEIT":
      return "+/-";
    case "BLACK_WIN_FORFEIT":
      return "-/+";
    case "DOUBLE_FORFEIT":
      return "-/-";
    case "DRAW":
      return "½-½";
    default:
      return resultTag(result);
  }
}

/** The outcome for the viewer: did they win, lose or draw (null: spectator / not over). */
export function outcomeFor(result: OnlineResult | null, seat: Seat | null): "won" | "lost" | "draw" | null {
  if (!result || !seat) return null;
  if (result === "DRAW") return "draw";
  if (result === "DOUBLE_FORFEIT") return "lost";
  const whiteWon = result === "WHITE_WIN" || result === "WHITE_WIN_FORFEIT";
  return whiteWon === (seat === "WHITE") ? "won" : "lost";
}

export type StatusKey =
  | "status.yourMove"
  | "status.opponentMove"
  | "status.whiteToMove"
  | "status.blackToMove"
  | "status.paused"
  | "status.aborted"
  | "status.over";

/** The `online.play` key of the status line. */
export function statusKey(view: OnlineGameView, seat: Seat | null): StatusKey {
  if (view.status === "PAUSED") return "status.paused";
  if (view.status === "ABORTED") return "status.aborted";
  if (view.status === "FINISHED") return "status.over";
  const toMove = toMoveOf(view);
  if (seat) return toMove === seat ? "status.yourMove" : "status.opponentMove";
  return toMove === "WHITE" ? "status.whiteToMove" : "status.blackToMove";
}

/** The draw offer as the viewer sees it. */
export function drawOfferState(view: OnlineGameView, seat: Seat | null): "incoming" | "sent" | null {
  if (!seat || view.drawOfferBy === null || view.status !== "ACTIVE") return null;
  return view.drawOfferBy === seat ? "sent" : view.drawOfferBy === otherSeat(seat) ? "incoming" : null;
}

/** The player actions on offer (resign stays possible while the arbiter pauses). */
export function availableActions(view: OnlineGameView, seat: Seat | null) {
  const live = !!seat && (view.status === "ACTIVE" || view.status === "PAUSED");
  const offer = drawOfferState(view, seat);
  return {
    resign: live,
    offerDraw: !!seat && view.status === "ACTIVE" && offer === null,
    answerDraw: offer === "incoming",
  };
}

/** The moves paired as numbered rows (1. e4 e5), Black's first move alone when Black starts. */
export function moveRows(sans: readonly string[], startTurn: Seat): { number: number; white: number | null; black: number | null }[] {
  const rows: { number: number; white: number | null; black: number | null }[] = [];
  let index = 0;
  let number = 1;
  if (startTurn === "BLACK" && sans.length > 0) {
    rows.push({ number, white: null, black: 0 });
    index = 1;
    number = 2;
  }
  for (; index < sans.length; index += 2, number += 1) {
    rows.push({ number, white: index, black: index + 1 < sans.length ? index + 1 : null });
  }
  return rows;
}

export const startTurnOfView = (view: OnlineGameView): Seat => startTurnOf(view.startFen);

// ── Chat ───────────────────────────────────────────────────────────────────

export interface ChatMessage {
  id: string;
  sender: Seat | "ARBITER";
  text: string;
  createdAt: string;
}

export const CHAT_MAX_LENGTH = 500;

/** Add messages, once each, in time order. */
export function mergeChat(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

export type Presence = Record<Seat, boolean>;
