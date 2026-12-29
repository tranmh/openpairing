/**
 * The season calendar (docs/plans/team-leagues.md, Phase 3): the match days
 * of every division of a league season, the venues a central round may use
 * (the venues of the clubs whose teams play in the season), and the conflict
 * notices over the season's fixtures. Divisions are the season's team
 * tournaments (`seasonDivisions`, real ones only).
 */
import { db } from "@/lib/db";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { TEAM_TYPES } from "@/lib/tournament-types";
import { fixtureNotices, type FixtureNotice } from "./fixtures";
import { loadTournamentFixtures } from "./fixtures-load";
import { sortDivisions } from "./season";
import { ROUND_DAY_SELECT } from "./match-facts-load";

export interface CalendarDivision {
  id: string;
  name: string;
  type: string;
  leagueLevel: number | null;
  rounds: number;
  matchDays: {
    roundNumber: number;
    dateTime: string;
    isCentral: boolean;
    centralVenueId: string | null;
    centralVenueName: string | null;
  }[];
}

export interface SeasonCalendar {
  season: { id: string; name: string; kind: string };
  divisions: CalendarDivision[];
  venues: { id: string; clubId: string; clubName: string; number: number; name: string }[];
  notices: FixtureNotice[];
}

export async function loadSeasonCalendar(eventId: string): Promise<SeasonCalendar | null> {
  const event = await db.event.findUnique({ where: { id: eventId }, select: { id: true, name: true, kind: true } });
  if (!event) return null;
  const tournaments = await db.tournament.findMany({
    where: { eventId, type: { in: [...TEAM_TYPES] }, ...REAL_TOURNAMENT },
    select: {
      id: true,
      name: true,
      type: true,
      leagueLevel: true,
      rounds: true,
      roundSchedules: { orderBy: { roundNumber: "asc" }, select: ROUND_DAY_SELECT },
      teams: { select: { leagueClubId: true } },
    },
  });
  const clubIds = [...new Set(tournaments.flatMap((t) => t.teams.map((x) => x.leagueClubId)).filter((x): x is string => x !== null))];
  const venues = clubIds.length
    ? await db.clubVenue.findMany({
        where: { clubId: { in: clubIds } },
        orderBy: [{ club: { name: "asc" } }, { number: "asc" }],
        select: { id: true, clubId: true, number: true, name: true, club: { select: { name: true } } },
      })
    : [];
  const fixtures = (await Promise.all(tournaments.map((t) => loadTournamentFixtures(t.id)))).flat();
  return {
    season: event,
    divisions: sortDivisions(tournaments).map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      leagueLevel: t.leagueLevel,
      rounds: t.rounds,
      matchDays: t.roundSchedules.map((d) => ({
        roundNumber: d.roundNumber,
        dateTime: d.dateTime.toISOString(),
        isCentral: d.isCentral,
        centralVenueId: d.centralVenueId,
        centralVenueName: d.centralVenueName,
      })),
    })),
    venues: venues.map((v) => ({ id: v.id, clubId: v.clubId, clubName: v.club.name, number: v.number, name: v.name })),
    notices: fixtureNotices(fixtures),
  };
}
