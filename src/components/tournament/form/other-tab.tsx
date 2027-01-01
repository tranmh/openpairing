"use client";

import { RoundPhasesSection } from "./round-phases-section";
import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import type { FideModeStage } from "@/lib/tournament-settings/fide-mode-rules";
import { OtherSortingSection } from "./other-sorting-section";
import { OtherUnratedSection } from "./other-unrated-section";
import { OtherSchoolChess960Section } from "./other-school-chess960-section";
import { OtherScoringSection } from "./other-scoring-section";
import { isEncounterSettingsLocked } from "@/lib/tournament-settings/settings-locks";
import { EncounterSection } from "./encounter-section";
import { OtherPairingControlsSection } from "./other-pairing-controls-section";
import { OtherDivisionSection } from "./other-division-section";

export type OtherTabProps = TournamentFormSectionProps & {
  chess960Locked: boolean;
  fideModeStatus: "NONE" | "ACTIVE" | "REVOKED";
  fideModeRevokedAt: string | null;
  hasGeneratedRounds: boolean;
  encounterInSchedule: boolean;
  /** The tournament's stages, pipeline order (the FIDE-mode checkbox names a non-Swiss one). */
  stages?: readonly FideModeStage[];
};

/** The "other" (settings) tab panel of TournamentForm. */
export function OtherTab(props: OtherTabProps) {
  const t = useTranslations("tournament");

  return (
    <div className="bg-form-card">
      <h2>{t("settings")}</h2>
      <OtherSortingSection {...props} />
      <OtherUnratedSection {...props} />
      <OtherSchoolChess960Section {...props} />
      <OtherScoringSection {...props} />
      <EncounterSection {...props} locked={isEncounterSettingsLocked(props.hasGeneratedRounds)} />
      <RoundPhasesSection {...props} locked={props.hasGeneratedRounds} />
      <OtherDivisionSection {...props} />
      <OtherPairingControlsSection {...props} />
    </div>
  );
}
