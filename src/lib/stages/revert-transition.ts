import type { StageExecutor } from "./types";
import { shiftStageIndexes } from "./stage-index";

export interface RevertTransitionInput {
  stage: { id: string };
  /** The REAL next stage — never the playoff (that one is passed separately). */
  nextStage: { id: string };
  /**
   * The playoff mini-stage a `tieAtCut: "PLAYOFF"` close inserted, when one
   * exists. Reopening the closing stage has to delete it: its roster came from a
   * cut that is about to be recomputed, so leaving it behind would strand a
   * PENDING stage in the middle of the pipeline (and `resolveActiveStage` would
   * hand the arbiter that stage instead of the reopened one).
   *
   * The caller must have verified the playoff has NO rounds — see the reopen
   * route's `STAGE_REOPEN_BLOCKED` guard.
   */
  playoff?: { id: string; index: number; tournamentId: string };
}

/**
 * Undo a close while the next stage has not been played into: drop the
 * materialized roster and hand the stage back to the arbiter.
 *
 * The caller must have verified that the next stage (and the playoff, if any) has
 * zero rounds — this function only performs the writes, inside the caller's
 * transaction.
 */
export async function revertTransition(
  tx: StageExecutor,
  input: RevertTransitionInput,
): Promise<{ slotsRemoved: number; playoffRemoved: boolean }> {
  const removed = await tx.stageSlot.deleteMany({
    where: { stageId: input.nextStage.id },
  });

  if (input.playoff) {
    // The playoff's own StageSlots go with it (`StageSlot.stageId` is
    // onDelete: Cascade); its rounds cannot exist (guarded by the caller), and
    // `Round.stageId` is SetNull anyway, so no played round could ever be lost.
    await tx.stage.delete({ where: { id: input.playoff.id } });
    // Close the gap the insertion opened, so indexes stay dense and a second
    // close inserts at the same position again.
    await shiftStageIndexes(tx, {
      tournamentId: input.playoff.tournamentId,
      afterIndex: input.playoff.index,
      delta: -1,
    });
  }

  await tx.stage.update({
    where: { id: input.stage.id },
    data: { status: "ACTIVE" },
  });
  await tx.stage.update({
    where: { id: input.nextStage.id },
    data: { status: "PENDING" },
  });
  return { slotsRemoved: removed.count, playoffRemoved: input.playoff !== undefined };
}

/**
 * After a package deletion took every round of a pipeline's first stage
 * (review finding 3 of the WAM knockout on stages; `deleteRoundTx`): the
 * pipeline back to where it was before round 1, in the same transaction. The
 * stage after the first one has no round (a package deletion only runs when
 * every round is of one stage), so the close is undone as a stage reopen
 * does (`revertTransition`: its seeded slots and an inserted playoff
 * removed, the stage PENDING), and the first stage goes back to PENDING (a
 * stage becomes ACTIVE with its first round, `markStageActive`). Nothing for
 * a single-stage tournament. Stage rows after the Tournament row (global lock
 * order, src/lib/rounds/lock.ts).
 */
export async function resetPipelineBeforeRoundOne(
  tx: StageExecutor,
  tournamentId: string,
): Promise<{ reset: boolean }> {
  const stages = await tx.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, index: true, isPlayoff: true, parentStageId: true },
  });
  const first = stages[0];
  const next = stages.find((stage) => stage.index > (first?.index ?? 0) && !stage.isPlayoff);
  if (!first || !next) return { reset: false };
  const playoff = stages.find((stage) => stage.isPlayoff && stage.parentStageId === first.id);
  await revertTransition(tx, {
    stage: { id: first.id },
    nextStage: { id: next.id },
    ...(playoff ? { playoff: { id: playoff.id, index: playoff.index, tournamentId } } : {}),
  });
  await tx.stage.update({ where: { id: first.id }, data: { status: "PENDING" } });
  return { reset: true };
}
