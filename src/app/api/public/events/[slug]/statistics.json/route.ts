import { notFound } from "next/navigation";
import { route } from "@/lib/api/route";
import { loadPublicSeason, loadSeasonStatsInput } from "@/lib/league/season-hub-load";
import { seasonStatsView } from "@/lib/league/player-stats-view";
import { leagueJson } from "@/lib/league/public-json";

type Params = { slug: string };

/**
 * A league season's player statistics across its published divisions as
 * JSON (docs/plans/team-leagues.md, Phase 6): top scorers and best
 * percentage, 50 lines a page each (`?scorers=` / `?percentage=`, `pages`).
 * Not a league season with a published division: 404.
 */
export const GET = route<Params>("GET /api/public/events/[slug]/statistics.json", { ns: "common" }, async (request, { slug }) => {
  const season = await loadPublicSeason(slug);
  if (!season) notFound();
  // Paged lists (review m3): `?scorers=` / `?percentage=` (1-based); `pages` says where each list stands.
  const sp = new URL(request.url).searchParams;
  const pages = { topScorers: Number(sp.get("scorers") ?? 1), bestPercentage: Number(sp.get("percentage") ?? 1) };
  return leagueJson({ season, ...seasonStatsView(await loadSeasonStatsInput(season!.id), { pages }) });
});
