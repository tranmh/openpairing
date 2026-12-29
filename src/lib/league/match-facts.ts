/**
 * The facts of a league match (docs/plans/team-leagues.md, Phase 3): when and
 * where it is played, who hosts it, whether it was postponed.
 *
 * A match carries its own date and venue only where they differ from the
 * round's (`TeamPairing.scheduledAt`, the venue link and snapshot); otherwise
 * they come from the round. The order, one definition for every surface
 * (team match card, fixture lists, calendars, kiosk, exports):
 *
 * - date: the match's own → the round's (`RoundSchedule.dateTime`) → none;
 * - venue: the match's own → the round's central venue (a central round,
 *   `RoundSchedule.isCentral`) → the host club's venue (the match's host club,
 *   else the home team's club; its lowest-numbered venue) → none;
 * - host club: the match's own → the home team's club.
 *
 * A venue named by id (the match's own, a central round's) is shown from its
 * live `ClubVenue` row while that row exists (review finding 6: an edited
 * venue is shown as it is now); the stored snapshot is the fallback — a
 * deleted venue, an offline division without club tables.
 *
 * Pure. Team types only (`isTeamSystem`): an individual tournament has no
 * match, so no match facts — callers gate on the type.
 */

/** The time zone league dates are shown in (the leagues are German; one rendering on server and client). */
export const LEAGUE_TIME_ZONE = "Europe/Berlin";

/** A venue as a match shows it: kept as a snapshot so a deleted venue or an offline division still names it. */
export interface VenueSnapshot {
  number: number | null;
  name: string;
  address: string | null;
}

export type DateSource = "match" | "round";
export type VenueSource = "match" | "central" | "homeClub";

/** The columns of a match that carry its facts. */
export interface MatchFactColumns {
  scheduledAt: Date | null;
  venueId: string | null;
  venueNumber: number | null;
  venueName: string | null;
  venueAddress: string | null;
  hostClubId: string | null;
  postponedFrom: Date | null;
  clubRemark: string | null;
  directorRemark: string | null;
  factsChangedAt: Date | null;
}

/** A round's day as the calendar holds it (`RoundSchedule`). */
export interface RoundDay {
  roundNumber: number;
  dateTime: Date;
  isCentral: boolean;
  centralVenueId: string | null;
  centralVenueNumber: number | null;
  centralVenueName: string | null;
  centralVenueAddress: string | null;
  updatedAt: Date | null;
}

/**
 * The club whose venue a match falls back to — its host club, else the home
 * team's — and that club's first venue (live rows; absent offline).
 */
export interface HomeClub {
  clubId: string;
  venue: (VenueSnapshot & { id: string; updatedAt?: Date | null }) | null;
}

/** A live venue row as `effectiveMatchFacts` reads it: the snapshot it shows now and when it last changed. */
export interface LiveVenue extends VenueSnapshot {
  updatedAt: Date | null;
}

export interface EffectiveMatchFacts {
  at: Date | null;
  dateSource: DateSource | null;
  venue: VenueSnapshot | null;
  venueId: string | null;
  venueSource: VenueSource | null;
  hostClubId: string | null;
  /** The round is played at one central venue. */
  central: boolean;
  /** The match was moved from its original date (`postponedFrom`). */
  postponed: boolean;
  postponedFrom: Date | null;
  clubRemark: string | null;
  directorRemark: string | null;
  /** The calendar SEQUENCE of the match (`calendarSequence`). */
  sequence: number;
}

/** A club venue row as a snapshot: the street and the city joined into one address. */
export function venueSnapshotOf(venue: { number: number; name: string; address: string | null; city: string | null }): VenueSnapshot {
  const address = [venue.address, venue.city].map((s) => s?.trim()).filter(Boolean).join(", ");
  return { number: venue.number, name: venue.name, address: address || null };
}

/** The snapshot a match stores (null: the match names no venue of its own). */
export function ownVenue(m: Pick<MatchFactColumns, "venueNumber" | "venueName" | "venueAddress">): VenueSnapshot | null {
  return m.venueName ? { number: m.venueNumber, name: m.venueName, address: m.venueAddress } : null;
}

/** A central round's venue snapshot (null: not central, or no venue named). */
export function centralVenue(day: RoundDay | null): VenueSnapshot | null {
  if (!day?.isCentral || !day.centralVenueName) return null;
  return { number: day.centralVenueNumber, name: day.centralVenueName, address: day.centralVenueAddress };
}

/** The base of the calendar SEQUENCE: seconds since 2025-01-01 (UTC). */
const SEQUENCE_EPOCH = Date.UTC(2025, 0, 1);

/**
 * The iCalendar SEQUENCE of a match (RFC 5545 3.8.7.4: it grows with every
 * revision the attendees should see): the seconds between 2025-01-01 and the
 * last change of the match's date or venue (`factsChangedAt`), of its
 * round's day (`RoundSchedule.updatedAt`) or of the venue it is shown at
 * (`ClubVenue.updatedAt`: an edited venue, the host / home club's venue).
 * Second resolution (review finding 17: two changes within a minute moved
 * nothing); grows with every change, needs no counter, fits a signed 32-bit
 * integer until 2093. 0 before any change.
 */
export function calendarSequence(changes: readonly (Date | null | undefined)[]): number {
  const last = Math.max(0, ...changes.filter((d): d is Date => d instanceof Date).map((d) => d.getTime()));
  return last <= SEQUENCE_EPOCH ? 0 : Math.floor((last - SEQUENCE_EPOCH) / 1000);
}

/** The effective facts of one match (the order in the module comment). */
export function effectiveMatchFacts(
  match: MatchFactColumns,
  day: RoundDay | null,
  /** The host club (the match's, else the home team's) with its first venue. */
  homeClub: HomeClub | null,
  /** The live venue rows by id (a venue named by the match or its central round); absent offline. */
  liveVenues: ReadonlyMap<string, LiveVenue> = new Map(),
): EffectiveMatchFacts {
  const live = (id: string | null | undefined) => (id ? (liveVenues.get(id) ?? null) : null);
  const snapshotOf = (v: LiveVenue): VenueSnapshot => ({ number: v.number, name: v.name, address: v.address });
  const ownLive = live(match.venueId);
  const own = ownLive ? snapshotOf(ownLive) : ownVenue(match);
  const centralLive = day?.isCentral ? live(day.centralVenueId) : null;
  const central = centralLive ? snapshotOf(centralLive) : centralVenue(day);
  let venue: VenueSnapshot | null = null;
  let venueId: string | null = null;
  let venueSource: VenueSource | null = null;
  let venueChangedAt: Date | null = null;
  if (own) {
    venue = own;
    venueId = match.venueId;
    venueSource = "match";
    venueChangedAt = ownLive?.updatedAt ?? null;
  } else if (central) {
    venue = central;
    venueId = day?.centralVenueId ?? null;
    venueSource = "central";
    venueChangedAt = centralLive?.updatedAt ?? null;
  } else if (homeClub?.venue) {
    const { id, updatedAt, ...snapshot } = homeClub.venue;
    venue = snapshot;
    venueId = id;
    venueSource = "homeClub";
    venueChangedAt = updatedAt ?? null;
  }
  const at = match.scheduledAt ?? day?.dateTime ?? null;
  return {
    at,
    dateSource: match.scheduledAt ? "match" : day ? "round" : null,
    venue,
    venueId,
    venueSource,
    hostClubId: match.hostClubId ?? homeClub?.clubId ?? null,
    central: day?.isCentral === true,
    // `!= null`: a row read without the column (an older payload) is not postponed.
    postponed: match.postponedFrom != null,
    postponedFrom: match.postponedFrom ?? null,
    clubRemark: match.clubRemark ?? null,
    directorRemark: match.directorRemark ?? null,
    sequence: calendarSequence([match.factsChangedAt, day?.updatedAt, venueChangedAt]),
  };
}

/** The facts of a match without any (a bye, an unknown round): nothing set. */
export const NO_MATCH_FACTS: EffectiveMatchFacts = {
  at: null,
  dateSource: null,
  venue: null,
  venueId: null,
  venueSource: null,
  hostClubId: null,
  central: false,
  postponed: false,
  postponedFrom: null,
  clubRemark: null,
  directorRemark: null,
  sequence: 0,
};

/** The facts as JSON (dates as ISO strings) for the API and the kiosk snapshot. */
export interface MatchFactsJson {
  at: string | null;
  dateSource: DateSource | null;
  venue: VenueSnapshot | null;
  /** The live venue row behind `venue` (null: a snapshot only, e.g. a deleted venue). */
  venueId: string | null;
  venueSource: VenueSource | null;
  hostClubId: string | null;
  central: boolean;
  postponed: boolean;
  postponedFrom: string | null;
  clubRemark: string | null;
  directorRemark: string | null;
}

/**
 * Which remarks a surface may show (review finding 8): `clubRemark` is the
 * clubs' note and is published (public pages, public JSON, iCal); the
 * `directorRemark` is internal — the dashboard and the authenticated API only,
 * never a public page, public JSON, iCal, the kiosk or a push.
 *
 * - omitted / `none`: no remark at all (the default: a surface opts in);
 * - `public`: the club remark only;
 * - `internal`: both (the dashboard, an authenticated route).
 */
export type RemarksScope = "none" | "public" | "internal";

export function matchFactsJson(f: EffectiveMatchFacts, opts: { remarks?: RemarksScope } = {}): MatchFactsJson {
  const remarks = opts.remarks ?? "none";
  return {
    at: f.at?.toISOString() ?? null,
    dateSource: f.dateSource,
    venue: f.venue,
    venueId: f.venueId,
    venueSource: f.venueSource,
    hostClubId: f.hostClubId,
    central: f.central,
    postponed: f.postponed,
    postponedFrom: f.postponedFrom?.toISOString() ?? null,
    clubRemark: remarks === "none" ? null : f.clubRemark,
    directorRemark: remarks === "internal" ? f.directorRemark : null,
  };
}

/** Whether a match shows any fact at all (a date, a venue, the postponed marker or a remark): else no line is drawn. */
export function hasShownFacts(f: Pick<MatchFactsJson, "at" | "venue" | "postponed" | "clubRemark" | "directorRemark">): boolean {
  return Boolean(f.at || f.venue || f.postponed || f.clubRemark || f.directorRemark);
}

/**
 * The facts as one plain line (the Excel sheets, which are English):
 * `2027-02-14 10:00, Venue, Address (postponed from 2027-02-07 10:00)`, in
 * the leagues' time zone; null when nothing is known.
 */
export function matchFactsLine(facts: EffectiveMatchFacts | undefined | null): string | null {
  if (!facts) return null;
  const parts: string[] = [];
  if (facts.at) parts.push(plainDateTime(facts.at));
  if (facts.venue) parts.push([facts.venue.name, facts.venue.address].filter(Boolean).join(", "));
  if (parts.length === 0 && !facts.postponed) return null;
  const line = parts.join(", ");
  if (!facts.postponed) return line;
  const from = facts.postponedFrom ? `postponed from ${plainDateTime(facts.postponedFrom)}` : "postponed";
  return line ? `${line} (${from})` : from;
}

/** `YYYY-MM-DD HH:mm` in the leagues' time zone. */
export function plainDateTime(at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: LEAGUE_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
