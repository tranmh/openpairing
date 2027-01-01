/** Which stage of a tournament is open when somebody opens the tournament. Pure. */

export interface StageState {
  status: string;
  /** In play order; the first stage is 1. */
  number: number;
  /** A round is paired. */
  started: boolean;
}

/**
 * The stage being played (of several at once the first), else the last one
 * that has begun, else the first.
 */
export function runningStage<T extends StageState>(stages: readonly T[]): T {
  const inOrder = [...stages].sort((a, b) => a.number - b.number);
  return inOrder.find((s) => s.status === "IN_PROGRESS" && s.started) ?? inOrder.findLast((s) => s.started) ?? inOrder[0];
}
