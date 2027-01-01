/**
 * The round clock (docs/plans/tournament-day.md). Pure: the same rule on the
 * server, the projector and a phone. The time over scores no game.
 */
import { z } from "zod";

/** Minutes of the grace period while no round has a value of its own. */
export const DEFAULT_GRACE_MINUTES = 30;

export interface RoundClock {
  round: number;
  startsAt: string;
  graceMinutes: number;
  /** Stopped since then. */
  pausedAt: string | null;
}

/** What the clock routes answer: the clock with the server's time. */
export interface ClockAnswer {
  now: string;
  clock: RoundClock | null;
}

export type ClockPhase = "before" | "grace" | "expired";

/** Phase and seconds left at the server's time `now` (milliseconds). */
export function clockAt(clock: RoundClock, now: number): { phase: ClockPhase; seconds: number; paused: boolean } {
  const at = clock.pausedAt ? Date.parse(clock.pausedAt) : now;
  const start = Date.parse(clock.startsAt);
  const end = start + clock.graceMinutes * 60_000;
  const paused = clock.pausedAt !== null;
  if (at < start) return { phase: "before", seconds: Math.ceil((start - at) / 1000), paused };
  if (at < end) return { phase: "grace", seconds: Math.ceil((end - at) / 1000), paused };
  return { phase: "expired", seconds: 0, paused };
}

/** 5:07, 1:05:07; more than a day as hours. */
export function clockText(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`;
}

/** The grace period of a round: its own, else the last one set before it. */
export function graceOf(schedules: readonly { roundNumber: number; graceMinutes: number | null }[], round: number): number {
  const set = schedules.filter((s) => s.roundNumber <= round && s.graceMinutes !== null).sort((a, b) => b.roundNumber - a.roundNumber)[0];
  return set?.graceMinutes ?? DEFAULT_GRACE_MINUTES;
}

const round = z.number().int().min(1).max(1000);
export const clockActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set"), round, startsAt: z.iso.datetime(), graceMinutes: z.number().int().min(0).max(240) }),
  z.object({ action: z.literal("shift"), round, minutes: z.number().int().min(-240).max(240) }),
  z.object({ action: z.literal("pause"), round }),
  z.object({ action: z.literal("resume"), round }),
  z.object({ action: z.literal("start"), round }),
]);
export type ClockAction = z.infer<typeof clockActionSchema>;

interface Row {
  dateTime: Date;
  pausedAt: Date | null;
}

/**
 * The schedule row after an action; null: the round has no start yet. What
 * was paused goes on where it stopped: the pause is added to the start.
 */
export function applyClockAction(row: Row | null, action: ClockAction, now: Date): (Row & { graceMinutes?: number }) | null {
  if (action.action === "set") return { dateTime: new Date(action.startsAt), pausedAt: null, graceMinutes: action.graceMinutes };
  if (action.action === "start") return { dateTime: now, pausedAt: null };
  if (!row) return null;
  if (action.action === "shift") return { ...row, dateTime: new Date(row.dateTime.getTime() + action.minutes * 60_000) };
  if (action.action === "pause") return { ...row, pausedAt: row.pausedAt ?? now };
  return row.pausedAt ? { dateTime: new Date(row.dateTime.getTime() + now.getTime() - row.pausedAt.getTime()), pausedAt: null } : row;
}
