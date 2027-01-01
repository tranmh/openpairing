"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { MULTI_STAGE_WIZARD_ENABLED } from "../multi-stage-flag";
import { TOURNAMENT_TYPES } from "./wizard-steps";

/** The mode step's cards: the tournament-type cards (and the multi-stage entry card). */
export function WizardTypeStep({
  type,
  mode,
  isMatch,
  selectType,
  selectMatch,
  selectMultiStage,
}: {
  type: TournamentFormValues["type"];
  mode: "classic" | "multiStage";
  /** The 1-against-1 match is chosen: a knockout of one match (src/lib/match-format/preset.ts). */
  isMatch: boolean;
  selectMatch: () => void;
  selectType: (typ: (typeof TOURNAMENT_TYPES)[number]) => void;
  selectMultiStage: () => void;
}) {
  const tw = useTranslations("wizard");
  const tType = useTranslations("tournamentType");
  const tStages = useTranslations("stages");

  return (
    <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
      {[...TOURNAMENT_TYPES, "MATCH" as const].map((typ) => {
        const on = typ === "MATCH" ? isMatch : type === typ && !isMatch;
        return (
        <button
          key={typ}
          type="button"
          onClick={() => (typ === "MATCH" ? selectMatch() : selectType(typ))}
          aria-pressed={on}
          className={`bg-chip${on ? " on" : ""}`}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 4,
            padding: "12px 14px",
            height: "auto",
            textAlign: "left",
            whiteSpace: "normal",
          }}
        >
          <span style={{ fontWeight: 600 }}>{tType(typ)}</span>
          {/* On the selected (dark) card the subtitle takes the card's light
              text colour: the muted grey failed AA (altbach-day FINDING-39). */}
          <span style={{ fontSize: "0.6875rem", color: on ? "inherit" : "var(--bg-muted)" }}>
            {tw(`typeDesc.${typ}`)}
          </span>
        </button>
        );
      })}
      {/* Multi-stage entry — hidden until Phase 9 flips the flag, so the
          classic type step stays byte-identical (wizard-dom-pin.test.tsx). */}
      {MULTI_STAGE_WIZARD_ENABLED && (
        <button
          type="button"
          onClick={selectMultiStage}
          aria-pressed={mode === "multiStage"}
          className={`bg-chip${mode === "multiStage" ? " on" : ""}`}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 4,
            padding: "12px 14px",
            height: "auto",
            textAlign: "left",
            whiteSpace: "normal",
          }}
        >
          <span style={{ fontWeight: 600 }}>{tStages("wizard.modeCard")}</span>
          <span style={{ fontSize: "0.6875rem", color: mode === "multiStage" ? "inherit" : "var(--bg-muted)" }}>
            {tStages("wizard.modeCardDesc")}
          </span>
        </button>
      )}
    </div>
  );
}
