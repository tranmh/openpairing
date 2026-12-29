import { route } from "@/lib/api/route";
import { loadDivisionView } from "@/lib/league/public-division-load";
import { divisionHead, leagueJson, resolvePublicLeagueDivision } from "@/lib/league/public-json";

type Params = { slugOrId: string };

/**
 * A league division's public page as JSON (docs/plans/team-leagues.md,
 * Phase 6): the combined table (zones, tiebreak columns, deduction notes,
 * crosstable cells), the round-by-round progress and the fixtures by match
 * day. A tournament that is not a published league division: 404.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/division.json", { ns: "common" }, async (_request, { slugOrId }) => {
  const division = await resolvePublicLeagueDivision(slugOrId);
  const view = await loadDivisionView(division);
  return leagueJson({ division: divisionHead(division), ...view });
});
