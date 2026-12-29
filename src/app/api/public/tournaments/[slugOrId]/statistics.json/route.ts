import { route } from "@/lib/api/route";
import { loadLeagueStatsInput } from "@/lib/league/player-stats-load";
import { divisionStatsView } from "@/lib/league/player-stats-view";
import { divisionHead, leagueJson, resolvePublicLeagueDivision } from "@/lib/league/public-json";

type Params = { slugOrId: string };

/**
 * A league division's player statistics as JSON (docs/plans/team-leagues.md,
 * Phase 6): top scorers, best percentage (with the minimum games), best per
 * board. A tournament that is not a published league division: 404.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/statistics.json", { ns: "common" }, async (_request, { slugOrId }) => {
  const division = await resolvePublicLeagueDivision(slugOrId);
  const stats = divisionStatsView(await loadLeagueStatsInput([division.id]), division.id);
  return leagueJson({ division: divisionHead(division), ...stats });
});
