import { db } from "@/lib/db";
import { buildCalendar } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { resolveArbiterScope } from "@/lib/arbiter/scope";
import { getArbiterTournamentWhere } from "@/lib/arbiter/aggregate";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";

export const revalidate = 300;

type Params = { slugOrId: string };

const LABEL = "GET /api/public/arbiters/[slugOrId]/tournaments.ics";

export const GET = route<Params>(
  LABEL,
  { ns: "common" },
  async (request, { slugOrId }) => {
    const resolved = await resolveArbiterScope(slugOrId);
    // iCal body is consumed by calendar clients — technical English is appropriate.
    if (!resolved) return new Response("Not found", { status: 404 });

    const where = {
      AND: [await getArbiterTournamentWhere(resolved.scope), PUBLISHED_TOURNAMENT_WHERE],
    };
    const tournaments = await db.tournament.findMany({
      where,
      select: {
        id: true,
        name: true,
        publicSlug: true,
        dateFrom: true,
        dateTo: true,
        location: true,
      },
      orderBy: { dateFrom: "asc" },
      take: 500,
    });

    const { value, error } = buildCalendar(tournaments, getBaseUrl(request));
    if (error) {
      // Same `{ error: <ics message> }` JSON body as before, now alerting.
      return errorResponse(500, error, { route: LABEL });
    }

    return new Response(value, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slugOrId}.ics"`,
        "Cache-Control": "public, max-age=300, s-maxage=600",
      },
    });
  },
);
