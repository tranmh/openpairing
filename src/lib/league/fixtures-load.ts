/**
 * The reads of the fixture lists (docs/plans/team-leagues.md, Phase 3): a
 * division's matches, and a club's matches across the divisions of a season.
 * Team types only (`isTeamSystem`): an individual tournament has no team
 * match, so its list is empty.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { TEAM_TYPES } from "@/lib/tournament-types";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { MATCH_FACT_SELECT, resolveMatchFacts } from "./match-facts-load";
import { isMatchDecided } from "./match-decided";
import { reportReleased } from "./match-report";
import { sortFixtures, type Fixture } from "./fixtures";
import { isStruckMatch, loadStruckTeamsOf } from "./struck-matches";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";

const FIXTURE_SELECT = {
  id: true,
  homeScore: true,
  awayScore: true,
  ...MATCH_FACT_SELECT,
  round: { select: { roundNumber: true, status: true, tournamentId: true, tournament: { select: { name: true, publicSlug: true, leagueReleaseResults: true } } } },
  homeTeam: { select: { id: true, name: true, leagueClubId: true, active: true } },
  awayTeam: { select: { id: true, name: true, leagueClubId: true, active: true } },
  boardPairings: { select: { result: true, blackPlayerId: true } },
  reportStatus: true,
} as const satisfies Prisma.TeamPairingSelect;

type FixtureRow = Prisma.TeamPairingGetPayload<{ select: typeof FIXTURE_SELECT }>;

async function toFixtures(rows: readonly FixtureRow[]): Promise<Fixture[]> {
  const byTournament = new Map<string, FixtureRow[]>();
  for (const r of rows) byTournament.set(r.round.tournamentId, [...(byTournament.get(r.round.tournamentId) ?? []), r]);
  const out: Fixture[] = [];
  for (const [tournamentId, list] of byTournament) {
    const facts = await resolveMatchFacts(
      tournamentId,
      list.map((r) => ({
        id: r.id,
        roundNumber: r.round.roundNumber,
        homeClubId: r.homeTeam.leagueClubId,
        scheduledAt: r.scheduledAt,
        venueId: r.venueId,
        venueNumber: r.venueNumber,
        venueName: r.venueName,
        venueAddress: r.venueAddress,
        hostClubId: r.hostClubId,
        postponedFrom: r.postponedFrom,
        clubRemark: r.clubRemark,
        directorRemark: r.directorRemark,
        factsChangedAt: r.factsChangedAt,
      })),
    );
    // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is
    // marked struck, not "to play" (read only with a withdrawn team in the list).
    const struck = await loadStruckTeamsOf(
      db,
      tournamentId,
      list.map((r) => ({ homeTeamId: r.homeTeam.id, awayTeamId: r.awayTeam?.id ?? null, homeTeam: r.homeTeam, awayTeam: r.awayTeam })),
    );
    for (const r of list) {
      const isStruck = isStruckMatch({ homeTeamId: r.homeTeam.id, awayTeamId: r.awayTeam?.id ?? null }, struck);
      out.push({
        teamPairingId: r.id,
        tournamentId,
        tournamentName: r.round.tournament.name,
        tournamentSlug: r.round.tournament.publicSlug,
        roundNumber: r.round.roundNumber,
        home: { id: r.homeTeam.id, name: r.homeTeam.name, leagueClubId: r.homeTeam.leagueClubId },
        away: r.awayTeam ? { id: r.awayTeam.id, name: r.awayTeam.name, leagueClubId: r.awayTeam.leagueClubId } : null,
        ...(isStruck ? { struck: true } : {}),
        homeScore: r.homeScore,
        awayScore: r.awayScore,
        // The one predicate (review finding 1): a match played at the board, or any match of a completed round.
        decided: r.awayTeam === null || isMatchDecided(r, r.round.status),
        facts: facts.get(r.id)!,
        reportStatus: r.reportStatus,
        released: reportReleased(r.reportStatus, r.round.tournament.leagueReleaseResults),
      });
    }
  }
  return sortFixtures(out);
}

/** Every match of a team tournament (a division), in calendar order. */
export async function loadTournamentFixtures(tournamentId: string): Promise<Fixture[]> {
  const rows = await db.teamPairing.findMany({ where: { round: { tournamentId } }, orderBy: TEAM_MATCH_ORDER, select: FIXTURE_SELECT });
  return toFixtures(rows);
}

/**
 * The matches of a club's teams in the divisions of a season (an event):
 * real team tournaments only (no test copy); `publicOnly` (the public pages):
 * published divisions only.
 */
export async function loadSeasonClubFixtures(
  eventId: string,
  clubId: string,
  opts: { publicOnly: boolean },
): Promise<Fixture[]> {
  const rows = await db.teamPairing.findMany({
    where: {
      round: {
        tournament: {
          eventId,
          type: { in: [...TEAM_TYPES] },
          ...REAL_TOURNAMENT,
          ...(opts.publicOnly ? PUBLISHED_TOURNAMENT_WHERE : {}),
        },
      },
      OR: [{ homeTeam: { leagueClubId: clubId } }, { awayTeam: { leagueClubId: clubId } }],
    },
    orderBy: TEAM_MATCH_ORDER,
    select: FIXTURE_SELECT,
  });
  return toFixtures(rows);
}

/** The venues of the clubs whose teams play in a division (the venue choices of a match / central round). */
export async function loadDivisionVenues(
  tournamentId: string,
): Promise<{ id: string; clubId: string; clubName: string; number: number; name: string }[]> {
  const teams = await db.team.findMany({ where: { tournamentId, leagueClubId: { not: null } }, select: { leagueClubId: true } });
  const clubIds = [...new Set(teams.map((t) => t.leagueClubId!))];
  if (clubIds.length === 0) return [];
  const venues = await db.clubVenue.findMany({
    where: { clubId: { in: clubIds } },
    orderBy: [{ club: { name: "asc" } }, { number: "asc" }],
    select: { id: true, clubId: true, number: true, name: true, club: { select: { name: true } } },
  });
  return venues.map((v) => ({ id: v.id, clubId: v.clubId, clubName: v.club.name, number: v.number, name: v.name }));
}
