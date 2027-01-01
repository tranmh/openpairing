/** The game of a club game route with what the caller may do with it. */
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed } from "@/lib/api/route";
import { allowedActions, type GameAction } from "@/lib/club-rating/game-rules";
import { gameFactsOf } from "@/lib/club-rating/load";
import { db } from "@/lib/db";
import { clubRowNotFound, refuseClubRating } from "./club-rating";

export async function requireGameAction(clubId: string, gameId: string, action: GameAction) {
  const { user, member, isAdmin } = authed(await requireClubRatingAccess(clubId));
  const game = await db.clubGame.findFirst({
    where: { id: gameId, clubId },
    select: {
      id: true,
      status: true,
      confirmation: true,
      createdByMemberId: true,
      decidedById: true,
      revision: true,
      whiteMember: { select: { id: true, name: true, userId: true } },
      blackMember: { select: { id: true, name: true, userId: true } },
    },
  });
  if (!game) return clubRowNotFound();
  if (!allowedActions(gameFactsOf(game), { memberId: member?.id ?? null, isAdmin }).has(action)) await refuseClubRating("actionNotAllowed");
  return { game, user, member, isAdmin };
}
