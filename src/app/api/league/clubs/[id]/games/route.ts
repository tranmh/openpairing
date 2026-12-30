import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { refuseClubRating } from "@/lib/api/club-rating";
import { initialStatus } from "@/lib/club-rating/game-rules";
import { loadClubRatingConfig } from "@/lib/club-rating/load";
import { clubGameSchema } from "@/lib/validations/club-rating";

type Params = { id: string };

/** A member enters a game they played against another member. The club's rule says when it counts. */
export const POST = route<Params>("POST /api/league/clubs/[id]/games", { ns: "common" }, async (request, { id }) => {
  const { member } = authed(await requireClubRatingAccess(id));
  if (!member) return refuseClubRating("notAPlayer", 403);
  const { opponentId, colour, mode, result, playedAt } = await parseBody(request, clubGameSchema, { ns: "common", key: "validationFailed" });
  const opponent = await db.clubMember.findFirst({ where: { id: opponentId, clubId: id, active: true }, select: { id: true } });
  if (!opponent || opponent.id === member.id) return refuseClubRating("opponentInvalid", 400);
  const { gameConfirmation: confirmation } = await loadClubRatingConfig(id);
  const game = await db.clubGame.create({
    data: {
      clubId: id,
      whiteMemberId: colour === "WHITE" ? member.id : opponent.id,
      blackMemberId: colour === "WHITE" ? opponent.id : member.id,
      createdByMemberId: member.id,
      mode,
      result,
      playedAt: new Date(`${playedAt}T00:00:00Z`),
      confirmation,
      status: initialStatus(confirmation),
    },
    select: { id: true, status: true, revision: true },
  });
  return NextResponse.json(game, { status: 201 });
});
