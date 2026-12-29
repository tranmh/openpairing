import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { loadClubOfficialsView } from "@/lib/league/officials";
import { auditClubOfficial, inviteAndMail, inviterName, requireClubAdminsManager } from "@/lib/league/officials-route";
import { clubOfficialInviteSchema } from "@/lib/validations/league-officials";

type Params = { id: string };

/**
 * A club's admins and open invitations (Phase 5), with addresses: the club's
 * admins and the admin tier; the club's creator only while the club has no
 * admin (review m8, `requireClubAdminsManager`).
 */
export const GET = route<Params>("GET /api/league/clubs/[id]/officials", { ns: "common" }, async (_request, { id }) => {
  await requireClubAdminsManager(id);
  return NextResponse.json(await loadClubOfficialsView(id, { withEmails: true }));
});

/**
 * Invite a club admin by e-mail (as the team invitations: hashed token,
 * 14 days, single use, the limits per address and per inviter). The club's
 * admins and the admin tier; never the club's creator as such (403
 * clubAdminsByAdmins, final review B3). Audited in the system audit log (review m4).
 */
export const POST = route<Params>("POST /api/league/clubs/[id]/officials", { ns: "common" }, async (request, { id }) => {
  const { user } = await requireClubAdminsManager(id);
  const body = await parseBody(request, clubOfficialInviteSchema, { ns: "common", key: "validationFailed" });
  const club = await db.leagueClub.findUniqueOrThrow({ where: { id }, select: { id: true, name: true } });
  const invite = await inviteAndMail({
    email: body.email,
    target: { kind: "club", clubId: id, role: body.role },
    invitedById: user.id,
    inviterName: await inviterName(user.id),
    targetLabel: club.name,
  });
  await auditClubOfficial({ actor: user, step: "invited", club, details: { inviteId: invite.id, email: body.email } });
  return NextResponse.json(invite, { status: 201 });
});
