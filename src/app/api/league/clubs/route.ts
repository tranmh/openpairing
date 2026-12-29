import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireArbiterOrAdmin } from "@/lib/auth-helpers";
import { authed, parseBody, route, validate } from "@/lib/api/route";
import { listLeagueClubs } from "@/lib/league/club-store";
import { leagueClubListQuerySchema, leagueClubSchema, toLeagueClubData } from "@/lib/validations/league";

/**
 * League clubs (docs/plans/team-leagues.md, Phase 2). Every manage-tier user
 * reads and creates clubs: a club plays in the leagues of several organizers.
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
    const { user } = authed(await requireArbiterOrAdmin());
    const body = await parseBody(request, leagueClubSchema, { ns: "common", key: "validationFailed" });
    const club = await db.leagueClub.create({
      data: { ...toLeagueClubData(body), createdById: user.id },
    });
    return NextResponse.json(club, { status: 201 });
  },
);
