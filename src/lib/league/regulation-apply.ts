/**
 * Applying a league regulation preset to a division (docs/plans/team-leagues.md,
 * Phase 2b; review finding 15): what the director must accept first.
 *
 * - REGULATION_PRESET_AFTER_RESULTS: rounds of the division have results —
 *   every table of the played rounds (standings, crosstable, final table,
 *   rollover) is ranked by the preset's rules from then on.
 * - REGULATION_PRESET_BYE_RESET: the team bye's match points do not fit the
 *   preset's scoring and become 0 (a free round is worth nothing in these
 *   regulations, finding P4) — byes already given lose their points.
 *
 * Both are class i (`src/lib/blocks/definitions.ts`): the route answers the
 * first one not acknowledged as an explained 409, the client's
 * `BlockedActionDialog` names it, accepting resends with the ack.
 *
 * The settings PUT's rules (test copy, FIDE-mode lock, `checkSettingsLocks`)
 * run in the route on the merged record; `presetTouchesLockedFields` pins
 * that no preset writes a field those rules guard (a preset that did would
 * need its own block here). Pure: no database access.
 */
import type { BlockInstance } from "@/lib/blocks/response";
import type { RegulationSettings } from "./regulation-presets";

/** The facts of the division the blocks are decided on. */
export interface RegulationApplyFacts {
  /** Rounds with results (IN_PROGRESS or COMPLETED), every stage. */
  roundsWithResults: number;
  /** The team bye's match points now. */
  byeBefore: number;
  /** … and after the preset (0 when the stored value no longer fits). */
  byeAfter: number;
}

export function regulationPresetBlocks(facts: RegulationApplyFacts): BlockInstance[] {
  const blocks: BlockInstance[] = [];
  if (facts.roundsWithResults > 0) {
    blocks.push({
      code: "REGULATION_PRESET_AFTER_RESULTS",
      error: { ns: "leagueApi", key: "regulationAfterResults" },
      params: { rounds: facts.roundsWithResults },
    });
  }
  if (facts.byeAfter !== facts.byeBefore) {
    blocks.push({
      code: "REGULATION_PRESET_BYE_RESET",
      error: { ns: "leagueApi", key: "regulationByeReset" },
      params: { from: facts.byeBefore, to: facts.byeAfter },
    });
  }
  return blocks;
}

/**
 * The fields the settings PUT's locks and the test-copy / FIDE-mode rules
 * guard. A preset writes none of them (pinned by a test); the route still
 * runs those rules on the merged record.
 */
export const SETTINGS_LOCKED_FIELDS = [
  "type",
  "rounds",
  "visibility",
  "eventId",
  "fideMode",
  "koGamesPerMatch",
  "koBracketFormat",
  "koSeedingMethod",
  "chess960",
  "chess960Mode",
  "chess960Sp",
  "onlinePlay",
  "onlineBaseMinutes",
  "onlineIncrementSeconds",
  "clubProtection",
  "clubProtectionUntilRound",
  "clubProtectionMinScore",
  "accelerationType",
  "pairingAlgorithm",
  "pairingEngine",
] as const;

export function presetTouchesLockedFields(settings: RegulationSettings): string[] {
  return SETTINGS_LOCKED_FIELDS.filter((field) => field in settings);
}
