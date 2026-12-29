"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import type { FideModeStage } from "@/lib/tournament-settings/fide-mode-rules";
import { OtherSortingSection } from "./other-sorting-section";
import { OtherUnratedSection } from "./other-unrated-section";
import { OtherSchoolChess960Section } from "./other-school-chess960-section";
import { OtherScoringSection } from "./other-scoring-section";
import { OtherPairingControlsSection } from "./other-pairing-controls-section";
import { OtherDivisionSection } from "./other-division-section";

export type OtherTabProps = TournamentFormSectionProps & {
  chess960Locked: boolean;
  fideModeStatus: "NONE" | "ACTIVE" | "REVOKED";
  fideModeRevokedAt: string | null;
  hasGeneratedRounds: boolean;
  /** The tournament's stages, pipeline order (the FIDE-mode checkbox names a non-Swiss one). */
  stages?: readonly FideModeStage[];
};

/** The "other" (settings) tab panel of TournamentForm. */
export function OtherTab(props: OtherTabProps) {
  const t = useTranslations("tournament");

  return (
    <div className="bg-form-card">
      <h4>{t("settings")}</h4>
      <OtherSortingSection {...props} />
      <OtherUnratedSection {...props} />
      <OtherSchoolChess960Section {...props} />
      <OtherScoringSection {...props} />
      <OtherDivisionSection {...props} />
      <OtherPairingControlsSection {...props} />
    </div>
  );
}
