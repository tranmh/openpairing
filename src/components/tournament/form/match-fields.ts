import type { UseFormSetValue } from "react-hook-form";
import { MATCH_SETTINGS, type MatchSettings } from "@/lib/match-format/preset";
import type { MatchSection } from "@/lib/match-format/sections";
import { fideRatingTypeForTimeControl } from "@/lib/rating-lists/fide-fallback";
import type { TournamentFormValues } from "@/lib/validations/tournament";

/** The 1-against-1 match settings out of a tournament form's values. */
export function matchSettingsOf(values: TournamentFormValues): MatchSettings {
  return {
    matchSections: (values.matchSections as MatchSection[] | null | undefined) ?? MATCH_SETTINGS.matchSections,
    matchFirstWhite: values.matchFirstWhite ?? MATCH_SETTINGS.matchFirstWhite,
    koTiebreakPolicy: values.koTiebreakPolicy ?? MATCH_SETTINGS.koTiebreakPolicy,
    koPlayAllGames: values.koPlayAllGames ?? MATCH_SETTINGS.koPlayAllGames,
  };
}

/** A change of them into the form. The tournament's own format follows the first section. */
export function patchMatchSettings(setValue: UseFormSetValue<TournamentFormValues>, patch: Partial<MatchSettings>): void {
  for (const [field, value] of Object.entries(patch)) setValue(field as never, value as never, { shouldDirty: true });
  const first = patch.matchSections?.[0];
  if (!first) return;
  setValue("timeControlType", first.format);
  setValue("timeControl", first.timeControl);
  setValue("fideRatingType", fideRatingTypeForTimeControl(first.format));
}
