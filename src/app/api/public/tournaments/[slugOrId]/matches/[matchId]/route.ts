import { notFound } from "next/navigation";
import { route } from "@/lib/api/route";
import { loadPublicMatchCard } from "@/lib/league/match-card-load";
import { divisionHead, leagueJson, resolvePublicLeagueDivision } from "@/lib/league/public-json";

type Params = { slugOrId: string; matchId: string };

/**
 * One league match's public card as JSON (docs/plans/team-leagues.md,
 * Phase 6): teams, date, venue, boards and results by the release flags.
 * Not a published league division, or no such match in it: 404.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/matches/[matchId]", { ns: "common" }, async (_request, { slugOrId, matchId }) => {
  const division = await resolvePublicLeagueDivision(slugOrId);
  const card = await loadPublicMatchCard(division, matchId);
  if (!card) notFound();
  return leagueJson({ division: divisionHead(division), match: card });
});
