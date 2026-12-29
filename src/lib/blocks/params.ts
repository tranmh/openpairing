/**
 * Parameters of explained blocks (docs/plans/arbiter-flexibility.md), built
 * the same way by every route that names them. Pure.
 */

/** Round numbers as a block names them: ascending, each once, comma-joined ("1, 3"). */
export function roundList(roundNumbers: Iterable<number>): string {
  return [...new Set(roundNumbers)].sort((a, b) => a - b).join(", ");
}
