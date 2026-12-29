import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";
import { getBaseUrl } from "@/lib/landing/base-url";
import { clubFixtures } from "@/lib/league/fixtures";
import { buildFixtureCalendar, calendarResponse } from "@/lib/league/fixtures-ical";
import { fixtureCalendarLabels } from "@/lib/league/fixtures-ical-labels";
import { loadPublicClubFixtures } from "@/lib/league/fixtures-public";

type Params = { slug: string; clubId: string };
const LABEL = "GET /api/public/events/[slug]/clubs/[clubId]/ical";

/**
 * A club's matches across the published divisions of a season as a calendar
 * feed (docs/plans/team-leagues.md, Phase 3); `?homeOnly=1`: its home matches
 * only. Stable UIDs, SEQUENCE following every change, the venue as LOCATION.
 * An unknown season or club: Next's empty 404.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slug, clubId }) => {
  const loaded = await loadPublicClubFixtures(slug, clubId);
  if (!loaded) notFound();
  const { event, club, fixtures } = loaded!;
  const homeOnly = new URL(request.url).searchParams.get("homeOnly") === "1";
  const t = await getTranslations("fixtures.ical");
  const base = getBaseUrl(request);
  const { value, error } = buildFixtureCalendar(clubFixtures(fixtures, club.id, { homeOnly }), {
    calName: t(homeOnly ? "clubHomeCalName" : "clubCalName", { club: club.name, season: event.name }),
    labels: await fixtureCalendarLabels(),
    pageUrl: (f) => `${base}/public/tournaments/${f.tournamentSlug ?? f.tournamentId}/pairings?round=${f.roundNumber}`,
  });
  if (error) return errorResponse(500, error, { route: LABEL });
  return calendarResponse(value, `${event.publicSlug ?? event.id}-${club.shortName ?? club.name}.ics`);
});
