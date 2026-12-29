import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { fixtureJson, teamFixtures } from "@/lib/league/fixtures";
import { loadTournamentFixtures } from "@/lib/league/fixtures-load";
import { isTeamSystem } from "@/lib/tournament-types";

type Params = { slugOrId: string };

/**
 * The public fixture list of a published team tournament
 * (docs/plans/team-leagues.md, Phase 3): every match with its date, venue,
 * postponed marker and remarks, in calendar order; `?teamId=`: one team's.
 * An individual tournament has no team match: an empty list.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/fixtures.json", { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  if (!isTeamSystem(tournament.type)) return NextResponse.json({ fixtures: [] });
  const teamId = new URL(request.url).searchParams.get("teamId");
  const all = await loadTournamentFixtures(tournament.id);
  const fixtures = teamId ? teamFixtures(all, teamId) : all;
  return NextResponse.json({ fixtures: fixtures.map((f) => fixtureJson(f, { remarks: "public", publicView: true })) });
});
