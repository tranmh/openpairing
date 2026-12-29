import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { loadCaptainMatchView } from "@/lib/league/captain-view";
import { leagueNotFound } from "@/lib/league/match-facts-route";

type Params = { teamId: string; matchId: string };

/**
 * One match of the team as its officials see it (Phase 5): facts, the own
 * lineup and squad, the opponent's lineup as released, boards, the report
 * with the actions the user may take, the trail, postponement requests.
 * A match of another team answers 404.
 */
export const GET = route<Params>("GET /api/league/teams/[teamId]/matches/[matchId]", { ns: "common" }, async (_request, { teamId, matchId }) => {
  const { roles, user, grantEnded } = authed(await requireTeamOfficialAccess(teamId, { roles: ["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"], read: true }));
  const view = await loadCaptainMatchView({ teamId, matchId, roles, userId: user.id, grantEnded });
  if (!view) return leagueNotFound("matchNotFound");
  return NextResponse.json(view);
});
