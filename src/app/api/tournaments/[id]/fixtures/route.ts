import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { fixtureJson, fixtureNotices, teamFixtures } from "@/lib/league/fixtures";
import { loadDivisionVenues, loadTournamentFixtures } from "@/lib/league/fixtures-load";
import { requireFactsDivision } from "@/lib/league/match-facts-route";

type Params = { id: string };

/**
 * The fixture list of a league division (docs/plans/team-leagues.md,
 * Phase 3): every match with its effective date and venue, in calendar order,
 * and the conflict notices (one team twice on a day, a club's two home
 * matches at one venue and time), and the venues of the division's clubs
 * (the choices of a match's venue). `?teamId=`: one team's matches. Team
 * tournaments only.
 */
export const GET = route<Params>("GET /api/tournaments/[id]/fixtures", { ns: "common" }, async (request, { id }) => {
  const { access } = authed(await requireTournamentReadAccess(id));
  await requireFactsDivision(id);
  const teamId = new URL(request.url).searchParams.get("teamId");
  const all = await loadTournamentFixtures(id);
  const fixtures = teamId ? teamFixtures(all, teamId) : all;
  return NextResponse.json({
    // The director's remark is internal: a foreign arbiter (READ_ONLY) reads the public one only (final review B2).
    fixtures: fixtures.map((f) => fixtureJson(f, { remarks: access === "READ_ONLY" ? "public" : "internal" })),
    notices: fixtureNotices(all),
    venues: await loadDivisionVenues(id),
  });
});
