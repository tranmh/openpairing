import type { TournamentFormValues } from "@/lib/validations/tournament";

// Step model of TournamentWizard.

export const TOURNAMENT_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "SWISS_TEAM",
  "RR_TEAM",
  "WAM",
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
] as const;

export type StepKey = "type" | "basics" | "format" | "stages" | "scoring" | "review";

/** Wizard step order — the single source of truth for `initialStep` lookup. */
export const STEP_ORDER: StepKey[] = ["type", "basics", "format", "scoring", "review"];

/** Fields validated (via RHF trigger) before leaving each step. */
export const STEP_FIELDS: Record<StepKey, (keyof TournamentFormValues)[]> = {
  type: ["type"],
  basics: ["name", "dateFrom", "dateTo", "organizer", "location"],
  format: [
    "rounds",
    "boardCount",
    "rrMode",
    "rrSortOrder",
    "replays",
    "koBracketFormat",
    "koSeedingMethod",
    "koGamesPerMatch",
    "koThirdPlaceMatch",
    "koRoundGames",
    "koPlayAllGames",
    "koAllStartUpper",
    "koUpperStartCount",
    "koLowerStartCount",
    "koArmageddonBidding",
    "koArmageddonMaxSeconds",
    "koGrandFinalMode",
  ],
  scoring: [
    "timeControlType",
    "sortingDisplay",
    "colorForHome",
    "pairingsAccordingTo",
    "pointsForBye",
    "pointsForRequestedBye",
    "matchPointsForBye",
    "encounterGames",
    "encounterMode",
    "encounterDrawsAllowed",
    "encounterPointsWin",
    "encounterPointsDraw",
    "encounterPointsLoss",
    "encounterScoring",
    "ratedFide",
    "ratedNational",
    "fideRatingType",
    "federation",
  ],
  // The pipeline builder validates itself (validatePipeline + stageBuilderSchema);
  // no tournament-form field belongs to it.
  stages: [],
  review: [],
};
