import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { teamPenaltySchema } from "@/lib/validations/league";
import { checkPenaltyRules } from "../_shared/rules";

type Params = { id: string; penaltyId: string };

const PENALTY_SELECT = {
  id: true,
  teamId: true,
  matchPoints: true,
  boardPoints: true,
  reason: true,
  decidedOn: true,
  fromRound: true,
} as const;

/**
 * One point deduction of a team (`TeamPenalty`, Phase 2b): PUT changes it
 * (another team of the same tournament included), DELETE removes it; both
 * for whoever may change the tournament, in the activity log as TEAM_UPDATED
 * (`meta.penalty`). The row is locked first: two edits run one after the
 * other, and a removed row answers 404. The PUT is held to the POST's rules
 * (`checkPenaltyRules`, review finding 17); the DELETE is not: removing a
 * deduction left over from before a type change (a team table converted to a
 * cup) must stay possible.
 */
export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/team-penalties/[penaltyId]",
  { ns: "common" },
  async (request, { id, penaltyId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const body = await parseBody(request, teamPenaltySchema, { ns: "common", key: "validationFailed" });
    const tL = await getTranslations("leagueApi");
    const refuse = (status: number, key: string): never => exit(NextResponse.json({ error: tL(key) }, { status }));

    const updated = await db.$transaction(async (tx) => {
      const before = await lockPenalty(tx, id, penaltyId);
      if (!before) refuse(404, "penaltyNotFound");
      await checkPenaltyRules(tx, id, body, tL);
      if (body.teamId !== before!.teamId) {
        const team = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "Team" WHERE "id" = ${body.teamId} AND "tournamentId" = ${id} FOR UPDATE`;
        if (team.length === 0) refuse(404, "teamNotFound");
      }
      const after = await tx.teamPenalty.update({
        where: { id: penaltyId },
        data: {
          teamId: body.teamId,
          matchPoints: body.matchPoints,
          boardPoints: body.boardPoints,
          reason: body.reason,
          decidedOn: new Date(`${body.decidedOn}T00:00:00Z`),
          fromRound: body.fromRound ?? null,
        },
        select: PENALTY_SELECT,
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TEAM_UPDATED",
          entity: { type: "team", id: after.teamId },
          before: { penalty: before },
          after: { penalty: after },
          meta: { penalty: "updated" },
        },
        tx,
      );
      return after;
    });
    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/team-penalties/[penaltyId]",
  { ns: "common" },
  async (_request, { id, penaltyId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const tL = await getTranslations("leagueApi");
    await db.$transaction(async (tx) => {
      const before = await lockPenalty(tx, id, penaltyId);
      if (!before) exit(NextResponse.json({ error: tL("penaltyNotFound") }, { status: 404 }));
      await tx.teamPenalty.delete({ where: { id: penaltyId } });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TEAM_UPDATED",
          entity: { type: "team", id: before!.teamId },
          before: { penalty: before },
          meta: { penalty: "removed" },
        },
        tx,
      );
    });
    return NextResponse.json({ success: true });
  },
);

async function lockPenalty(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  tournamentId: string,
  penaltyId: string,
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "TeamPenalty" WHERE "id" = ${penaltyId} AND "tournamentId" = ${tournamentId} FOR UPDATE`;
  if (rows.length === 0) return null;
  return tx.teamPenalty.findUnique({ where: { id: penaltyId }, select: PENALTY_SELECT });
}
