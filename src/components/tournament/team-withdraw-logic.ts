/**
 * The pure decisions of the withdraw dialog (Phase 2b, review finding 2).
 *
 * - `infer` stores no round: every table infers the cutoff from the team's
 *   last appearance (the rule of `tiebreak/withdrawal.ts`) — the behaviour of
 *   every team tournament before the column, and the default outside a league.
 * - `round` stores the round the results stand up to (SVW WTO § 8 (2)).
 *
 * A league division pre-fills the round with the team's last decided match
 * but leaves the choice open: the director picks one of the two.
 */
export type WithdrawalChoice = "infer" | "round";

/** The choice the dialog opens with: none in a league (an explicit pick), else `infer`. */
export function initialWithdrawalChoice(opts: { league: boolean; stored: number | null | undefined }): WithdrawalChoice | null {
  if (typeof opts.stored === "number") return "round";
  return opts.league ? null : "infer";
}

/** The round the input opens with: the stored round, else the suggestion, else the latest completed round. */
export function initialWithdrawalRound(opts: {
  stored: number | null | undefined;
  suggested: number | null | undefined;
  latestCompleted: number;
}): number {
  if (typeof opts.stored === "number") return opts.stored;
  if (typeof opts.suggested === "number") return opts.suggested;
  return opts.latestCompleted;
}

/** Whether the dialog can be sent: a choice made, and a named round within 0..max. */
export function withdrawalSubmittable(choice: WithdrawalChoice | null, round: number, max: number): boolean {
  if (choice === null) return false;
  if (choice === "infer") return true;
  return Number.isInteger(round) && round >= 0 && round <= max;
}

/** The PATCH body: a withdrawal (`withdraw`) or a correction of a withdrawn team (`correct`). */
export function withdrawalBody(
  mode: "withdraw" | "correct",
  choice: WithdrawalChoice,
  round: number,
): { active?: false; withdrawnAfterRound?: number | null } {
  const named = choice === "round" ? round : null;
  if (mode === "correct") return { withdrawnAfterRound: named };
  return named === null ? { active: false } : { active: false, withdrawnAfterRound: named };
}
