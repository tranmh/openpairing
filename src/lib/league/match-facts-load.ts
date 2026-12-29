/**
 * The reads behind the match facts (docs/plans/team-leagues.md, Phase 3):
 * a tournament's team matches with their own facts, its round days and the
 * home teams' clubs with their first venue, resolved by `effectiveMatchFacts`.
 * Team types only; an individual tournament has no team match (the read is
 * empty).
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import {
  effectiveMatchFacts,
  venueSnapshotOf,
  type EffectiveMatchFacts,
  type HomeClub,
  type LiveVenue,
  type MatchFactColumns,
  type RoundDay,
} from "./match-facts";

type Reader = Pick<typeof db, "teamPairing" | "roundSchedule" | "clubVenue">;

/** The columns of a match the facts read. */
export const MATCH_FACT_SELECT = {
  scheduledAt: true,
  venueId: true,
  venueNumber: true,
  venueName: true,
  venueAddress: true,
  hostClubId: true,
  postponedFrom: true,
  clubRemark: true,
  directorRemark: true,
  factsChangedAt: true,
} as const satisfies Prisma.TeamPairingSelect;

/** A round's day as `effectiveMatchFacts` reads it. */
export const ROUND_DAY_SELECT = {
  roundNumber: true,
  dateTime: true,
  isCentral: true,
  centralVenueId: true,
  centralVenueNumber: true,
  centralVenueName: true,
  centralVenueAddress: true,
  updatedAt: true,
} as const satisfies Prisma.RoundScheduleSelect;

/** Every round day of a tournament, by round number. */
export async function loadRoundDays(tournamentId: string, client: Pick<typeof db, "roundSchedule"> = db): Promise<Map<number, RoundDay>> {
  const rows = await client.roundSchedule.findMany({ where: { tournamentId }, select: ROUND_DAY_SELECT });
  return new Map(rows.map((r) => [r.roundNumber, r]));
}

/** The first venue (lowest number) of each club, by club id. */
export async function loadClubFirstVenues(
  clubIds: readonly string[],
  client: Pick<typeof db, "clubVenue"> = db,
): Promise<Map<string, HomeClub>> {
  const ids = [...new Set(clubIds)];
  const out = new Map<string, HomeClub>(ids.map((id) => [id, { clubId: id, venue: null }]));
  if (ids.length === 0) return out;
  const venues = await client.clubVenue.findMany({
    where: { clubId: { in: ids } },
    orderBy: [{ clubId: "asc" }, { number: "asc" }],
    select: { id: true, clubId: true, number: true, name: true, address: true, city: true, updatedAt: true },
  });
  for (const v of venues) {
    const club = out.get(v.clubId)!;
    if (!club.venue) club.venue = { id: v.id, ...venueSnapshotOf(v), updatedAt: v.updatedAt };
  }
  return out;
}

/**
 * The live rows of venues named by id (a match's own venue, a central
 * round's), by id — shown in place of the stored snapshot while the row
 * exists (review finding 6). A deleted venue is absent: its snapshot shows.
 */
export async function loadLiveVenues(
  venueIds: readonly (string | null | undefined)[],
  client: Pick<typeof db, "clubVenue"> = db,
): Promise<Map<string, LiveVenue>> {
  const ids = [...new Set(venueIds.filter((id): id is string => typeof id === "string"))];
  if (ids.length === 0) return new Map();
  const rows = await client.clubVenue.findMany({
    where: { id: { in: ids } },
    select: { id: true, number: true, name: true, address: true, city: true, updatedAt: true },
  });
  return new Map(rows.map((v) => [v.id, { ...venueSnapshotOf(v), updatedAt: v.updatedAt }]));
}

/** A match as the facts resolve it: its own columns, its round number and its home team's club. */
export type FactsMatch = MatchFactColumns & { id: string; roundNumber: number; homeClubId: string | null };

/** The effective facts of matches already read, with the round days and clubs they need. */
export async function resolveMatchFacts(
  tournamentId: string,
  matches: readonly FactsMatch[],
  client: Pick<typeof db, "roundSchedule" | "clubVenue"> = db,
): Promise<Map<string, EffectiveMatchFacts>> {
  if (matches.length === 0) return new Map();
  // The club a match falls back to for its venue: its host club, else the
  // home team's (review finding 14: a host club named without a venue plays
  // at the host's venue, not the home team's).
  const fallbackClubOf = (m: FactsMatch) => m.hostClubId ?? m.homeClubId;
  const [days, clubs] = await Promise.all([
    loadRoundDays(tournamentId, client),
    loadClubFirstVenues(
      matches.map(fallbackClubOf).filter((id): id is string => id !== null),
      client,
    ),
  ]);
  const live = await loadLiveVenues(
    [...matches.map((m) => m.venueId), ...[...days.values()].map((d) => (d.isCentral ? d.centralVenueId : null))],
    client,
  );
  return new Map(
    matches.map((m) => {
      const clubId = fallbackClubOf(m);
      const club = clubId ? (clubs.get(clubId) ?? null) : null;
      // The host club stays the match's own; only the venue falls back to it.
      return [m.id, effectiveMatchFacts(m, days.get(m.roundNumber) ?? null, club, live)];
    }),
  );
}

/**
 * The effective facts of a tournament's matches (all, or those of the given
 * rounds / ids), by team-pairing id.
 */
export async function loadMatchFacts(
  tournamentId: string,
  filter: { roundIds?: readonly string[]; teamPairingIds?: readonly string[] } = {},
  client: Reader = db,
): Promise<Map<string, EffectiveMatchFacts>> {
  const rows = await client.teamPairing.findMany({
    where: {
      round: { tournamentId },
      ...(filter.roundIds ? { roundId: { in: [...filter.roundIds] } } : {}),
      ...(filter.teamPairingIds ? { id: { in: [...filter.teamPairingIds] } } : {}),
    },
    select: {
      id: true,
      ...MATCH_FACT_SELECT,
      round: { select: { roundNumber: true } },
      homeTeam: { select: { leagueClubId: true } },
    },
  });
  return resolveMatchFacts(
    tournamentId,
    rows.map(({ round, homeTeam, ...m }) => ({ ...m, roundNumber: round.roundNumber, homeClubId: homeTeam.leagueClubId })),
    client,
  );
}

/** A match's effective date as a schedule write compares it (before / after). */
export interface MatchDateRow {
  roundId: string;
  homeTeamId: string;
  awayTeamId: string | null;
  at: Date | null;
}

/**
 * The effective dates of the matches of the given rounds (by round number;
 * rounds not paired yet have none), by match id — read before and after a
 * schedule write (match day, season calendar) to name the matches whose date
 * changed (`rescheduledMatches`, the push of review finding 18).
 */
export async function loadMatchDates(
  tournamentId: string,
  roundNumbers: readonly number[],
  client: Reader = db,
): Promise<Map<string, MatchDateRow>> {
  if (roundNumbers.length === 0) return new Map();
  const rows = await client.teamPairing.findMany({
    where: { round: { tournamentId, roundNumber: { in: [...roundNumbers] } } },
    select: {
      id: true,
      roundId: true,
      homeTeamId: true,
      awayTeamId: true,
      ...MATCH_FACT_SELECT,
      round: { select: { roundNumber: true } },
      homeTeam: { select: { leagueClubId: true } },
    },
  });
  const facts = await resolveMatchFacts(
    tournamentId,
    rows.map(({ round, homeTeam, ...m }) => ({ ...m, roundNumber: round.roundNumber, homeClubId: homeTeam.leagueClubId })),
    client,
  );
  return new Map(
    rows.map((r) => [r.id, { roundId: r.roundId, homeTeamId: r.homeTeamId, awayTeamId: r.awayTeamId, at: facts.get(r.id)?.at ?? null }]),
  );
}

/** The matches whose effective date differs between two reads, grouped by round id. */
export function rescheduledMatches(
  before: ReadonlyMap<string, MatchDateRow>,
  after: ReadonlyMap<string, MatchDateRow>,
): Map<string, MatchDateRow[]> {
  const out = new Map<string, MatchDateRow[]>();
  for (const [id, now] of after) {
    const was = before.get(id);
    if (!was || (was.at?.getTime() ?? null) === (now.at?.getTime() ?? null)) continue;
    out.set(now.roundId, [...(out.get(now.roundId) ?? []), now]);
  }
  return out;
}
