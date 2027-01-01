/**
 * How the groups of a WAM play (`Tournament.wamGameForm`): every pair once, or
 * a small single-elimination bracket per group
 * (docs/plans/live-preview-group-knockout-slips-stats.md, 2). Pure, browser-safe.
 */
import { isSystem } from "@/lib/tournament-types";

export type WamGameForm = "ROUND_ROBIN" | "KNOCKOUT";

/** The game form with a bracket per group (not the tournament type of the same name). */
export const GROUP_KNOCKOUT_FORM: WamGameForm = "KNOCKOUT";

/** `stageSystem`: the stage meant, when the tournament has several; else the type decides. */
export function isGroupKnockout(tournament: { type?: string | null; wamGameForm?: string | null }, stageSystem?: string | null): boolean {
  return tournament.wamGameForm === GROUP_KNOCKOUT_FORM && isSystem(stageSystem ?? tournament.type, "WAM");
}
