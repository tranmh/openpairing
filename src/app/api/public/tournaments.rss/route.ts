import { db } from "@/lib/db";
import { buildRssFeed } from "@/lib/landing/rss";
import { getBaseUrl } from "@/lib/landing/base-url";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { route } from "@/lib/api/route";

export const revalidate = 300;

export const GET = route(
  "GET /api/public/tournaments.rss",
  { ns: "common" },
  async (request) => {
    const tournaments = await db.tournament.findMany({
      where: { ...PUBLISHED_TOURNAMENT_WHERE },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        status: true,
        type: true,
        location: true,
        dateFrom: true,
        dateTo: true,
        createdAt: true,
        updatedAt: true,
        organizer: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
    });

    const xml = buildRssFeed(tournaments, getBaseUrl(request));
    return new Response(xml, {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=600",
      },
    });
  },
);
