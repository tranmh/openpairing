import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildSingleEvent } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";

export const revalidate = 300;

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/ical";

export const GET = route<Params>(
  LABEL,
  { ns: "common" },
  async (request, { slugOrId }) => {
    // An unknown/unpublished slug throws Next's notFound(): route() lets it
    // through, so Next answers its empty-body 404.
    const tournament = await resolvePublicTournament(slugOrId);

    const { value, error } = buildSingleEvent(
      {
        id: tournament.id,
        name: tournament.name,
        publicSlug: tournament.publicSlug,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        location: tournament.location,
      },
      getBaseUrl(request),
    );
    if (error) {
      return errorResponse(500, error, { route: LABEL });
    }

    const filename = `${tournament.publicSlug ?? tournament.id}.ics`;
    return new Response(value, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "public, max-age=300, s-maxage=600",
      },
    });
  },
);
