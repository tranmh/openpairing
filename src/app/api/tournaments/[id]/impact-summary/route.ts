import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/impact-summary",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");

    authed(await requireTournamentReadAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: {
        publicSlug: true,
        autoBackup: true,
        _count: {
          select: {
            players: true,
            teams: true,
            roundsList: true,
            registrations: true,
            backups: true,
          },
        },
      },
    });
    if (!tournament) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    const [activePlayers, pairings, results, teamPairings] = await Promise.all([
      db.player.count({ where: { tournamentId: id, active: true } }),
      db.pairing.count({ where: { round: { tournamentId: id } } }),
      db.pairing.count({
        where: { round: { tournamentId: id }, result: { not: "NOT_PLAYED" } },
      }),
      db.teamPairing.count({ where: { round: { tournamentId: id } } }),
    ]);

    return NextResponse.json({
      publicSlug: tournament.publicSlug,
      autoBackup: tournament.autoBackup,
      players: tournament._count.players,
      activePlayers,
      teams: tournament._count.teams,
      rounds: tournament._count.roundsList,
      pairings,
      results,
      teamPairings,
      registrations: tournament._count.registrations,
      backups: tournament._count.backups,
    });
  },
);
