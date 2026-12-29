/**
 * `convertType` before round 1 (no non-PENDING round): the `tx` steps of the
 * conversion transaction up to the FIDE revoke and the audit entries — the
 * round lock, "no started round" under the lock, the Tournament write, the
 * discarded PENDING placeholders, the stage plan collapsed (or refused), the
 * implicit stage synced to the new type and "no started round" once more.
 *
 * The route's action (`src/app/api/tournaments/[id]/_actions/convert-type.ts`)
 * keeps the plan, the acknowledgements, the auto-backup, the transaction
 * opener, the FIDE revoke, the audit entries, the tiebreak reset and the
 * responses; it answers a refused outcome inside the transaction, so the
 * transaction rolls back. This writer does no audit.
 */
import type { Prisma, Tournament } from "@/generated/prisma/client";
import type { ConversionData } from "@/lib/tournament-conversion";
import { collapseToFirstStage } from "@/lib/tournament-conversion-apply";
import { syncImplicitStageToType } from "@/lib/stages/ensure-stage";
import { lockTournamentRounds } from "@/lib/rounds/lock";

type Tx = Prisma.TransactionClient;

export type ConvertBeforeRoundsOutcome =
  | { ok: true; tournament: Tournament; stagesRemoved: number }
  /** A round was started (before or after the writes): the 400 `cannotConvertWithRounds`. */
  | { ok: false; reason: "ROUND_STARTED" }
  /** A stage was added while the request waited: the block CONVERT_REPLACES_STAGE_PLAN. */
  | { ok: false; reason: "MULTI_STAGE"; stageCount: number };

export async function convertBeforeRoundsTx(
  tx: Tx,
  args: {
    tournamentId: string;
    data: ConversionData;
    discardPendingRounds: boolean;
    /** The block CONVERT_REPLACES_STAGE_PLAN was accepted. */
    replacesStagePlan: boolean;
  },
): Promise<ConvertBeforeRoundsOutcome> {
  const { tournamentId: id, data, discardPendingRounds, replacesStagePlan } = args;
  // Rounds first, ascending, then the Tournament row (global lock
  // order, src/lib/rounds/lock.ts): Swiss generation reusing a PENDING
  // placeholder locks that round and updates the tournament after it,
  // so taking the tournament first and deleting the placeholder after
  // was a lock cycle (Postgres aborted one side: a 500). Under the lock
  // the "no started round" guard of the route is repeated: a round
  // generated while this conversion waited answers the same 400 (the
  // route's exit rolls back).
  await lockTournamentRounds(tx, id);
  const startedRounds = await tx.round.count({
    where: { tournamentId: id, status: { not: "PENDING" } },
  });
  if (startedRounds > 0) {
    return { ok: false, reason: "ROUND_STARTED" };
  }
  const t = await tx.tournament.update({
    where: { id },
    data,
  });
  // PENDING placeholders (bye requests, TRF import, restore) are only
  // reused by the Swiss generators; any other system would collide on
  // round 1. The route's auto-backup keeps them.
  if (discardPendingRounds) {
    await tx.round.deleteMany({ where: { tournamentId: id, status: "PENDING" } });
  }
  // Stages after the Tournament row. A stage added while this request
  // waited is answered like the planner would have (rolled back); an
  // accepted stage plan is replaced by its first stage.
  let stagesRemoved = 0;
  if (replacesStagePlan) {
    stagesRemoved = await collapseToFirstStage(tx, id);
  } else {
    const stageCount = (await tx.stage.findMany({ where: { tournamentId: id }, select: { id: true } })).length;
    if (stageCount > 1) {
      return { ok: false, reason: "MULTI_STAGE", stageCount };
    }
  }
  // Round generation dispatches on the stage's pairing system, so the
  // implicit stage must follow the new type (and its new round count).
  await syncImplicitStageToType(tx, t);
  // The guard once more, after the Tournament and Stage writes: a
  // generation creating a brand-new round 1 has no round to meet this
  // conversion at. It takes the Tournament row as its Tournament step
  // (markStageActive) and refuses a changed type; if it held the row
  // first, the update above waited until it committed, and its round is
  // visible to this statement → the same 400, everything rolled back.
  const startedAfterWrites = await tx.round.count({
    where: { tournamentId: id, status: { not: "PENDING" } },
  });
  if (startedAfterWrites > 0) {
    return { ok: false, reason: "ROUND_STARTED" };
  }
  return { ok: true, tournament: t, stagesRemoved };
}
