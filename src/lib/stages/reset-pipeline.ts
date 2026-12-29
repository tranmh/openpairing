import type { StageExecutor } from "./types";

/**
 * Put a tournament's stages back to how a fresh pipeline looks before round 1
 * (the tournament reset, `POST /api/tournaments/[id]/reset`). Run inside the
 * caller's transaction, after every round is gone and after the Tournament row
 * (global lock order, src/lib/rounds/lock.ts: Stage rows after the Tournament
 * row; the slots under a stage after it).
 *
 * - Playoff mini-stages are deleted: they are runtime artifacts of a tie at a
 *   cut (`insertPlayoffStage`), the copy route skips them for the same reason,
 *   and their slots go with them (`StageSlot.stageId` cascades).
 * - The gap a playoff opened is closed again (two-phase, like
 *   `shiftStageIndexes`), so the indexes are dense as authored.
 * - A stage after the first loses its roster: it came from the previous
 *   stage's cut (`executeTransition`), exactly as `syncStageGroups` never seeds
 *   it from the field (`seedRosterFromField: index === 0`). Its authored groups
 *   stay. The first stage keeps its roster; generation rebuilds it anyway.
 * - Every stage is PENDING again.
 *
 * A single-stage tournament (the implicit stage) only gets its status back.
 */
export async function resetStagePipeline(
  tx: StageExecutor,
  tournamentId: string,
): Promise<void> {
  await tx.stage.deleteMany({ where: { tournamentId, isPlayoff: true } });

  const stages = await tx.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, index: true },
  });

  const moved = stages.filter((stage, position) => stage.index !== position);
  // Phase 1 — park at `-(index + 1)`: unique, and no row ever holds a negative
  // index. Phase 2 — the dense indexes, into a range nothing occupies any more.
  for (const stage of moved) {
    await tx.stage.update({ where: { id: stage.id }, data: { index: -(stage.index + 1) } });
  }
  for (const stage of moved) {
    await tx.stage.update({ where: { id: stage.id }, data: { index: stages.indexOf(stage) } });
  }

  const laterStageIds = stages.slice(1).map((stage) => stage.id);
  if (laterStageIds.length > 0) {
    await tx.stageSlot.deleteMany({ where: { stageId: { in: laterStageIds } } });
  }

  await tx.stage.updateMany({
    where: { tournamentId },
    data: { status: "PENDING" },
  });
}
