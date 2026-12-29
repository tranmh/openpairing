/**
 * Pure decisions of the overview's "Duplicate" dialog
 * (docs/plans/arbiter-flexibility.md, Phase 6).
 */
export type DuplicateMode = "copy" | "test";

/** The copy route's body: nothing for a plain copy (unchanged request), the options otherwise. */
export function duplicateBody(mode: DuplicateMode, withRounds: boolean): { test: true; withRounds: boolean } | undefined {
  return mode === "test" ? { test: true, withRounds } : undefined;
}

/** Where the arbiter lands: a plain copy in its settings, a test copy on its pairings. */
export function duplicateTarget(mode: DuplicateMode, newId: string): string {
  return mode === "test" ? `/tournaments/${newId}/pairings` : `/tournaments/${newId}/edit`;
}
