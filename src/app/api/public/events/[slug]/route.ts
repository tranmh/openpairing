import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { route } from "@/lib/api/route";

/**
 * Public read-only event payload — used by the hub page and any future
 * landing-page integrations. Resolves by slug or id (mirrors the tournament
 * resolver so URLs work both ways). Lists only PUBLISHED tournaments, the
 * same rule as every other public surface (DRAFT ones 404 publicly).
 */
type Params = { slug: string };

export const GET = route<Params>(
  "GET /api/public/events/[slug]",
  { ns: "apiError" },
  async (_request, { slug }) => {
    const t = await getTranslations("apiError");

    const event = await db.event.findFirst({
      where: { OR: [{ publicSlug: slug }, { id: slug }] },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        description: true,
        location: true,
        latitude: true,
        longitude: true,
        dateFrom: true,
        dateTo: true,
        organizer: true,
        website: true,
        email: true,
        heroImageUrl: true,
        tournaments: {
          where: PUBLISHED_TOURNAMENT_WHERE,
          select: {
            id: true,
            name: true,
            type: true,
            status: true,
            publicSlug: true,
            dateFrom: true,
            dateTo: true,
            registrationOpen: true,
            timeControlType: true,
            _count: { select: { players: true } },
          },
          orderBy: { name: "asc" },
        },
      },
    });

    if (!event) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }

    return NextResponse.json({
      ...event,
      tournaments: event.tournaments.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type,
        status: t.status,
        publicSlug: t.publicSlug,
        dateFrom: t.dateFrom,
        dateTo: t.dateTo,
        registrationOpen: t.registrationOpen,
        timeControlType: t.timeControlType,
        playerCount: t._count.players,
      })),
    });
  },
);
