import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/check-ins",
  { ns: "apiError" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    const players = await db.player.findMany({
      where: { tournamentId: id, active: true },
      include: { checkIn: true },
      orderBy: { startingRank: "asc" },
    });

    const checkedIn = players.filter((p) => p.checkIn).length;

    return NextResponse.json({
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        startingRank: p.startingRank,
        email: p.email,
        checkedIn: !!p.checkIn,
        checkInMethod: p.checkIn?.method || null,
        checkedAt: p.checkIn?.checkedAt || null,
      })),
      total: players.length,
      checkedIn,
    });
  },
);
