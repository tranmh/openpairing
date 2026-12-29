import { notFound } from "next/navigation";
import { route } from "@/lib/api/route";
import { loadPublicTeamPage } from "@/lib/league/public-team-load";
import { divisionHead, leagueJson, resolvePublicLeagueDivision } from "@/lib/league/public-json";

type Params = { slugOrId: string; teamId: string };

/**
 * A league team's public page as JSON (docs/plans/team-leagues.md,
 * Phase 6): its place in the table, its squad with the statistics, its
 * fixtures. Not a published league division, or no such team in it: 404.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/teams/[teamId]", { ns: "common" }, async (_request, { slugOrId, teamId }) => {
  const division = await resolvePublicLeagueDivision(slugOrId);
  const page = await loadPublicTeamPage(division, teamId);
  if (!page) notFound();
  return leagueJson({ division: divisionHead(division), ...page! });
});
