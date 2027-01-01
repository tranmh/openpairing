import { LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { route } from "@/lib/api/route";

// Runs on every request, as it always has. Until the route-helper sweep this
// file exported `revalidate = 300`, but the handler called getTranslations()
// first, which reads headers() and opted the route out of prerendering, so
// the revalidate never took effect and no Cache-Control was set. route()
// translates lazily, so without this marker the revalidate would start
// caching. Whether caching is wanted is an open follow-up
// (docs/plans/maintainability-refactoring.md, Issue 2).
export const dynamic = "force-dynamic";

export const GET = route(
  "GET /api/public/stats",
  { ns: "apiError" },
  async () => {
    const [
      totalTournaments,
      totalPlayers,
      totalGames,
      biggestRow,
      organizerRows,
    ] = await Promise.all([
      db.tournament.count({ where: { ...LISTED_TOURNAMENT_WHERE } }),
      db.player.count({ where: { tournament: { ...LISTED_TOURNAMENT_WHERE } } }),
      // "Played" pairings — anything with a real result.
      db.pairing.count({
        where: {
          result: { not: "NOT_PLAYED" },
          round: { tournament: { ...PUBLISHED_TOURNAMENT_WHERE } },
        },
      }),
      db.tournament.findFirst({
        where: { ...LISTED_TOURNAMENT_WHERE },
        select: {
          id: true,
          name: true,
          publicSlug: true,
          _count: { select: { players: true } },
        },
        orderBy: { players: { _count: "desc" } },
      }),
      db.tournament.groupBy({
        by: ["createdById"],
        where: { ...LISTED_TOURNAMENT_WHERE },
        _count: { _all: true },
        orderBy: { _count: { createdById: "desc" } },
        take: 1,
      }),
    ]);

    let mostActiveOrganizer: { name: string; count: number } | null = null;
    if (organizerRows.length > 0) {
      const top = organizerRows[0]!;
      const user = await db.user.findUnique({
        where: { id: top.createdById },
        select: { name: true },
      });
      if (user) {
        mostActiveOrganizer = { name: user.name ?? "—", count: top._count._all };
      }
    }

    return NextResponse.json({
      totalTournaments,
      totalPlayers,
      totalGames,
      biggest: biggestRow
        ? {
            id: biggestRow.id,
            name: biggestRow.name,
            publicSlug: biggestRow.publicSlug,
            playerCount: biggestRow._count.players,
          }
        : null,
      mostActiveOrganizer,
    });
  },
);
