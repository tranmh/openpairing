/**
 * League dates in the league time zone (docs/plans/team-leagues.md, Phase 3
 * review finding 11): every date-time input of a league (a match's date, a
 * postponement's new date, the season calendar) is entered and shown as the
 * wall clock of `LEAGUE_TIME_ZONE`, whatever zone the browser is in — the
 * same zone the pages, the kiosk, the reports and the calendar render in.
 * Pure (Intl only); client and server.
 */
import { LEAGUE_TIME_ZONE } from "./match-facts";

const pad = (n: number) => String(n).padStart(2, "0");

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: LEAGUE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** The wall clock of an instant in the league time zone. */
function wallClock(at: Date): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const p = Object.fromEntries(partsFormat.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second) };
}

/** The league zone's offset from UTC at an instant, in milliseconds. */
function offsetAt(at: Date): number {
  const w = wallClock(at);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - (at.getTime() - at.getMilliseconds());
}

/** An instant as the date and time inputs show it: the league zone's wall clock ("" without one). */
export function leagueParts(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return { date: "", time: "" };
  const w = wallClock(at);
  return { date: `${w.y}-${pad(w.mo)}-${pad(w.d)}`, time: `${pad(w.h)}:${pad(w.mi)}` };
}

/**
 * The date and time inputs (the league zone's wall clock; no time = 00:00)
 * as an ISO instant with offset (`Z`); null without a valid date. A wall
 * clock that does not exist (the hour skipped in spring) moves forward by the
 * gap; one that exists twice (autumn) is the first (summer time).
 */
export function leagueWallClockToIso(date: string, time: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const t = /^(\d{2}):(\d{2})$/.exec(time || "00:00");
  if (!t) return null;
  const asUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]));
  if (Number.isNaN(asUtc)) return null;
  // The offset of the wall clock: try the offset before and after it (a
  // change of offset between them is the switch to or from summer time).
  const before = offsetAt(new Date(asUtc - 12 * 3600_000));
  const after = offsetAt(new Date(asUtc + 12 * 3600_000));
  const candidates = [asUtc - Math.max(before, after), asUtc - Math.min(before, after)];
  const exact = candidates.find((c) => offsetAt(new Date(c)) === asUtc - c);
  return new Date(exact ?? asUtc - before).toISOString();
}

/** The league zone's calendar day of an instant (YYYY-MM-DD): how the blocks name a date. */
export function leagueDay(at: Date): string {
  return leagueParts(at.toISOString()).date;
}

/** The league time zone, for the note next to a date input ("Times in Europe/Berlin"). */
export { LEAGUE_TIME_ZONE };
