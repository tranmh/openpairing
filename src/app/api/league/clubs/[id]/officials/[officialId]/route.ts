import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { revokeInvitesOfRemovedClubAdmin } from "@/lib/league/officials";
import { auditClubOfficial, requireClubAdminsManager } from "@/lib/league/officials-route";

type Params = { id: string; officialId: string };

/**
 * Remove a club admin (Phase 5): the grant goes, the account stays. The
 * club's admins and the admin tier (`requireClubAdminsManager`). The
 * invitations the removed admin sent that are still open are revoked with it
 * (review m3: no accomplice accepts one later); audited (review m4).
 */
export const DELETE = route<Params>("DELETE /api/league/clubs/[id]/officials/[officialId]", { ns: "common" }, async (_request, { id, officialId }) => {
  const { user } = await requireClubAdminsManager(id);
  const now = new Date();
  const outcome = await db.$transaction(async (tx) => {
    const official = await tx.clubOfficial.findFirst({ where: { id: officialId, clubId: id }, select: { id: true, user: { select: { id: true, email: true } } } });
    if (!official) return null;
    await tx.clubOfficial.delete({ where: { id: official.id } });
    const revokedInvites = await revokeInvitesOfRemovedClubAdmin(tx, { clubId: id, userId: official.user.id, now });
    return { removed: official.user, revokedInvites };
  });
  if (!outcome) {
    const tL = await getTranslations("leagueApi");
    return NextResponse.json({ error: tL("officials.officialNotFound"), code: "officialNotFound" }, { status: 404 });
  }
  const club = await db.leagueClub.findUniqueOrThrow({ where: { id }, select: { id: true, name: true } });
  await auditClubOfficial({ actor: user, target: outcome.removed, step: "removed", club, details: { officialId, revokedInvites: outcome.revokedInvites } });
  return NextResponse.json({ ok: true, revokedInvites: outcome.revokedInvites });
});
