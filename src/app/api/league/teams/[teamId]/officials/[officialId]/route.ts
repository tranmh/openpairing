import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { requireTeamOfficialsManager } from "@/lib/league/officials-route";

type Params = { teamId: string; officialId: string };

/**
 * Remove a team official (Phase 5): the grant goes, the account stays. The
 * division's director or an admin of the team's club. 404 for an official
 * of another team.
 */
export const DELETE = route<Params>("DELETE /api/league/teams/[teamId]/officials/[officialId]", { ns: "common" }, async (_request, { teamId, officialId }) => {
  const manager = await requireTeamOfficialsManager(teamId);
  const removed = await db.teamOfficial.deleteMany({ where: { id: officialId, teamId } });
  if (removed.count === 0) {
    const tL = await getTranslations("leagueApi");
    return NextResponse.json({ error: tL("officials.officialNotFound"), code: "officialNotFound" }, { status: 404 });
  }
  await logAudit({
    tournamentId: manager.team.tournamentId,
    actor: userActor(manager.session),
    type: "TEAM_UPDATED",
    entity: { type: "team", id: teamId },
    meta: { official: "removed", officialId, via: manager.via },
  });
  return NextResponse.json({ ok: true });
});
