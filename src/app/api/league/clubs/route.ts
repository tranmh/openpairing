import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { officialSessionRefusal, requireArbiterOrAdmin, requireAuth } from "@/lib/auth-helpers";
import { authed, parseBody, route, validate } from "@/lib/api/route";
import { createClubOfUser } from "@/lib/league/club-create";
import { listLeagueClubs } from "@/lib/league/club-store";
import { auditClubOfficial } from "@/lib/league/officials-route";
import { leagueClubListQuerySchema, leagueClubSchema, toLeagueClubData } from "@/lib/validations/league";

/**
 * League clubs (docs/plans/team-leagues.md, Phase 2). Every manage-tier user
 * reads the clubs: a club plays in the leagues of several organizers. Every
 * account creates them, one per month, admins without a limit (club-create.ts).
 * Editing is the creator's or the admin tier's (`[id]/route.ts`). Contact
 * data goes to the creator and the admin tier only (`clubContactViewer`).
 */
export const GET = route(
  "GET /api/league/clubs",
  { ns: "common" },
  async (request) => {
    const { user } = authed(await requireArbiterOrAdmin());
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const query = validate(leagueClubListQuerySchema, params, { ns: "common", key: "validationFailed" });
    // Contact data only for the clubs the viewer may see it of (club-store.ts).
    return NextResponse.json(await listLeagueClubs(query, user));
  },
);

export const POST = route(
  "POST /api/league/clubs",
  { ns: "common" },
  async (request) => {
    const { user, session, authKind } = authed(await requireAuth());
    // Who creates a club runs it: a league grant, so not for a session older than the address confirmation.
    const stale = await officialSessionRefusal(session, user.id, authKind);
    if (stale) return stale;
    const body = await parseBody(request, leagueClubSchema, { ns: "common", key: "validationFailed" });
    const created = await createClubOfUser(user, toLeagueClubData(body));
    if (!created.ok) {
      const tL = await getTranslations("league");
      const format = await getFormat();
      return NextResponse.json({ error: tL("clubs.monthlyLimit", { date: format.date(created.nextAt) }), code: "clubMonthlyLimit" }, { status: 409 });
    }
    const { club } = created;
    const actor = { id: user.id, email: user.email };
    await auditClubOfficial({ actor, target: actor, step: "accepted", club, details: { clubCreated: true } });
    return NextResponse.json(club, { status: 201 });
  },
);
