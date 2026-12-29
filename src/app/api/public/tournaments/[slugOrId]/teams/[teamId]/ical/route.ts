import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";
import { getBaseUrl } from "@/lib/landing/base-url";
import { teamFixtures } from "@/lib/league/fixtures";
import { buildFixtureCalendar, calendarResponse } from "@/lib/league/fixtures-ical";
import { fixtureCalendarLabels } from "@/lib/league/fixtures-ical-labels";
import { loadTournamentFixtures } from "@/lib/league/fixtures-load";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { isTeamSystem } from "@/lib/tournament-types";

type Params = { slugOrId: string; teamId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/teams/[teamId]/ical";

/**
 * A team's matches as a calendar feed (docs/plans/team-leagues.md, Phase 3):
 * subscribe with webcal://; one event per dated match (stable UID, SEQUENCE
 * following every change of date or venue, the venue as LOCATION). Team
 * tournaments only; an unknown team or tournament: Next's empty 404.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId, teamId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  if (!isTeamSystem(tournament.type)) notFound();
  const team = await db.team.findFirst({ where: { id: teamId, tournamentId: tournament.id }, select: { id: true, name: true } });
  if (!team) notFound();
  const fixtures = teamFixtures(await loadTournamentFixtures(tournament.id), team!.id);
  const t = await getTranslations("fixtures.ical");
  const base = getBaseUrl(request);
  const { value, error } = buildFixtureCalendar(fixtures, {
    calName: t("teamCalName", { team: team!.name, division: tournament.name }),
    labels: await fixtureCalendarLabels(),
    pageUrl: (f) => `${base}/public/tournaments/${tournament.publicSlug ?? tournament.id}/pairings?round=${f.roundNumber}`,
  });
  if (error) return errorResponse(500, error, { route: LABEL });
  return calendarResponse(value, `${tournament.publicSlug ?? tournament.id}-${team!.name}.ics`);
});
