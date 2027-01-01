"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { MULTI_STAGE_WIZARD_ENABLED } from "../multi-stage-flag";
import { TOURNAMENT_TYPES } from "./wizard-steps";

/** Wizard step 1: the tournament-type cards (and the multi-stage entry card). */
export function WizardTypeStep({
  type,
  mode,
  selectType,
  selectMultiStage,
  moreStages,
  setMoreStages,
}: {
  type: TournamentFormValues["type"];
  mode: "classic" | "multiStage";
  selectType: (typ: (typeof TOURNAMENT_TYPES)[number]) => void;
  selectMultiStage: () => void;
  /** Leads to the "Stages" page once the tournament exists. */
  moreStages: boolean;
  setMoreStages: (on: boolean) => void;
}) {
  const tw = useTranslations("wizard");
  const tType = useTranslations("tournamentType");
  const tStages = useTranslations("stages");

  return (
    <>
    <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
      {TOURNAMENT_TYPES.map((typ) => (
        <button
          key={typ}
          type="button"
          onClick={() => selectType(typ)}
          aria-pressed={type === typ}
          className={`bg-chip${type === typ ? " on" : ""}`}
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
          <span style={{ fontSize: "0.6875rem", color: type === typ ? "inherit" : "var(--bg-muted)" }}>
            {tw(`typeDesc.${typ}`)}
          </span>
        </button>
      ))}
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
    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 16, cursor: "pointer" }}>
      <input type="checkbox" checked={moreStages} onChange={(e) => setMoreStages(e.target.checked)} style={{ marginTop: 3 }} />
      {tw("moreStages")}
    </label>
    </>
  );
}
