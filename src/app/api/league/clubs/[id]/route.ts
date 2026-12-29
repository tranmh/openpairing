import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { checkOwnership, requireClubOfficialAccess, requireLeagueClubAccess } from "@/lib/auth-helpers";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { loadLeagueClub, loadOfficialClubIds } from "@/lib/league/club-store";
import { leagueClubSchema, toLeagueClubData } from "@/lib/validations/league";

type Params = { id: string };

/**
 * One club with its venues and teams; `canEdit` = the viewer may change it.
 * The manage tier, or an admin of the club (Phase 5: its own club only; it
 * sees the contact data and may edit the club's data and venues).
 */
export const GET = route<Params>(
  "GET /api/league/clubs/[id]",
  { ns: "common" },
  async (_request, { id }) => {
    const { user } = authed(await requireClubOfficialAccess(id, { allowManagers: true }));
    const officialClubIds = await loadOfficialClubIds(user.id);
    const club = await loadLeagueClub(id, { id: user.id, role: user.role, officialClubIds });
    if (!club) {
      const tL = await getTranslations("leagueApi");
      return NextResponse.json({ error: tL("clubNotFound") }, { status: 404 });
    }
    return NextResponse.json({ ...club, canEdit: checkOwnership(user.role, user.id, club.createdById) || officialClubIds.has(club.id) });
  },
);

export const PUT = route<Params>(
  "PUT /api/league/clubs/[id]",
  { ns: "common" },
  async (request, { id }) => {
    // The club's creator / the admin tier, or an admin of the club (Phase 5).
    authed(await requireClubOfficialAccess(id, { allowOwner: true }));
    const body = await parseBody(request, leagueClubSchema, { ns: "common", key: "validationFailed" });
    const club = await db.leagueClub.update({ where: { id }, data: toLeagueClubData(body) });
    return NextResponse.json(club);
  },
);

/**
 * Deletes the club and its venues. A club that fields a team is kept (409
 * clubHasTeams): the teams of past seasons name it.
 */
export const DELETE = route<Params>(
  "DELETE /api/league/clubs/[id]",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireLeagueClubAccess(id));
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "LeagueClub" WHERE "id" = ${id} FOR UPDATE`;
      const teams = await tx.team.count({ where: { leagueClubId: id } });
      if (teams > 0) {
        const tL = await getTranslations("leagueApi");
        exit(NextResponse.json({ error: tL("clubHasTeams", { count: teams }) }, { status: 409 }));
      }
      await tx.leagueClub.delete({ where: { id } });
    });
    return NextResponse.json({ success: true });
  },
);
