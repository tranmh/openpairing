import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { LEAGUE_INVITE_TTL_MS, newLeagueInviteToken } from "@/lib/invite-token";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

type Params = { id: string; memberId: string };

/**
 * A new invitation link for a member (single use, 14 days; an earlier one
 * stops working). The admin hands it to the member, whose account it links;
 * a member with an account gets linked to the new one instead.
 */
export const POST = route<Params>("POST /api/league/clubs/[id]/members/[memberId]/invite", { ns: "common" }, async (_request, { id, memberId }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const { token, tokenHash } = newLeagueInviteToken();
  const expiresAt = new Date(Date.now() + LEAGUE_INVITE_TTL_MS);
  const { count } = await db.clubMember.updateMany({
    where: { id: memberId, clubId: id, active: true },
    data: { inviteTokenHash: tokenHash, inviteExpiresAt: expiresAt },
  });
  if (count === 0) await clubRowNotFound();
  return NextResponse.json({ url: `${getServerBaseUrl()}/league/join/${token}`, expiresAt: expiresAt.toISOString() }, { status: 201 });
});
