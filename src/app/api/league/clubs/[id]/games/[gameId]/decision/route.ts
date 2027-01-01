import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseBody, route } from "@/lib/api/route";
import { requireGameAction } from "@/lib/api/club-game";
import { refuseClubRating } from "@/lib/api/club-rating";
import { opponentOf, STATUS_AFTER } from "@/lib/club-rating/game-rules";
import { gameFactsOf } from "@/lib/club-rating/load";
import { clubGameDecisionSchema } from "@/lib/validations/club-rating";

type Params = { id: string; gameId: string };

/** Confirm a game, object to it or reject it (who may: `allowedActions`). */
export const POST = route<Params>(
  "POST /api/league/clubs/[id]/games/[gameId]/decision",
  { ns: "common" },
  async (request, { id, gameId }) => {
    const { action, revision, reason } = await parseBody(request, clubGameDecisionSchema, { ns: "common", key: "validationFailed" });
    const { game, user, member } = await requireGameAction(id, gameId, action);
    // The opponent answers as a player; every other decision is an admin's and final for the players.
    const asOpponent = member?.id === opponentOf(gameFactsOf(game)) && (action === "dispute" || (game.status === "PENDING" && game.confirmation === "OPPONENT"));
    const status = STATUS_AFTER[action];
    const { count } = await db.clubGame.updateMany({
      where: { id: gameId, revision, status: game.status },
      data: {
        status,
        revision: { increment: 1 },
        ...(action === "dispute" ? { disputeReason: reason || null } : {}),
        ...(asOpponent ? {} : { decidedById: user.id, decidedAt: new Date() }),
      },
    });
    if (count === 0) await refuseClubRating("gameChanged");
    return NextResponse.json({ status });
  },
);
