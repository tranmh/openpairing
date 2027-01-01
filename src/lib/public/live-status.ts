/**
 * When is a tournament "live", and when is it overdue? The one definition of
 * both: hero, live ticker, cards, map and the public header all ask here.
 *
 * Status IN_PROGRESS alone is not enough: a club championship runs for months
 * and a forgotten tournament keeps the status for ever. Live is a running
 * tournament that is played today, or whose results changed in the last two
 * days. "Today" is the calendar day in Europe/Berlin (`leagueDay`);
 * `dateFrom` / `dateTo` are plain days stored at UTC midnight.
 *
 * Pure; the database side is `load-live.ts`.
 */
import { leagueDay } from "@/lib/league/league-time";

/**
 * The longest period (days, both ends counted) in which every day counts as a
 * playing day. A longer tournament is not played daily: it is live only
 * around its results.
 */
export const LIVE_PERIOD_MAX_DAYS = 14;

/** A result entered or changed this recently makes a running tournament live. */
export const RECENT_RESULT_HOURS = 48;

const DAY_MS = 86_400_000;

export interface LiveStatusInput {
  status: string;
  dateFrom: Date | null;
  dateTo: Date | null;
  /** A result was entered or changed since `recentResultSince(now)`. */
  hasRecentResult: boolean;
}

export function recentResultSince(now: Date): Date {
  return new Date(now.getTime() - RECENT_RESULT_HOURS * 3_600_000);
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Today as a plain day, in the form `dateFrom` / `dateTo` are stored (UTC midnight). */
export function todayAsStoredDay(now: Date): Date {
  return new Date(`${leagueDay(now)}T00:00:00.000Z`);
}

/** Today lies in the tournament's period, and the period is short enough to be played daily. */
export function isPlayedToday(t: { dateFrom: Date | null; dateTo: Date | null }, now: Date): boolean {
  if (!t.dateFrom) return false;
  const end = t.dateTo ?? t.dateFrom;
  const today = leagueDay(now);
  if (today < dayOf(t.dateFrom) || today > dayOf(end)) return false;
  const days = Math.round((end.getTime() - t.dateFrom.getTime()) / DAY_MS) + 1;
  return days <= LIVE_PERIOD_MAX_DAYS;
}

export function isLiveTournament(t: LiveStatusInput, now: Date): boolean {
  return t.status === "IN_PROGRESS" && (t.hasRecentResult || isPlayedToday(t, now));
}

/** The end date is past and the tournament still runs: the arbiter is told, nothing is finished automatically. */
export function isOverdueTournament(t: { status: string; dateTo: Date | null }, now: Date): boolean {
  return t.status === "IN_PROGRESS" && t.dateTo !== null && dayOf(t.dateTo) < leagueDay(now);
}
