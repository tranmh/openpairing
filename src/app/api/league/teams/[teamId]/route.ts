import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { loadCaptainTeamView } from "@/lib/league/captain-view";

type Params = { teamId: string };

/** A team as its officials see it (Phase 5): the matches with their report state. Every official role. */
export const GET = route<Params>("GET /api/league/teams/[teamId]", { ns: "common" }, async (_request, { teamId }) => {
  const { roles } = authed(await requireTeamOfficialAccess(teamId, { roles: ["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"], read: true }));
  const view = await loadCaptainTeamView(teamId, roles);
  return NextResponse.json(view);
});
