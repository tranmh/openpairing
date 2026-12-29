import type { StageErrorCode } from "./types";

/**
 * The `stagesApi` i18n keys that src/lib/stages hands to the stage routes for
 * translation. Each list is the source of its key type, so a misspelt key in
 * lib code is a compile error, and src/i18n/__tests__/lib-message-keys.test.ts
 * checks that every listed key exists in the message bundles.
 */

/** Keys `stageErrorMessageKey` returns. */
export const STAGE_ERROR_MESSAGE_KEYS = [
  "stageEmptyRoster",
  "stageStateChanged",
  "groupsRequired",
  "seedingMapIncomplete",
  "groupTooSmall",
  "groupedStageNeedsPerGroupCut",
  "arbiterMustResolve",
  "multiplePlayoffsRequired",
  "teamPlayoffNotSupported",
  "teamPlacementNotSupported",
  "reopenPlayoffBlocked",
  "pipelineInvalid",
  "perGroupCutRequiredAtClose",
  "kExceedsRoster",
] as const;
export type StageErrorMessageKey = (typeof STAGE_ERROR_MESSAGE_KEYS)[number];

/** Keys of a `TransitionGuardFailure` (`loadTransitionTarget`, transition-target.ts). */
export const TRANSITION_GUARD_MESSAGE_KEYS = [
  "stageNotFound",
  "stageNotComplete",
  "noTransitionRule",
] as const;
export type TransitionGuardMessageKey = (typeof TRANSITION_GUARD_MESSAGE_KEYS)[number];

/**
 * `stagesApi` key for a `StageError` code that reaches a route's generic
 * handler. Everything without dedicated copy falls back to `pipelineInvalid`,
 * which is what these branches returned before the specific codes existed.
 */
export function stageErrorMessageKey(code: StageErrorCode): StageErrorMessageKey {
  switch (code) {
    case "EMPTY_ROSTER":
      return "stageEmptyRoster";
    case "STATE_CHANGED":
      return "stageStateChanged";
    // Phase 5: a per-group cut or a cross-group seeding applied to an ungrouped
    // stage, and an explicit seeding map that does not cover the qualifiers. Both
    // are authoring mistakes with a concrete fix, so they get their own copy
    // instead of the generic "pipeline is invalid".
    case "GROUPS_REQUIRED":
      return "groupsRequired";
    case "SEEDING_MAP_INVALID":
      return "seedingMapIncomplete";
    case "GROUP_TOO_SMALL":
      return "groupTooSmall";
    // Review finding 2 (WAM knockout on stages): the two cuts a close can
    // meet when the facts changed after authoring (a WAM's groups drawn, a
    // withdrawal) name their way out — the rule edit while the next stage has
    // no rounds (and, for the first, a qualifier list).
    case "PER_GROUP_CUT_REQUIRED":
      return "perGroupCutRequiredAtClose";
    case "K_EXCEEDS_ROSTER":
      return "kExceedsRoster";
    // A cut the tiebreak chain could not separate. Phase 9 routes it through
    // this map (it used to be spelled out at the one GET call site, so the
    // close route's own trio-handler answered `pipelineInvalid` for it) — the
    // arbiter needs the sentence that tells them to pick the qualifiers.
    case "ARBITER_MUST_RESOLVE":
      return "arbiterMustResolve";
    // Phase 6: the two ways a `tieAtCut: "PLAYOFF"` cut cannot be turned into a
    // single Stichkampf, the team-placement backstop, and a reopen blocked by an
    // already-played playoff. All are resolvable by the arbiter (a manual qualifier
    // list, an individual pipeline, deleting the playoff's rounds), so they get
    // their own copy rather than the generic "pipeline is invalid".
    case "MULTIPLE_PLAYOFFS_REQUIRED":
      return "multiplePlayoffsRequired";
    case "TEAM_PLAYOFF_UNSUPPORTED":
      return "teamPlayoffNotSupported";
    case "TEAM_PLACEMENT_UNSUPPORTED":
      return "teamPlacementNotSupported";
    case "PLAYOFF_HAS_ROUNDS":
      return "reopenPlayoffBlocked";
    default:
      return "pipelineInvalid";
  }
}
