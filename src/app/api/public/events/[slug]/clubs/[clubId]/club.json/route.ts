import { notFound } from "next/navigation";
import { route } from "@/lib/api/route";
import { loadClubStatsInput, loadPublicSeason, loadPublicSeasonClub } from "@/lib/league/season-hub-load";
import { loadSeasonClubFixtures } from "@/lib/league/fixtures-load";
import { seasonStatsView } from "@/lib/league/player-stats-view";
import { leagueJson } from "@/lib/league/public-json";

type Params = { slug: string; clubId: string };

/**
 * A club of a league season as JSON (docs/plans/team-leagues.md, Phase 6):
 * its teams with their divisions, the venues its public fixtures of the
 * season are played at, its website (http / https), and its players'
 * statistics across its teams — never its contact data. The fixtures are
 * `fixtures.json` beside it. Not a league season, or a club without a team
 * in a published division of it: 404.
 */
export const GET = route<Params>("GET /api/public/events/[slug]/clubs/[clubId]/club.json", { ns: "common" }, async (_request, { slug, clubId }) => {
  const season = await loadPublicSeason(slug);
  if (!season) notFound();
  const fixtures = await loadSeasonClubFixtures(season!.id, clubId, { publicOnly: true });
  const club = await loadPublicSeasonClub(season!.id, clubId, fixtures);
  if (!club) notFound();
  // Only the club's teams' boards (review m3), not the season's.
  const stats = seasonStatsView(await loadClubStatsInput(club!.teams), { clubId: club!.id });
  return leagueJson({ season, club, statistics: stats });
});
