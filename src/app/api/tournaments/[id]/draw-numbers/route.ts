import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireConfigPermission, requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { bergerSize, drawByLot, drawNumbersRefusal } from "@/lib/league/draw-numbers";
import { lockTournamentTeams } from "@/lib/rounds/lock";
import { isSystem } from "@/lib/tournament-types";
import { drawNumbersPutSchema } from "@/lib/validations/match-facts";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

const TEAM_SELECT = { id: true, name: true, startingRank: true, drawNumber: true, active: true } as const;

async function requireRoundRobinDivision(id: string) {
  const tL = await getTranslations("leagueApi");
  const t = await db.tournament.findUnique({ where: { id }, select: { type: true } });
  if (!t) exit(NextResponse.json({ error: tL("tournamentNotFound") }, { status: 404 }));
  // Draw numbers are the positions of the Berger table: a team round robin
  // only (a team Swiss / knockout pairs from the standings or the bracket;
  // the individual types have no team).
  if (!isSystem(t!.type, "RR_TEAM")) exit(NextResponse.json({ error: tL("drawNumbersNotRoundRobin") }, { status: 400 }));
  return tL;
}

/** The draw numbers of a team round robin's teams (docs/plans/team-leagues.md, Phase 3). */
export const GET = route<Params>("GET /api/tournaments/[id]/draw-numbers", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  await requireRoundRobinDivision(id);
  const teams = await db.team.findMany({ where: { tournamentId: id }, orderBy: [{ startingRank: "asc" }, { id: "asc" }], select: TEAM_SELECT });
  const active = teams.filter((t) => t.active);
  return NextResponse.json({ size: bergerSize(active.length), teams });
});

/**
 * Set the draw numbers (`mode: "set"`), draw them by lot (`"lot"`) or clear
 * them (`"clear"`). The schedule is generated from them (`bergerPositions`);
 * once it is, they are fixed (409 `drawNumbersAfterSchedule`). A number
 * outside 1..table size or taken twice: 400 `drawNumbersInvalid`. Withdrawn
 * teams keep none. In the activity log as TEAM_UPDATED.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/draw-numbers", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const tL = await requireRoundRobinDivision(id);
  const body = await parseBody(request, drawNumbersPutSchema, { ns: "common", key: "validationFailed" });

  const result = await db.$transaction(async (tx) => {
    await lockTournamentTeams(tx, id);
    const generated = await tx.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
    if (generated > 0) exit(NextResponse.json({ error: tL("drawNumbersAfterSchedule") }, { status: 409 }));
    const teams = await tx.team.findMany({ where: { tournamentId: id }, orderBy: [{ startingRank: "asc" }, { id: "asc" }], select: TEAM_SELECT });
    const active = teams.filter((t) => t.active);
    let next: Map<string, number | null>;
    if (body.mode === "lot") next = drawByLot(active.map((t) => t.id));
    else if (body.mode === "clear") next = new Map(teams.map((t) => [t.id, null]));
    else {
      const sent = new Map(body.drawNumbers.map((d) => [d.teamId, d.drawNumber]));
      const unknown = [...sent.keys()].find((teamId) => !teams.some((t) => t.id === teamId));
      if (unknown) exit(NextResponse.json({ error: tL("teamNotFound") }, { status: 404 }));
      next = new Map(teams.map((t) => [t.id, sent.has(t.id) ? sent.get(t.id)! : t.drawNumber]));
    }
    // A withdrawn team is not in the schedule: no number.
    for (const t of teams) if (!t.active) next.set(t.id, null);
    const refusal = drawNumbersRefusal(active.map((t) => ({ id: t.id, drawNumber: next.get(t.id) ?? null })));
    if (refusal) {
      exit(NextResponse.json({ error: tL("drawNumbersInvalid", { drawNumber: refusal.params.drawNumber, max: refusal.params.max }), code: refusal.code, details: refusal.params }, { status: 400 }));
    }
    const changed = teams.filter((t) => (next.get(t.id) ?? null) !== t.drawNumber);
    for (const t of changed) await tx.team.update({ where: { id: t.id }, data: { drawNumber: next.get(t.id) ?? null } });
    if (changed.length > 0) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TEAM_UPDATED",
          entity: { type: "tournament", id },
          before: { drawNumbers: Object.fromEntries(changed.map((t) => [t.name, t.drawNumber])) },
          after: { drawNumbers: Object.fromEntries(changed.map((t) => [t.name, next.get(t.id) ?? null])) },
          meta: { drawNumbers: body.mode },
        },
        tx,
      );
    }
    return tx.team.findMany({ where: { tournamentId: id }, orderBy: [{ startingRank: "asc" }, { id: "asc" }], select: TEAM_SELECT });
    // Every team row of the tournament (up to 500, one by one): the
    // tournament-write policy's limits (review finding 22).
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ size: bergerSize(result.filter((t) => t.active).length), teams: result });
});
