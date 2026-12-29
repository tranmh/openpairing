import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/result-submissions",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const url = new URL(request.url);
    const roundNumber = url.searchParams.get("roundNumber");

    const where: Record<string, unknown> = {
      pairing: {
        round: { tournamentId: id },
      },
    };

    if (roundNumber) {
      where.pairing = {
        round: { tournamentId: id, roundNumber: parseInt(roundNumber) },
      };
    }

    const submissions = await db.resultSubmission.findMany({
      where,
      include: {
        pairing: {
          include: {
            round: { select: { roundNumber: true } },
            whitePlayer: { select: { id: true, name: true } },
            blackPlayer: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(submissions);
  },
);
