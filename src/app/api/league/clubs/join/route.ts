import { closeJoinRequest } from "@/lib/clubs/join-requests";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { authed, isUniqueViolation, parseBody, route } from "@/lib/api/route";
import { refuseClubRating } from "@/lib/api/club-rating";
import { leagueInviteTokenHash } from "@/lib/invite-token";
import { clubJoinSchema } from "@/lib/validations/club-rating";

/**
 * Link the signed-in account to the club member the invitation link was made
 * for. Single use. Cookie-only (COOKIE_ONLY_ROUTES), as the league invitations.
 */
export const POST = route("POST /api/league/clubs/join", { ns: "common" }, async (request) => {
  const { user } = authed(await requireAuth());
  const { token } = await parseBody(request, clubJoinSchema, { ns: "common", key: "validationFailed" });
  const inviteTokenHash = leagueInviteTokenHash(token);
  const member = await db.clubMember.findUnique({ where: { inviteTokenHash }, select: { id: true, clubId: true } });
  let count = 0;
  try {
    ({ count } = await db.clubMember.updateMany({
      where: { inviteTokenHash, active: true, inviteExpiresAt: { gt: new Date() } },
      data: { userId: user.id, inviteTokenHash: null, inviteExpiresAt: null },
    }));
  } catch (err) {
    // The account is another member of this club already.
    if (!isUniqueViolation(err)) throw err;
    await refuseClubRating("alreadyMember");
  }
  if (!member || count === 0) return refuseClubRating("inviteInvalid", 410);
  await closeJoinRequest(db, member.clubId, user.id);
  return NextResponse.json({ clubId: member.clubId });
});
