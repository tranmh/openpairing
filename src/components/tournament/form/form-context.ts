import type { FieldErrors, UseFormRegister, UseFormSetValue } from "react-hook-form";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { STORED_VALUE_TOLERATED } from "@/lib/validations/tournament-settings";

/**
 * The props bundle every TournamentForm tab / section receives.
 *
 * Passed as PROPS (spread), not through React context or `useFormContext`:
 * the form keeps the single `useForm` + `useWatch` subscription and hands the
 * current values down, so which component re-renders when (the whole form, on
 * every watched change) is exactly what it was while the tabs were inline.
 * The derived flags are computed once in the form, as before.
 */
export interface TournamentFormSectionProps {
  register: UseFormRegister<TournamentFormValues>;
  setValue: UseFormSetValue<TournamentFormValues>;
  errors: FieldErrors<TournamentFormValues>;
  /** `useWatch({ control })` of the form, narrowed to the full shape. */
  values: TournamentFormValues;
  mode: "create" | "edit";
  readOnly: boolean;
  tournamentType: TournamentFormValues["type"];
  isTeam: boolean;
  isWam: boolean;
  isKnockout: boolean;
  /** Round-robin (individual or team) in an automatic mode. */
  rrAuto: boolean;
}

/** The tabs of TournamentForm that hold form fields. */
export type TournamentFormFieldTab = "general" | "description" | "other" | "self-service";

/**
 * The tab each form field is on, for the fields outside the General tab
 * (every other field is on General). Mirrors the sections the tabs render.
 */
const FIELD_TABS: Partial<Record<keyof TournamentFormValues, TournamentFormFieldTab>> = {
  descriptionDe: "description",
  descriptionEn: "description",
  sortingDisplay: "other",
  colorForHome: "other",
  pairingsAccordingTo: "other",
  ratedFide: "other",
  ratedNational: "other",
  pointsForBye: "other",
  pointsForRequestedBye: "other",
  matchPointsForBye: "other",
  encounterGames: "other",
  encounterMode: "other",
  encounterDrawsAllowed: "other",
  encounterPointsWin: "other",
  encounterPointsDraw: "other",
  encounterPointsLoss: "other",
  encounterScoring: "other",
  encounterSections: "other",
  roundPhases: "other",
  pairingEngine: "other",
  pairingAlgorithm: "other",
  accelerationType: "other",
  initialColor: "other",
  clubProtection: "other",
  clubProtectionUntilRound: "other",
  clubProtectionMinScore: "other",
  fideMode: "other",
  chess960: "other",
  chess960Mode: "other",
  chess960Sp: "other",
  isSchoolTournament: "other",
  unratedHandling: "other",
  unratedDefaultRating: "other",
  registrationOpen: "self-service",
  isInviteOnly: "self-service",
  allowTeamRegistration: "self-service",
  registrationRequiredFields: "self-service",
  registrationMaxPlayers: "self-service",
  entryFeeAmount: "self-service",
  entryFeeTiers: "self-service",
  organizerAddress: "self-service",
  registrationDeadline: "self-service",
  checkInEnabled: "self-service",
  resultEntryMode: "self-service",
  autoBackup: "self-service",
  onlinePlay: "self-service",
  onlineBaseMinutes: "self-service",
  onlineIncrementSeconds: "self-service",
  onlineChatEnabled: "self-service",
  // Team leagues: the division section of the Other tab.
  leagueLevel: "other",
  promotionSlots: "other",
  relegationSlots: "other",
  leagueStrikeWithdrawnPercent: "other",
  parentDivisionId: "other",
  leagueMatchPointsWin: "other",
  leagueMatchPointsDraw: "other",
  leagueMatchPointsLoss: "other",
  leagueMatchPointsForfeitLoss: "other",
  leagueOutcomeHalfBoards: "other",
  leagueWithdrawnLast: "other",
  leagueForfeitDeduction: "other",
  leagueDeductionTitle: "other",
  promotionPlayoff: "other",
  relegationPlayoff: "other",
  targetSize: "other",
  playoffDivisionId: "other",
  scheduleSwapHomeAway: "other",
  scheduleLastRounds: "other",
  scheduleReturnLeg: "other",
  postponeOnlyEarlier: "other",
  postponeNoticeDays: "other",
  leagueReportEntrySide: "other",
  leagueEntryWindowHours: "other",
  leagueReleaseLineups: "other",
  leagueReleaseResults: "other",
  leagueStatsMinGames: "other",
  leagueLineups: "other",
  leagueLineupRules: "other",
  leagueReportMode: "other",
  leagueSquadRules: "other",
  relegationMax: "other",
};

/**
 * The errors of a submit without those of a {@link STORED_VALUE_TOLERATED}
 * field the arbiter left at its stored value: a value stored before its rule
 * existed keeps saving (the server's `parseTournamentSettingsUpdate` does the
 * same) instead of forcing the arbiter to move a public URL. A changed value
 * meets the rule. `initial` is the stored tournament (edit), none on create.
 */
export function keepStoredValueErrors<E extends Partial<Record<string, unknown>>>(
  errors: E,
  values: Partial<TournamentFormValues>,
  initial: Partial<TournamentFormValues> | undefined,
): E {
  if (!initial) return errors;
  const out = { ...errors };
  for (const key of STORED_VALUE_TOLERATED) {
    if (out[key] !== undefined && values[key] === initial[key]) delete out[key];
  }
  return out;
}

/**
 * The tab to show after a refused submit: the tab of the first field with an
 * error (General when the field is unknown, or there is no error). A refused
 * submit used to leave the arbiter on the tab they were on, with the error
 * on a tab they could not see and nothing happening.
 */
export function tabOfFirstError(errors: Partial<Record<string, unknown>>): TournamentFormFieldTab {
  const first = Object.keys(errors).find((key) => errors[key] != null);
  return (first && FIELD_TABS[first as keyof TournamentFormValues]) || "general";
}
