// What a move, a player's action, a clock running out or an arbiter's control
// does to an online game. Pure: a decision reads the stored columns and
// "now", and returns either a refusal or the columns to write. The writers in
// `play.ts` run a decision under the game's row lock.

import { clockAfterMove, deadlineOf, hasFlagged, pauseClock, remainingMs, resumeClock } from "./clock";
import { boardResult, hasMoved, resignResult, timeoutOutcome } from "./outcome";
import { applyMove, canWinOnTime, replay, sideToMove } from "./rules";
import type { ClockState, OnlineResult, OnlineStatus, Seat, Termination } from "./types";
import { otherSeat, splitMoves } from "./types";

/** The columns of an OnlineGame row a decision reads. */
export interface GameColumns extends ClockState {
  status: OnlineStatus;
  startFen: string;
  currentFen: string;
  moves: string;
  clocks: string;
  ply: number;
  drawOfferBy: Seat | null;
}

/** The columns a decision writes (`version` is bumped by the writer). */
export interface GamePatch {
  status?: OnlineStatus;
  currentFen?: string;
  moves?: string;
  clocks?: string;
  ply?: number;
  whiteMs?: number;
  blackMs?: number;
  turnStartedAt?: Date | null;
  deadlineAt?: Date | null;
  drawOfferBy?: Seat | null;
  termination?: Termination | null;
  result?: OnlineResult | null;
  finishedAt?: Date | null;
}

export const ONLINE_REFUSALS = [
  "GAME_NOT_ACTIVE",
  "GAME_OVER",
  "NOT_YOUR_TURN",
  "ILLEGAL_MOVE",
  "CORRUPT_GAME",
  "NO_DRAW_OFFER",
  "NOT_PAUSED",
  "NOTHING_TO_DO",
] as const;
export type OnlineRefusal = (typeof ONLINE_REFUSALS)[number];

export type Decision = { ok: true; patch: GamePatch } | { ok: false; code: OnlineRefusal };

const refuse = (code: OnlineRefusal): Decision => ({ ok: false, code });

const isOver = (status: OnlineStatus): boolean => status === "FINISHED" || status === "ABORTED";

/** The columns of a game that has just ended: the clocks stop where they are. */
function finished(
  game: GameColumns,
  toMove: Seat,
  now: Date,
  termination: Termination,
  result: OnlineResult,
  clock: ClockState = pauseClock(game, toMove, now),
): GamePatch {
  return {
    status: "FINISHED",
    whiteMs: clock.whiteMs,
    blackMs: clock.blackMs,
    turnStartedAt: null,
    deadlineAt: null,
    drawOfferBy: null,
    termination,
    result,
    finishedAt: now,
  };
}

function timeoutPatch(game: GameColumns, flagged: Seat, startTurn: Seat, opponentCanWin: boolean, now: Date): GamePatch {
  const outcome = timeoutOutcome({
    flagged,
    flaggedHasMoved: hasMoved(flagged, startTurn, game.ply),
    opponentCanWin,
  });
  return finished(game, flagged, now, outcome.termination, outcome.result);
}

/** A player's move. A move sent after the mover's time ran out ends the game on time instead. */
export function decideMove(game: GameColumns, seat: Seat, uci: string, now: Date): Decision {
  if (isOver(game.status)) return refuse("GAME_OVER");
  if (game.status !== "ACTIVE") return refuse("GAME_NOT_ACTIVE");
  const moves = splitMoves(game.moves);
  const before = replay(game.startFen, moves);
  if (!before) return refuse("CORRUPT_GAME");
  const toMove = sideToMove(before);
  if (toMove !== seat) return refuse("NOT_YOUR_TURN");
  if (hasFlagged(game, toMove, now)) {
    return { ok: true, patch: timeoutPatch(game, toMove, before.startTurn, canWinOnTime(before, otherSeat(toMove)), now) };
  }
  const applied = applyMove(game.startFen, moves, uci);
  if (!applied.ok) return refuse(applied.code);

  const clock = clockAfterMove(game, seat, now);
  const next = otherSeat(seat);
  const patch: GamePatch = {
    currentFen: applied.fen,
    moves: [...moves, applied.uci].join(" "),
    clocks: game.clocks === "" ? String(clock.moverMs) : `${game.clocks} ${clock.moverMs}`,
    ply: game.ply + 1,
    whiteMs: clock.whiteMs,
    blackMs: clock.blackMs,
    turnStartedAt: now,
    deadlineAt: deadlineOf(clock, next),
    // A move answers the opponent's offer with "no"; the mover's own offer stands.
    drawOfferBy: game.drawOfferBy === seat ? seat : null,
  };
  if (applied.termination) {
    const result = boardResult(applied.termination, seat);
    Object.assign(patch, finished(game, next, now, applied.termination, result, { ...clock, turnStartedAt: null }));
  }
  return { ok: true, patch };
}

export const PLAYER_ACTIONS = ["resign", "offer-draw", "accept-draw", "decline-draw"] as const;
export type PlayerAction = (typeof PLAYER_ACTIONS)[number];

export function decidePlayerAction(game: GameColumns, seat: Seat, action: PlayerAction, now: Date): Decision {
  if (isOver(game.status)) return refuse("GAME_OVER");
  const before = replay(game.startFen, splitMoves(game.moves));
  if (!before) return refuse("CORRUPT_GAME");
  const toMove = sideToMove(before);
  const agreed = (): Decision => ({ ok: true, patch: finished(game, toMove, now, "AGREED", "DRAW") });
  switch (action) {
    case "resign":
      return { ok: true, patch: finished(game, toMove, now, "RESIGN", resignResult(seat)) };
    case "offer-draw":
      if (game.status !== "ACTIVE") return refuse("GAME_NOT_ACTIVE");
      if (game.drawOfferBy === seat) return refuse("NOTHING_TO_DO");
      // Both sides offering is an agreement.
      if (game.drawOfferBy === otherSeat(seat)) return agreed();
      return { ok: true, patch: { drawOfferBy: seat } };
    case "accept-draw":
      if (game.drawOfferBy !== otherSeat(seat)) return refuse("NO_DRAW_OFFER");
      return agreed();
    case "decline-draw":
      if (game.drawOfferBy !== otherSeat(seat)) return refuse("NO_DRAW_OFFER");
      return { ok: true, patch: { drawOfferBy: null } };
  }
}

/** The sweeper's check: the side to move has no time left. */
export function decideFlag(game: GameColumns, now: Date): Decision {
  if (game.status !== "ACTIVE") return refuse("GAME_NOT_ACTIVE");
  const before = replay(game.startFen, splitMoves(game.moves));
  if (!before) return refuse("CORRUPT_GAME");
  const toMove = sideToMove(before);
  if (!hasFlagged(game, toMove, now)) return refuse("NOTHING_TO_DO");
  return { ok: true, patch: timeoutPatch(game, toMove, before.startTurn, canWinOnTime(before, otherSeat(toMove)), now) };
}

export type ArbiterControl =
  | { action: "pause" }
  | { action: "resume" }
  | { action: "set-clocks"; whiteMs: number; blackMs: number }
  | { action: "adjudicate"; result: OnlineResult }
  | { action: "abort" };

export function decideControl(game: GameColumns, control: ArbiterControl, now: Date): Decision {
  if (isOver(game.status)) return refuse("GAME_OVER");
  const before = replay(game.startFen, splitMoves(game.moves));
  if (!before) return refuse("CORRUPT_GAME");
  const toMove = sideToMove(before);
  switch (control.action) {
    case "pause": {
      if (game.status !== "ACTIVE") return refuse("GAME_NOT_ACTIVE");
      const clock = pauseClock(game, toMove, now);
      return {
        ok: true,
        patch: { status: "PAUSED", whiteMs: clock.whiteMs, blackMs: clock.blackMs, turnStartedAt: null, deadlineAt: null },
      };
    }
    case "resume": {
      if (game.status !== "PAUSED") return refuse("NOT_PAUSED");
      const clock = resumeClock(game, now);
      return { ok: true, patch: { status: "ACTIVE", turnStartedAt: now, deadlineAt: deadlineOf(clock, toMove) } };
    }
    case "set-clocks": {
      const running = game.status === "ACTIVE";
      const clock: ClockState = {
        whiteMs: control.whiteMs,
        blackMs: control.blackMs,
        incrementMs: game.incrementMs,
        turnStartedAt: running ? now : null,
      };
      return {
        ok: true,
        patch: {
          whiteMs: clock.whiteMs,
          blackMs: clock.blackMs,
          turnStartedAt: clock.turnStartedAt,
          deadlineAt: deadlineOf(clock, toMove),
        },
      };
    }
    case "adjudicate":
      return { ok: true, patch: finished(game, toMove, now, "ADJUDICATED", control.result) };
    case "abort": {
      const clock = pauseClock(game, toMove, now);
      return {
        ok: true,
        patch: {
          status: "ABORTED",
          whiteMs: clock.whiteMs,
          blackMs: clock.blackMs,
          turnStartedAt: null,
          deadlineAt: null,
          drawOfferBy: null,
          finishedAt: now,
        },
      };
    }
  }
}

/** Both sides' remaining time right now, for a view. */
export function liveClocks(game: GameColumns, now: Date): { whiteMs: number; blackMs: number } | null {
  const before = replay(game.startFen, splitMoves(game.moves));
  if (!before) return null;
  const toMove = sideToMove(before);
  return { whiteMs: remainingMs(game, "WHITE", toMove, now), blackMs: remainingMs(game, "BLACK", toMove, now) };
}
