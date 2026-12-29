/**
 * Calendar feeds of league fixtures (docs/plans/team-leagues.md, Phase 3):
 * a team's matches, a club's matches across a season's divisions. One VEVENT
 * per dated match between two teams (byes and matches without a date are
 * left out):
 *
 * - UID `match-<teamPairingId>@openpairing2`: stable, so a calendar that
 *   subscribed (webcal://) updates the event instead of adding a second one;
 * - SEQUENCE `facts.sequence` (`calendarSequence`): grows with every change of
 *   the match's date / venue or its round's day, so clients take the update;
 * - LOCATION: the effective venue, name and address;
 * - a postponed match says so in its title and description.
 *
 * The labels come from the caller (translated); pure otherwise.
 */
import { createEvents, type DateArray, type EventAttributes } from "ics";
import type { Fixture } from "./fixtures";

export interface FixtureCalendarLabels {
  /** The event title: "Home – Away". */
  title: (f: Fixture) => string;
  /** The description's first line: division and round. */
  summary: (f: Fixture) => string;
  /** Appended to a postponed match's title / description. */
  postponed: (f: Fixture) => string;
  remark: (text: string) => string;
}

/** A league match's default length (a standard time control): five hours. */
export const MATCH_DURATION_HOURS = 5;

const toDateArray = (d: Date): DateArray => [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()];

function fixtureEvent(f: Fixture, labels: FixtureCalendarLabels, pageUrl: (f: Fixture) => string): EventAttributes | null {
  if (!f.away || !f.facts.at) return null;
  const location = f.facts.venue ? [f.facts.venue.name, f.facts.venue.address].filter(Boolean).join(", ") : undefined;
  const description = [
    labels.summary(f),
    f.facts.postponed ? labels.postponed(f) : null,
    // The club remark is published; the director's remark is internal and never
    // leaves the dashboard (review finding 8).
    f.facts.clubRemark ? labels.remark(f.facts.clubRemark) : null,
    pageUrl(f),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    uid: `match-${f.teamPairingId}@openpairing2`,
    sequence: f.facts.sequence,
    title: f.facts.postponed ? `${labels.title(f)} (${labels.postponed(f)})` : labels.title(f),
    start: toDateArray(f.facts.at),
    startInputType: "utc",
    startOutputType: "utc",
    duration: { hours: MATCH_DURATION_HOURS },
    location,
    description,
    url: pageUrl(f),
    productId: "OpenPairing2/league",
  };
}

const EMPTY = (name: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:OpenPairing2/league\r\nX-WR-CALNAME:${name.replace(/[\r\n]/g, " ")}\r\nEND:VCALENDAR\r\n`;

/** The calendar of `fixtures` named `calName`. */
export function buildFixtureCalendar(
  fixtures: readonly Fixture[],
  opts: { calName: string; labels: FixtureCalendarLabels; pageUrl: (f: Fixture) => string },
): { value: string; error?: string } {
  const events = fixtures
    .map((f) => fixtureEvent(f, opts.labels, opts.pageUrl))
    .filter((e): e is EventAttributes => e !== null);
  if (events.length === 0) return { value: EMPTY(opts.calName) };
  const { error, value } = createEvents(events, { calName: opts.calName, productId: "OpenPairing2/league" });
  if (error || !value) return { value: "", error: error?.message ?? "Unknown ics error" };
  return { value };
}

/** The response of a calendar feed: text/calendar, inline (a subscription reads it), short cache. */
export function calendarResponse(value: string, filename: string): Response {
  return new Response(value, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "-")}"`,
      "Cache-Control": "public, max-age=300, s-maxage=300",
      // The labels follow the visitor's locale (cookie / Accept-Language):
      // a shared cache keys on them (review finding 16).
      Vary: "Cookie, Accept-Language",
    },
  });
}
