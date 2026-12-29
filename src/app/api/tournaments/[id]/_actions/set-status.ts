import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkManualStatusChange, isManualTournamentStatus, playedRoundWhere } from "@/lib/tournament-settings/set-status";
import { completedAtFor } from "@/lib/tournament-status";
import { logAudit, userActor } from "@/lib/audit";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import type { PutActionContext } from "./context";

/**
 * PUT { action: "setStatus" }: manual finish / reopen control. Lets an arbiter
 * mark a tournament done (or reopen it) explicitly, independent of the
 * automatic round-completion transition. Config permission is enforced by the
 * route before the dispatch.
 */
export async function setStatus({ id, body, authResult, tc, tApi }: PutActionContext): Promise<Response> {
  const requested = body.status;
  if (!isManualTournamentStatus(requested)) {
    return NextResponse.json(
      { error: tc("validationFailed") },
      { status: 400 },
    );
  }
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { status: true },
  });
  if (!tournament) {
    return NextResponse.json({ error: tc("notFound") }, { status: 404 });
  }
  if (tournament.status !== requested) {
    // Finishing needs a played round: a COMPLETED one or an entered result.
    const refusal = checkManualStatusChange(requested, {
      hasPlayedRound: requested === "COMPLETED" && (await db.round.count({ where: playedRoundWhere(id) })) > 0,
    });
    if (refusal) return NextResponse.json({ error: tApi(refusal.code), code: refusal.code }, { status: 400 });
    await db.tournament.update({
      where: { id },
      data: { status: requested, ...completedAtFor(requested) },
    });
    await logAudit({
      tournamentId: id,
      actor: userActor(authResult.session),
      type: "TOURNAMENT_STATUS_CHANGED",
      entity: { type: "tournament", id },
      before: { status: tournament.status },
      after: { status: requested },
      meta: { manual: true },
    });
    if (requested === "COMPLETED") fireTournamentCompleted(id);
  }
  return NextResponse.json({ success: true, status: requested });
}
