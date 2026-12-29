import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { loadTeamPenalties } from "@/lib/league/penalties";
import { teamPenaltySchema } from "@/lib/validations/league";
import { checkPenaltyRules } from "./_shared/rules";

type Params = { id: string };

/**
 * Point deductions of a league division's teams (`TeamPenalty`,
 * docs/plans/team-leagues.md, Phase 2b, finding P5): match points and board
 * points taken off a team's totals in every table that shows them, with the
 * reason and the date the league decided it; each one a footnote of the
 * tables. GET for whoever may view the tournament; POST for whoever may
 * change it, in the activity log as TEAM_UPDATED (`meta.penalty`). A team
 * league table only (team round robin, team Swiss).
 */
export const GET = route<Params>("GET /api/tournaments/[id]/team-penalties", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return NextResponse.json(await loadTeamPenalties(id));
});

export const POST = route<Params>("POST /api/tournaments/[id]/team-penalties", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, teamPenaltySchema, { ns: "common", key: "validationFailed" });
  const tL = await getTranslations("leagueApi");
  const refuse = (status: number, key: string): never => exit(NextResponse.json({ error: tL(key) }, { status }));

  const created = await db.$transaction(async (tx) => {
    await checkPenaltyRules(tx, id, body, tL);
    // The team row: a team deleted meanwhile is a 404, not a foreign-key 500.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Team" WHERE "id" = ${body.teamId} AND "tournamentId" = ${id} FOR UPDATE`;
    if (locked.length === 0) refuse(404, "teamNotFound");
    const penalty = await tx.teamPenalty.create({
      data: {
        tournamentId: id,
        teamId: body.teamId,
        matchPoints: body.matchPoints,
        boardPoints: body.boardPoints,
        reason: body.reason,
        decidedOn: new Date(`${body.decidedOn}T00:00:00Z`),
        fromRound: body.fromRound ?? null,
      },
      select: { id: true },
    });
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TEAM_UPDATED",
        entity: { type: "team", id: body.teamId },
        after: { penalty: { id: penalty.id, ...body, fromRound: body.fromRound ?? null } },
        meta: { penalty: "added" },
      },
      tx,
    );
    return penalty;
  });
  return NextResponse.json(created, { status: 201 });
});
