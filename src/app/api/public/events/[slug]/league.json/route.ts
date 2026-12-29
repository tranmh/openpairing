import { notFound } from "next/navigation";
import { route } from "@/lib/api/route";
import { loadPublicSeason, loadSeasonHub } from "@/lib/league/season-hub-load";
import { leagueJson } from "@/lib/league/public-json";

type Params = { slug: string };

/**
 * A league season's Ligenplan as JSON (docs/plans/team-leagues.md, Phase 6):
 * the published divisions as a tree with leader, rounds counted, next match
 * day and promotion / relegation links. Not a league season with a
 * published division: 404.
 */
export const GET = route<Params>("GET /api/public/events/[slug]/league.json", { ns: "common" }, async (_request, { slug }) => {
  const season = await loadPublicSeason(slug);
  if (!season) notFound();
  return leagueJson({ season, divisions: await loadSeasonHub(season!.id) });
});
