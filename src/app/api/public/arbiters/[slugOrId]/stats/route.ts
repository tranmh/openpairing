import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { resolveArbiterScope } from "@/lib/arbiter/scope";
import { getArbiterTournamentWhere } from "@/lib/arbiter/aggregate";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { route } from "@/lib/api/route";
import { ARBITER_STATS_PLAYER_SELECT, buildArbiterStats } from "@/lib/arbiter/stats";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/arbiters/[slugOrId]/stats",
  { ns: "apiError" },
  async (_request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const resolved = await resolveArbiterScope(slugOrId);
    if (!resolved) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }

    const where = {
      AND: [await getArbiterTournamentWhere(resolved.scope), PUBLISHED_TOURNAMENT_WHERE],
    };

    const tournaments = await db.tournament.findMany({
      where,
      select: {
        id: true,
        federation: true,
        dateFrom: true,
        organizer: true,
        _count: { select: { players: true } },
      },
    });

    const tournamentIds = tournaments.map((t) => t.id);

    const [players, gamesCount, teamGamesCount] = await Promise.all([
      db.player.findMany({
        where: { tournamentId: { in: tournamentIds } },
        select: ARBITER_STATS_PLAYER_SELECT,
      }),
      db.pairing.count({
        where: { round: { tournamentId: { in: tournamentIds } } },
      }),
      db.boardPairing.count({
        where: {
          teamPairing: { round: { tournamentId: { in: tournamentIds } } },
        },
      }),
    ]);

    // A player moved within an event counts once (src/lib/arbiter/stats.ts).
    return NextResponse.json(
      buildArbiterStats({ tournaments, players, totalGames: gamesCount + teamGamesCount }),
    );
  },
);
