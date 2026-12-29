import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { loadTeamOfficialsView } from "@/lib/league/officials";
import { inviteAndMail, inviterName, requireTeamOfficialsManager, requireTeamOfficialsViewer, teamLabel } from "@/lib/league/officials-route";
import { teamOfficialInviteSchema } from "@/lib/validations/league-officials";

type Params = { teamId: string };

/**
 * A team's officials (captain, deputy, mail recipients) and open
 * invitations (docs/plans/team-leagues.md, Phase 5). The division's director
 * and the admins of the team's club see the addresses and the registration's
 * captain e-mail (`suggestedEmail`, the invitation's default); the team's own
 * officials see the names only.
 */
export const GET = route<Params>("GET /api/league/teams/[teamId]/officials", { ns: "common" }, async (_request, { teamId }) => {
  const { canManage } = await requireTeamOfficialsViewer(teamId);
  const view = await loadTeamOfficialsView(teamId, { withEmails: canManage });
  return NextResponse.json({ ...view, canManage });
});

/**
 * Invite a team official by e-mail: the invitation row (token hashed,
 * 14 days, single use) and the mail with the link. 409 alreadyOfficial,
 * 429 inviteRateLimited (3 an hour per address, as the magic links).
 */
export const POST = route<Params>("POST /api/league/teams/[teamId]/officials", { ns: "common" }, async (request, { teamId }) => {
  const manager = await requireTeamOfficialsManager(teamId);
  const body = await parseBody(request, teamOfficialInviteSchema, { ns: "common", key: "validationFailed" });
  const invite = await inviteAndMail({
    email: body.email,
    target: { kind: "team", teamId, clubId: manager.team.leagueClubId, role: body.role },
    invitedById: manager.userId,
    inviterName: await inviterName(manager.userId),
    targetLabel: teamLabel(manager.team),
  });
  await logAudit({
    tournamentId: manager.team.tournamentId,
    actor: userActor(manager.session),
    type: "TEAM_UPDATED",
    entity: { type: "team", id: teamId },
    meta: { official: "invited", role: body.role, via: manager.via },
  }, db);
  return NextResponse.json(invite, { status: 201 });
});
