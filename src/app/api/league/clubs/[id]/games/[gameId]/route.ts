import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseBody, route } from "@/lib/api/route";
import { requireGameAction } from "@/lib/api/club-game";
import { refuseClubRating } from "@/lib/api/club-rating";
import { clubGameEditSchema } from "@/lib/validations/club-rating";

type Params = { id: string; gameId: string };

/** Correct a game: its creator while it is open, a club admin at any time. The status stays. */
export const PUT = route<Params>("PUT /api/league/clubs/[id]/games/[gameId]", { ns: "common" }, async (request, { id, gameId }) => {
  const { game } = await requireGameAction(id, gameId, "edit");
  const { whiteMemberId, mode, result, playedAt, revision } = await parseBody(request, clubGameEditSchema, { ns: "common", key: "validationFailed" });
  const players = [game.whiteMember.id, game.blackMember.id];
  if (!players.includes(whiteMemberId)) return refuseClubRating("opponentInvalid", 400);
  // The version (and with it the status) the caller saw: a decision in between wins.
  const { count } = await db.clubGame.updateMany({
    where: { id: gameId, revision, status: game.status },
    data: {
      whiteMemberId,
      blackMemberId: players.find((p) => p !== whiteMemberId)!,
      mode,
      result,
      playedAt: new Date(`${playedAt}T00:00:00Z`),
      revision: { increment: 1 },
    },
  });
  if (count === 0) await refuseClubRating("gameChanged");
  return NextResponse.json({ success: true });
});

export const DELETE = route<Params>("DELETE /api/league/clubs/[id]/games/[gameId]", { ns: "common" }, async (_request, { id, gameId }) => {
  const { game } = await requireGameAction(id, gameId, "delete");
  const { count } = await db.clubGame.deleteMany({ where: { id: gameId, revision: game.revision } });
  if (count === 0) await refuseClubRating("gameChanged");
  return NextResponse.json({ success: true });
});
