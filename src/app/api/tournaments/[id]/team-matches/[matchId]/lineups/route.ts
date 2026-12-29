import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { readMatchLineups, requireLineupDivision } from "@/lib/league/lineup-route";
import { leagueNotFound } from "@/lib/league/match-facts-route";

type Params = { id: string; matchId: string };

/**
 * The lineups of one league match (docs/plans/team-leagues.md, Phase 4):
 * per side the team's squad list (live on the server, the checked-out
 * snapshot offline) with each entry's appearances this season, the team's
 * players outside the list, the stored lineup and its rule violations, and
 * whether the cross-team rules were checked across the season or (offline)
 * within the division only. A division in league mode only (400
 * `lineupNotLeagueDivision`; individual types 400 `notATeamTournament`).
 */
export const GET = route<Params>("GET /api/tournaments/[id]/team-matches/[matchId]/lineups", { ns: "common" }, async (_request, { id, matchId }) => {
  // Read access: the director, his collaborators and a read token of theirs.
  // A foreign arbiter (READ_ONLY) never reaches a league-mode division
  // (`readAccessFromPermission`, final review B2): he would read the other
  // team's lineup before his own team submits. The squad entries carry only
  // what the dialog shows (name,
  // rank, team number, guest, status, validity, ratings, title — no contact
  // data or identity keys: `lineupSquadEntryJson`, review finding M2).
  const { access } = authed(await requireTournamentReadAccess(id));
  const division = await requireLineupDivision(id);
  const body = await readMatchLineups(division, matchId);
  if (!body) return leagueNotFound("matchNotFound");
  // Defence in depth: a READ_ONLY reader would get no user ids (Phase 5 review M5 sweep).
  if (access === "READ_ONLY") {
    for (const side of [body.home, body.away]) if (side?.lineup) side.lineup = { ...side.lineup, submittedById: null };
  }
  return NextResponse.json(body);
});
