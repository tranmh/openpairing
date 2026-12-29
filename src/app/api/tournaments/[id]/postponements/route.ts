import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { requireFactsDivision } from "@/lib/league/match-facts-route";
import { OPEN_POSTPONEMENT_STATUSES } from "@/lib/league/postponement";
import { POSTPONEMENT_SELECT, postponementJson } from "@/lib/league/postponement-apply";
import { officialPostponementJson } from "@/lib/league/postponement-route";

type Params = { id: string };

/**
 * The postponement requests of a division (docs/plans/team-leagues.md,
 * Phase 3), newest first, with the match (round, teams); `?open=1`: only
 * those still waiting for a decision.
 */
export const GET = route<Params>("GET /api/tournaments/[id]/postponements", { ns: "common" }, async (request, { id }) => {
  const { access } = authed(await requireTournamentReadAccess(id));
  await requireFactsDivision(id);
  const open = new URL(request.url).searchParams.get("open") === "1";
  const rows = await db.postponementRequest.findMany({
    where: { tournamentId: id, ...(open ? { status: { in: [...OPEN_POSTPONEMENT_STATUSES] } } : {}) },
    orderBy: { createdAt: "desc" },
    select: {
      ...POSTPONEMENT_SELECT,
      teamPairing: {
        select: {
          round: { select: { roundNumber: true } },
          homeTeam: { select: { id: true, name: true } },
          awayTeam: { select: { id: true, name: true } },
        },
      },
    },
  });
  return NextResponse.json(
    rows.map(({ teamPairing, ...r }) => ({
      // A foreign arbiter (READ_ONLY) gets names, no user ids — as the per-match list (final review B2).
      ...(access === "READ_ONLY" ? officialPostponementJson(postponementJson(r)) : postponementJson(r)),
      roundNumber: teamPairing.round.roundNumber,
      homeTeam: teamPairing.homeTeam,
      awayTeam: teamPairing.awayTeam,
    })),
  );
});
