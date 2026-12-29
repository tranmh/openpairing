import { db } from "@/lib/db";
import { buildCalendar } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";

export const revalidate = 300;

export const GET = route(
  "GET /api/public/tournaments.ics",
  { ns: "common" },
  async (request) => {
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const tournaments = await db.tournament.findMany({
      where: {
        ...PUBLISHED_TOURNAMENT_WHERE,
        OR: [
          { status: { in: ["SETUP", "IN_PROGRESS"] } },
          { status: "COMPLETED", updatedAt: { gte: ninetyDaysAgo } },
        ],
      },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        dateFrom: true,
        dateTo: true,
        location: true,
      },
      orderBy: { dateFrom: "asc" },
      take: 200,
    });

    const { value, error } = buildCalendar(tournaments, getBaseUrl(request));
    if (error) {
      return errorResponse(500, error, { route: "GET /api/public/tournaments.ics" });
    }

    return new Response(value, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="openpairing2.ics"',
        "Cache-Control": "public, max-age=300, s-maxage=600",
      },
    });
  },
);
