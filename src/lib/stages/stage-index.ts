import type { StageExecutor } from "./types";

/**
 * `Stage.index` rewrites (docs/plans/multi-stage-pipeline.md §Schema).
 *
 * `Stage.index` carries `@@unique([tournamentId, index])`, so ANY bulk index
 * rewrite has to be done in two phases inside one transaction: park every
 * affected row at a NEGATIVE index first, then write the final values into the
 * now-vacant range. A straight per-row `index + 1` loop collides with the index a
 * sibling still holds and the whole transaction 500s — the exact bug
 * `PUT /stages/reorder` fixed with the same pattern.
 *
 * A negative parking range is airtight where a `+1000` offset is not: every index
 * the app ever writes is `>= 0`, so `-(index + 1)` can never collide with a
 * legitimately large existing index.
 *
 * Extracted into its own module (rather than living in `playoff.ts` or
 * `transition.ts`) so both the playoff insertion and its revert can use it
 * without an import cycle between those two.
 */

export interface ShiftStageIndexesInput {
  tournamentId: string;
  /** Only stages with `index > afterIndex` move. */
  afterIndex: number;
  /** `+1` makes room for an inserted stage, `-1` closes the gap again. */
  delta: number;
}

/**
 * Shift every stage after `afterIndex` by `delta`, two-phase.
 *
 * Returns the affected rows with their ORIGINAL indexes, so a caller can log or
 * assert what moved.
 */
export async function shiftStageIndexes(
  tx: StageExecutor,
  input: ShiftStageIndexesInput,
): Promise<Array<{ id: string; index: number }>> {
  const { tournamentId, afterIndex, delta } = input;

  const affected = await tx.stage.findMany({
    where: { tournamentId, index: { gt: afterIndex } },
    orderBy: { index: "asc" },
    select: { id: true, index: true },
  });
  if (affected.length === 0 || delta === 0) return affected;

  // Phase 1 — park. `-(index + 1)` is unique among the affected rows (their
  // indexes are unique) and cannot be held by any other row.
  for (const stage of affected) {
    await tx.stage.update({
      where: { id: stage.id },
      data: { index: -(stage.index + 1) },
    });
  }
  // Phase 2 — the final indexes, into a range nothing occupies any more.
  for (const stage of affected) {
    await tx.stage.update({
      where: { id: stage.id },
      data: { index: stage.index + delta },
    });
  }

  return affected;
}
