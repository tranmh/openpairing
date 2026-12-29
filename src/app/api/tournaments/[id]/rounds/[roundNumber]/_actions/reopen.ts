/**
 * `PATCH /api/tournaments/[id]/rounds/[roundNumber]` `{ action: "reopen" }`.
 * The round lock and the status write live in src/lib/rounds/reopen.ts.
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { reopenRoundTx } from "@/lib/rounds/reopen";
import { exit, pass } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { getRound, roundGoneResponse, type PatchContext } from "./shared";

/**
 * Reopen a COMPLETED round to correct a wrong result.
 * Allowed even when later rounds exist; we never touch their pairings. In a
 * bracket, a correction that would give a match another winner after a later
 * round was paired from it is refused at the result write
 * (KO_RESULT_LATER_ROUND, src/lib/results/ko-later-round.ts).
 * Once all results are present again, the normal result-update path
 * re-locks the round to COMPLETED via the existing auto-complete logic.
 */
export async function reopenRound(
  ctx: PatchContext,
  permission: Parameters<typeof requireConfigPermission>[0],
) {
  const { id, roundNumber, session, tApi, round } = ctx;
  if (round.status !== "COMPLETED") {
    return NextResponse.json(
      { error: tApi("roundNotCompleted") },
      { status: 400 }
    );
  }
  // Reopening reverts a finalized result set — config-level, not an
  // ordinary operations task. OPERATIONS collaborators are blocked.
  pass(await requireConfigPermission(permission));

  await db.$transaction(async (tx) => {
    // The round lock, the status re-checked under it, the write (lib).
    const reopened = await reopenRoundTx(tx, round.id);
    if (!reopened.ok && reopened.code === "ROUND_GONE") exit(roundGoneResponse(ctx));
    if (!reopened.ok) {
      exit(
        NextResponse.json(
          { error: tApi("roundNotCompleted") },
          { status: 400 }
        ),
      );
    }
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "ROUND_REOPENED",
        entity: { type: "round", id: String(roundNumber) },
        before: { status: round.status },
        after: { status: "IN_PROGRESS" },
        meta: { roundNumber },
      },
      tx,
    );
  }, ROUND_WRITE_TX);

  // Reopening the final round un-finishes the tournament (COMPLETED →
  // IN_PROGRESS); a decided bracket (knockout, a pipeline's last knockout
  // stage) is reopened with it — the generation decides it again.
  await syncTournamentStatus(id);

  const reopenedRound = await getRound(id, roundNumber);
  return NextResponse.json(reopenedRound);
}
