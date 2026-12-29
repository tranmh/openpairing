/**
 * The reads and writes of the match-facts routes (docs/plans/team-leagues.md,
 * Phase 3) that run inside their transaction: the match as locked, its
 * effective date, a venue as a snapshot, a round's match day, a division's
 * calendar, the draw numbers. Writers take `tx` and do no audit (the route
 * logs). Lock order (src/lib/CLAUDE.md, "Round lock order"): a match's Round
 * row first (`lockRound`), then the rows under it (the match, its
 * postponement requests).
 */
import type { Prisma } from "@/generated/prisma/client";
import { lockRound, lockRounds, lockTournamentRows } from "@/lib/rounds/lock";
import { venueSnapshotOf, type VenueSnapshot } from "./match-facts";
import { isMatchDecided } from "./match-decided";
import { MATCH_FACT_SELECT, resolveMatchFacts } from "./match-facts-load";

type Tx = Prisma.TransactionClient;

/** A match as the facts routes decide on it. */
export const FACTS_MATCH_SELECT = {
  id: true,
  roundId: true,
  homeTeamId: true,
  awayTeamId: true,
  ...MATCH_FACT_SELECT,
  round: { select: { roundNumber: true, status: true, tournamentId: true } },
  // `active`: a struck team's match is refused (league WTO port, phase 5; struck-matches.ts).
  homeTeam: { select: { name: true, leagueClubId: true, active: true } },
  awayTeam: { select: { name: true, leagueClubId: true, active: true } },
  boardPairings: { select: { result: true, blackPlayerId: true } },
  reportStatus: true,
} as const satisfies Prisma.TeamPairingSelect;

export type FactsMatch = Prisma.TeamPairingGetPayload<{ select: typeof FACTS_MATCH_SELECT }>;

/** The match's round id outside the transaction (null: no such match in the tournament). */
export async function findMatchRound(
  client: Pick<Tx, "teamPairing">,
  tournamentId: string,
  matchId: string,
): Promise<{ roundId: string } | null> {
  return client.teamPairing.findFirst({ where: { id: matchId, round: { tournamentId } }, select: { roundId: true } });
}

/**
 * The match under its round lock: the Round row first, then the match as it
 * is now (null: round or match gone meanwhile).
 */
export async function lockMatch(tx: Tx, tournamentId: string, matchId: string, roundId: string): Promise<FactsMatch | null> {
  const status = await lockRound(tx, roundId);
  if (status === null) return null;
  return tx.teamPairing.findFirst({ where: { id: matchId, roundId, round: { tournamentId } }, select: FACTS_MATCH_SELECT });
}

/** The match's effective date now (own, else its round's). */
export async function effectiveDateOf(tx: Tx, tournamentId: string, match: FactsMatch): Promise<Date | null> {
  const facts = await resolveMatchFacts(
    tournamentId,
    [{ ...match, roundNumber: match.round.roundNumber, homeClubId: match.homeTeam.leagueClubId }],
    tx,
  );
  return facts.get(match.id)?.at ?? null;
}

/** Whether the match is decided (`isMatchDecided`, the one predicate: played at the board, or its round completed). */
export function isDecided(match: Pick<FactsMatch, "boardPairings" | "round" | "reportStatus">): boolean {
  return isMatchDecided(match, match.round.status);
}

/** A club venue as a snapshot with its id and club (null: no such venue). */
export async function resolveVenue(
  client: Pick<Tx, "clubVenue">,
  venueId: string,
): Promise<{ id: string; clubId: string; snapshot: VenueSnapshot } | null> {
  const v = await client.clubVenue.findUnique({
    where: { id: venueId },
    select: { id: true, clubId: true, number: true, name: true, address: true, city: true },
  });
  return v ? { id: v.id, clubId: v.clubId, snapshot: venueSnapshotOf(v) } : null;
}

/**
 * The clubs a division may name (review finding 7). The club directory is
 * shared across organizers for reading names, but a match's venue, a central
 * round's venue and a host club are scoped:
 * - `division`: the clubs fielding a team in the division — a match's venue
 *   belongs to one of them (or to the match's host club);
 * - `season`: the clubs fielding a team in any division of the division's
 *   league season (the division alone without a season) — a central round's
 *   venue and a match's host club belong to one of them.
 */
export interface ClubScope {
  division: ReadonlySet<string>;
  season: ReadonlySet<string>;
}

export async function loadClubScope(
  client: Pick<Tx, "tournament" | "team">,
  tournamentId: string,
): Promise<ClubScope> {
  const t = await client.tournament.findUnique({ where: { id: tournamentId }, select: { eventId: true } });
  const teams = await client.team.findMany({
    where: t?.eventId ? { tournament: { eventId: t.eventId }, leagueClubId: { not: null } } : { tournamentId, leagueClubId: { not: null } },
    select: { tournamentId: true, leagueClubId: true },
  });
  const clubs = (rows: typeof teams) => new Set(rows.map((r) => r.leagueClubId).filter((c): c is string => c !== null));
  return { division: clubs(teams.filter((r) => r.tournamentId === tournamentId)), season: clubs(teams) };
}

/** Whether a match may be played at a venue of `venueClubId`: a club of the division, or the match's host club. */
export function venueInDivision(scope: ClubScope, venueClubId: string, hostClubId: string | null): boolean {
  return scope.division.has(venueClubId) || venueClubId === hostClubId;
}

/** Whether a central round's venue (or a match's host club) is a club of the season. */
export function clubInSeason(scope: ClubScope, clubId: string): boolean {
  return scope.season.has(clubId);
}

/** A match day as the calendar stores it. */
export interface MatchDayWrite {
  roundNumber: number;
  dateTime: Date;
  isCentral: boolean;
  centralVenue: { id: string; snapshot: VenueSnapshot } | null;
}

const dayColumns = (d: MatchDayWrite) => ({
  dateTime: d.dateTime,
  isCentral: d.isCentral,
  centralVenueId: d.isCentral ? (d.centralVenue?.id ?? null) : null,
  centralVenueNumber: d.isCentral ? (d.centralVenue?.snapshot.number ?? null) : null,
  centralVenueName: d.isCentral ? (d.centralVenue?.snapshot.name ?? null) : null,
  centralVenueAddress: d.isCentral ? (d.centralVenue?.snapshot.address ?? null) : null,
});

/**
 * Whether a stored match day equals the one to write — every column the
 * calendar shows (review finding 6: an address or venue number change is a
 * change too).
 */
export function sameMatchDay(
  old: {
    dateTime: Date;
    isCentral: boolean;
    centralVenueId: string | null;
    centralVenueNumber: number | null;
    centralVenueName: string | null;
    centralVenueAddress: string | null;
  },
  cols: ReturnType<typeof dayColumns>,
): boolean {
  return (
    old.dateTime.getTime() === cols.dateTime.getTime() &&
    old.isCentral === cols.isCentral &&
    old.centralVenueId === cols.centralVenueId &&
    old.centralVenueNumber === cols.centralVenueNumber &&
    old.centralVenueName === cols.centralVenueName &&
    old.centralVenueAddress === cols.centralVenueAddress
  );
}

/** Write one round's match day (create or update; the calendar SEQUENCE follows `updatedAt`). */
export async function writeMatchDay(tx: Tx, tournamentId: string, day: MatchDayWrite): Promise<void> {
  await tx.roundSchedule.upsert({
    where: { tournamentId_roundNumber: { tournamentId, roundNumber: day.roundNumber } },
    create: { tournamentId, roundNumber: day.roundNumber, ...dayColumns(day) },
    update: dayColumns(day),
  });
}

/**
 * Write a division's calendar (review finding 18): a listed round is written
 * (an unchanged one keeps its row, so its calendar SEQUENCE does not move);
 * a round not listed keeps its day — unless `replace`, the old "the list is
 * the whole calendar" (a round not listed loses its day). Returns the round
 * numbers whose day was written or dropped. The caller holds the Tournament
 * row (`lockTournamentRow(s)`: the serialization point of a division's
 * RoundSchedule rows).
 */
export async function writeDivisionCalendar(
  tx: Tx,
  tournamentId: string,
  days: readonly MatchDayWrite[],
  opts: { replace?: boolean } = {},
): Promise<number[]> {
  const before = await tx.roundSchedule.findMany({ where: { tournamentId } });
  const listed = new Set(days.map((d) => d.roundNumber));
  const changed: number[] = [];
  if (opts.replace) {
    const dropped = before.filter((b) => !listed.has(b.roundNumber));
    if (dropped.length) await tx.roundSchedule.deleteMany({ where: { id: { in: dropped.map((b) => b.id) } } });
    changed.push(...dropped.map((b) => b.roundNumber));
  }
  const byRound = new Map(before.map((b) => [b.roundNumber, b]));
  for (const day of days) {
    const old = byRound.get(day.roundNumber);
    const cols = dayColumns(day);
    if (old && sameMatchDay(old, cols)) continue;
    await writeMatchDay(tx, tournamentId, day);
    changed.push(day.roundNumber);
  }
  return changed.sort((a, b) => a - b);
}

/**
 * Drop the own date of a round's matches that are not postponed (a match day
 * set for the whole round): they follow the round's date again.
 */
export async function clearRoundMatchDates(tx: Tx, roundId: string, now: Date): Promise<number> {
  const { count } = await tx.teamPairing.updateMany({
    where: { roundId, scheduledAt: { not: null }, postponedFrom: null },
    data: { scheduledAt: null, factsChangedAt: now },
  });
  return count;
}

/**
 * A venue was edited (review finding 6): the snapshots of the matches and
 * central rounds that name it follow its new number, name and address, and
 * their change stamps move (`factsChangedAt` / `RoundSchedule.updatedAt`:
 * the calendar SEQUENCE, offline copies). The pages read the live row while
 * it exists; the snapshot is what a deleted venue and an offline copy show.
 * Lock order: the matches' Round rows (`lockRounds`), then the central
 * rounds' Tournament rows (the serialization point of RoundSchedule rows),
 * then the writes. Returns how many rows changed.
 */
export async function refreshVenueSnapshots(
  tx: Tx,
  venue: { id: string; number: number; name: string; address: string | null; city: string | null },
  now: Date,
): Promise<{ matches: number; matchDays: number }> {
  const snapshot = venueSnapshotOf(venue);
  const matchRows = await tx.teamPairing.findMany({ where: { venueId: venue.id }, select: { roundId: true } });
  const dayRows = await tx.roundSchedule.findMany({ where: { centralVenueId: venue.id }, select: { tournamentId: true } });
  await lockRounds(tx, [...new Set(matchRows.map((r) => r.roundId))]);
  await lockTournamentRows(tx, [...new Set(dayRows.map((r) => r.tournamentId))]);
  const matches = await tx.teamPairing.updateMany({
    where: { venueId: venue.id },
    data: { venueNumber: snapshot.number, venueName: snapshot.name, venueAddress: snapshot.address, factsChangedAt: now },
  });
  const matchDays = await tx.roundSchedule.updateMany({
    where: { centralVenueId: venue.id },
    data: { centralVenueNumber: snapshot.number, centralVenueName: snapshot.name, centralVenueAddress: snapshot.address },
  });
  return { matches: matches.count, matchDays: matchDays.count };
}
