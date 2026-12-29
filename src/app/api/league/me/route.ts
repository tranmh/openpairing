import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireAuth } from "@/lib/auth-helpers";
import { loadMyLeagueRoles } from "@/lib/league/officials";

/**
 * What the signed-in user holds in the leagues (Phase 5): the teams they are
 * an official of (division, season, club, roles) and the clubs they
 * administer. Any account; empty lists for one without grants.
 */
export const GET = route("GET /api/league/me", { ns: "common" }, async () => {
  const { user } = authed(await requireAuth());
  return NextResponse.json(await loadMyLeagueRoles(user.id));
});
