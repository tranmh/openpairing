import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadPublicPlayersOf } from "@/lib/league/public-lineup-players";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { pushEnabled } from "@/lib/push/config";
import { isTeamTournament } from "@/lib/tournament-types";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };

const ORDER = [{ startingRank: "asc" as const }, { name: "asc" as const }];

/**
 * The names the "Notify me" dialog offers (docs/plans/web-push-notifications.md §6):
 * the players (≤ 500 by design, no pagination) with their team names, and for
 * team tournaments the teams. Loaded by the dialog when it is first opened,
 * not by the public layout, so a page view costs no player query. Withdrawn
 * players and teams are listed too: the follow PUT accepts every row.
 */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/push/targets",
  { ns: "common" },
  async (_request, { slugOrId }) => {
    if (!pushEnabled()) {
      const tPush = await getTranslations("push");
      return NextResponse.json({ error: tPush("api.disabled") }, { status: 404 });
    }
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      const t = await getTranslations("apiError");
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }

    const [players, teams] = await Promise.all([
      db.player.findMany({
        where: { tournamentId: tournament.id },
        orderBy: ORDER,
        select: {
          id: true,
          name: true,
          startingRank: true,
          teamMember: { select: { team: { select: { name: true } } } },
        },
      }),
      isTeamTournament(tournament.type)
        ? db.team.findMany({ where: { tournamentId: tournament.id }, orderBy: ORDER, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);

    // A lineup division offers only the players with a publicly named board (team leagues, Phase 6 review M1).
    const visibility = await loadPublicPlayersOf(tournament);
    return NextResponse.json({
      players: players.filter((p) => visibility.isPublic(tournament.id, p.id)).map((p) => ({
        id: p.id,
        name: p.name,
        startingRank: p.startingRank,
        teamName: p.teamMember?.team.name ?? null,
      })),
      teams,
    });
  },
);
