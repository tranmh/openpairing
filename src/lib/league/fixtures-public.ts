/**
 * The public read of a club's fixtures across a season
 * (docs/plans/team-leagues.md, Phase 3): the season by its web address or id,
 * the club, and the matches of the club's teams in the season's published
 * divisions. Null: no such season or club — a season without a published
 * division, a club without a team in one (review finding 16).
 */
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import type { Fixture } from "./fixtures";
import { loadSeasonClubFixtures } from "./fixtures-load";

export async function loadPublicClubFixtures(
  slugOrId: string,
  clubId: string,
): Promise<{
  event: { id: string; name: string; publicSlug: string | null };
  club: { id: string; name: string; shortName: string | null };
  fixtures: Fixture[];
} | null> {
  // Review finding 16: the season has a published division, and the club
  // fields a team in one of them — any other season or club is not public
  // (the club directory is shared across organizers).
  const event = await db.event.findFirst({
    where: { OR: [{ publicSlug: slugOrId }, { id: slugOrId }], tournaments: { some: PUBLISHED_TOURNAMENT_WHERE } },
    select: { id: true, name: true, publicSlug: true },
  });
  if (!event) return null;
  const club = await db.leagueClub.findFirst({
    where: { id: clubId, teams: { some: { tournament: { eventId: event.id, ...PUBLISHED_TOURNAMENT_WHERE } } } },
    select: { id: true, name: true, shortName: true },
  });
  if (!club) return null;
  return { event, club, fixtures: await loadSeasonClubFixtures(event.id, club.id, { publicOnly: true }) };
}
