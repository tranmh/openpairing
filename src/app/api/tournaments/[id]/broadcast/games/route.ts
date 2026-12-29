import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { extractPgnTag } from "@/lib/broadcast/pgn-tags";

/**
 * Arbiter view of ingested games (UNMATCHED first, for the manual-match
 * table). Optional `?roundId=` filter.
 */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/broadcast/games",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const roundId = new URL(request.url).searchParams.get("roundId");

    const games = await db.broadcastGame.findMany({
      where: { round: { tournamentId: id }, ...(roundId ? { roundId } : {}) },
      select: {
        id: true,
        status: true,
        moveCount: true,
        resultTag: true,
        venueBoard: true,
        whiteClockSec: true,
        blackClockSec: true,
        lastError: true,
        lastMoveAt: true,
        updatedAt: true,
        pgn: true,
        sourceId: true,
        roundId: true,
        pairingId: true,
        boardPairingId: true,
        round: { select: { roundNumber: true } },
      },
      orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }],
    });

    return NextResponse.json(
      games.map(({ pgn, round, ...game }) => ({
        ...game,
        roundNumber: round.roundNumber,
        whiteName: extractPgnTag(pgn, "White"),
        blackName: extractPgnTag(pgn, "Black"),
      })),
    );
  },
);
