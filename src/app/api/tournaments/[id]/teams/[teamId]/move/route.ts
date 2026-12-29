import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, exit, parseBody, route } from "@/lib/api/route";
import { SEASON_FACT_SELECT, inLeagueSeason } from "@/lib/league/season-fact";
import { moveTeamTx, teamMoveRefusal, type TeamMoveDivision } from "@/lib/league/team-move";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { teamMoveSchema } from "@/lib/validations/league";

type Params = { id: string; teamId: string };

const DIVISION_SELECT = {
  id: true,
  name: true,
  type: true,
  eventId: true,
  isTestCopy: true,
  ...SEASON_FACT_SELECT,
  _count: { select: { roundsList: true } },
} as const;

/**
 * Move a team to another division of the same league season (league WTO
 * port, phase 6): `{ targetTournamentId }`. The team keeps its row — club,
 * club number (its squad list entries stay valid), officials, participation
 * — and takes its members along (`moveTeamTx`). Only while neither division
 * has a round: TEAM_MOVE_STARTED; a target that is no other division of the
 * same season: TEAM_MOVE_OTHER_SEASON (both explained, class ii). The
 * director needs write access to both divisions. Audit TEAM_UPDATED on both
 * (`meta.move`).
 */
export const POST = route<Params>("POST /api/tournaments/[id]/teams/[teamId]/move", { ns: "common" }, async (request, { id, teamId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, teamMoveSchema, { ns: "common", key: "validationFailed" });
  const tApi = await getTranslations("tournamentApi");
  const tL = await getTranslations("leagueApi");
  const team = await db.team.findFirst({ where: { id: teamId, tournamentId: id }, select: { id: true, name: true } });
  if (!team) exit(NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 }));
  if (body.targetTournamentId === id) exit(NextResponse.json({ error: tL("teamMoveSameDivision") }, { status: 400 }));
  authed(await requireTournamentAccess(body.targetTournamentId));

  const read = (tid: string) => db.tournament.findUnique({ where: { id: tid }, select: DIVISION_SELECT });
  const [source, target] = await Promise.all([read(id), read(body.targetTournamentId)]);
  if (!source || !target) exit(NextResponse.json({ error: tL("teamMoveDivisionGone") }, { status: 404 }));
  const division = (t: NonNullable<typeof source>): TeamMoveDivision => ({
    id: t.id,
    name: t.name,
    type: t.type,
    eventId: t.eventId,
    leagueSeason: inLeagueSeason(t),
    isTestCopy: t.isTestCopy,
    hasRound: t._count.roundsList > 0,
  });
  const refusal = teamMoveRefusal(division(source), division(target), team);
  if (refusal) blocked(refusal, id);

  const outcome = await db.$transaction(async (tx) => {
    const moved = await moveTeamTx(tx, { sourceId: id, targetId: target.id, teamId });
    if (moved.kind === "started") {
      const started = moved.divisionId === id ? source : target;
      blocked(
        { code: "TEAM_MOVE_STARTED", error: { ns: "leagueApi", key: "teamMoveStarted" }, params: { team: team.name, division: started.name } },
        id,
      );
    }
    if (moved.kind === "gone") exit(NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 }));
    const move = { teamId, team: team.name, from: { id, name: source.name }, to: { id: target.id, name: target.name }, players: moved.players };
    for (const tournamentId of [id, target.id]) {
      await logAudit(
        { tournamentId, actor: userActor(session), type: "TEAM_UPDATED", entity: { type: "team", id: teamId }, meta: { move } },
        tx,
      );
    }
    return moved;
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ teamId, targetTournamentId: target.id, players: outcome.kind === "moved" ? outcome.players : 0 });
});
