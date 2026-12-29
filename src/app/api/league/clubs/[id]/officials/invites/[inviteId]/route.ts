import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { auditClubOfficial, requireClubAdminsManager } from "@/lib/league/officials-route";

type Params = { id: string; inviteId: string };

/** Revoke an open club-admin invitation (Phase 5): its link stops working. An invitation of another club: 404. Audited (review m4). */
export const DELETE = route<Params>("DELETE /api/league/clubs/[id]/officials/invites/[inviteId]", { ns: "common" }, async (_request, { id, inviteId }) => {
  const { user } = await requireClubAdminsManager(id);
  const revoked = await db.leagueInvite.updateMany({ where: { id: inviteId, clubId: id, teamId: null, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  if (revoked.count === 0) {
    const tL = await getTranslations("leagueApi");
    return NextResponse.json({ error: tL("officials.officialNotFound"), code: "officialNotFound" }, { status: 404 });
  }
  const club = await db.leagueClub.findUniqueOrThrow({ where: { id }, select: { id: true, name: true } });
  await auditClubOfficial({ actor: user, step: "inviteRevoked", club, details: { inviteId } });
  return NextResponse.json({ ok: true });
});
