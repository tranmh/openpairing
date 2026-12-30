"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import { GeneralBasicsSection } from "./general-basics-section";
import { GeneralTimeControlSection } from "./general-time-control-section";
import { GeneralOfficialsSection } from "./general-officials-section";
import { GeneralRoundsSection } from "./general-rounds-section";
import { GeneralKnockoutSection } from "./general-knockout-section";

/** The "general" tab panel of TournamentForm. */
export function GeneralTab({
  koBracketLocked = false,
  visibilityLocked = false,
  knockoutStageSystem = null,
  ...props
}: TournamentFormSectionProps & {
  koBracketLocked?: boolean;
  visibilityLocked?: boolean;
  /** An appended knockout stage's system (the knockout section shows for it). */
  knockoutStageSystem?: string | null;
}) {
  const t = useTranslations("tournament");

  return (
    <div className="bg-form-card">
      <h2>{t("tournamentDetails")}</h2>
      <GeneralBasicsSection {...props} />
      <GeneralTimeControlSection {...props} visibilityLocked={visibilityLocked} />
      <GeneralOfficialsSection {...props} />
      <GeneralRoundsSection {...props} />
      <GeneralKnockoutSection {...props} koBracketLocked={koBracketLocked} knockoutStageSystem={knockoutStageSystem} />
    </div>
  );
}
