// The clock of an online game. The server owns it: a row stores each side's
// remaining time as of `turnStartedAt`, and only the side to move is running.
// Pure; every function takes "now".

import type { ClockState, Seat } from "./types";

export const MIN_BASE_MINUTES = 1;
export const MAX_BASE_MINUTES = 180;
export const MAX_INCREMENT_SECONDS = 60;

export function initialClock(baseMinutes: number, incrementSeconds: number, now: Date): ClockState {
  const base = baseMinutes * 60_000;
  return { whiteMs: base, blackMs: base, incrementMs: incrementSeconds * 1000, turnStartedAt: now };
}

const stored = (clock: ClockState, seat: Seat): number => (seat === "WHITE" ? clock.whiteMs : clock.blackMs);

/** A side's remaining time right now (never below zero). */
export function remainingMs(clock: ClockState, seat: Seat, toMove: Seat, now: Date): number {
  const base = stored(clock, seat);
  if (seat !== toMove || clock.turnStartedAt === null) return Math.max(0, base);
  return Math.max(0, base - (now.getTime() - clock.turnStartedAt.getTime()));
}

/** When the side to move runs out; null while the clock is stopped. */
export function deadlineOf(clock: ClockState, toMove: Seat): Date | null {
  if (clock.turnStartedAt === null) return null;
  return new Date(clock.turnStartedAt.getTime() + Math.max(0, stored(clock, toMove)));
}

export function hasFlagged(clock: ClockState, toMove: Seat, now: Date): boolean {
  return clock.turnStartedAt !== null && remainingMs(clock, toMove, toMove, now) <= 0;
}

/**
 * The clock after `mover` has moved at `now`: the time used comes off, the
 * increment goes on, and the other side starts running. `moverMs` is what
 * the mover has left (the value written beside the move).
 */
export function clockAfterMove(clock: ClockState, mover: Seat, now: Date): ClockState & { moverMs: number } {
  const moverMs = remainingMs(clock, mover, mover, now) + clock.incrementMs;
  return {
    whiteMs: mover === "WHITE" ? moverMs : clock.whiteMs,
    blackMs: mover === "BLACK" ? moverMs : clock.blackMs,
    incrementMs: clock.incrementMs,
    turnStartedAt: now,
    moverMs,
  };
}

/** Stop the clock: the running side's time is written down. */
export function pauseClock(clock: ClockState, toMove: Seat, now: Date): ClockState {
  return {
    whiteMs: remainingMs(clock, "WHITE", toMove, now),
    blackMs: remainingMs(clock, "BLACK", toMove, now),
    incrementMs: clock.incrementMs,
    turnStartedAt: null,
  };
}

export function resumeClock(clock: ClockState, now: Date): ClockState {
  return { ...clock, turnStartedAt: now };
}
