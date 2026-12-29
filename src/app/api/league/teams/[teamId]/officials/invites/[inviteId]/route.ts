import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { requireTeamOfficialsManager } from "@/lib/league/officials-route";

type Params = { teamId: string; inviteId: string };

/** Revoke an open invitation of the team (Phase 5): its link stops working. The director or an admin of the team's club; audited. */
export const DELETE = route<Params>("DELETE /api/league/teams/[teamId]/officials/invites/[inviteId]", { ns: "common" }, async (_request, { teamId, inviteId }) => {
  const manager = await requireTeamOfficialsManager(teamId);
  const revoked = await db.leagueInvite.updateMany({ where: { id: inviteId, teamId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  if (revoked.count === 0) {
    const tL = await getTranslations("leagueApi");
    return NextResponse.json({ error: tL("officials.officialNotFound"), code: "officialNotFound" }, { status: 404 });
  }
  await logAudit({
    tournamentId: manager.team.tournamentId,
    actor: userActor(manager.session),
    type: "TEAM_UPDATED",
    entity: { type: "team", id: teamId },
    meta: { official: "inviteRevoked", inviteId, via: manager.via },
  });
  return NextResponse.json({ ok: true });
});
