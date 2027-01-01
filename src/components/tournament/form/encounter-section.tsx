"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ENCOUNTER_DEFAULTS, ENCOUNTER_MODES, ENCOUNTER_SCORINGS, MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";
import { encounterConfigOfSettings, encounterIssues } from "@/lib/encounter/settings";
import { encounterOutcomePoints } from "@/lib/encounter/points";
import { isSystem } from "@/lib/tournament-types";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

const POINT_FIELDS = [
  ["encounterPointsWin", "pointsWin"],
  ["encounterPointsDraw", "pointsDraw"],
  ["encounterPointsLoss", "pointsLoss"],
] as const;

/**
 * Several games per round of an individual Swiss (an "encounter",
 * docs/plans/swiss-encounters.md): the Other tab of TournamentForm and the
 * wizard's scoring step. Only the number of games shows while it is 1 (one
 * game per round, as before). `locked`: a round exists, the settings PUT
 * refuses a change (ENCOUNTER_SETTINGS_LOCKED).
 */
export function EncounterSection({
  values,
  setValue,
  register,
  locked = false,
}: Pick<TournamentFormSectionProps, "values" | "setValue" | "register"> & { locked?: boolean }) {
  const tEncounter = useTranslations("encounter");
  if (!isSystem(values.type, "SWISS")) return null;

  const config = encounterConfigOfSettings(values);
  const issues = encounterIssues(values);

  return (
    <div style={{ paddingTop: 14, marginBottom: 18, borderTop: "1px solid var(--bg-rule)" }}>
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tEncounter("title")}</h3>
      {locked && (
        <p className="bg-panel warn" role="note" style={{ padding: "8px 12px", fontSize: "0.8125rem", marginBottom: 12 }}>
          {tEncounter("lockedHint")}
        </p>
      )}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="encounterGames" className="bg-label">{tEncounter("games")}</label>
          <input
            id="encounterGames"
            type="number"
            className="bg-input"
            min={1}
            max={MAX_ENCOUNTER_GAMES}
            disabled={locked}
            {...register("encounterGames", { valueAsNumber: true })}
          />
          {help(tEncounter("gamesHelp", { max: MAX_ENCOUNTER_GAMES }))}
        </div>
        {config && (
          <div className="bg-field">
            <label className="bg-label">{tEncounter("mode")}</label>
            <Select
              value={config.mode}
              onValueChange={(v) => setValue("encounterMode", v as (typeof ENCOUNTER_MODES)[number])}
              items={Object.fromEntries(ENCOUNTER_MODES.map((m) => [m, tEncounter(`mode_${m}`)]))}
            >
              <SelectTrigger aria-label={tEncounter("mode")} disabled={locked}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENCOUNTER_MODES.map((m) => (
                  <SelectItem key={m} value={m}>{tEncounter(`mode_${m}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {config && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <input
              id="encounterDrawsAllowed"
              type="checkbox"
              checked={values.encounterDrawsAllowed ?? ENCOUNTER_DEFAULTS.encounterDrawsAllowed}
              disabled={locked}
              onChange={(e) => setValue("encounterDrawsAllowed", e.target.checked)}
            />
            <label htmlFor="encounterDrawsAllowed" className="bg-label" style={{ marginBottom: 0 }}>
              {tEncounter("drawsAllowed")}
            </label>
          </div>
          <div className="bg-field" style={{ marginBottom: 14 }}>
            <label className="bg-label">{tEncounter("scoring")}</label>
            <Select
              value={config.scoring}
              onValueChange={(v) => setValue("encounterScoring", v as (typeof ENCOUNTER_SCORINGS)[number])}
              items={Object.fromEntries(ENCOUNTER_SCORINGS.map((s) => [s, tEncounter(`scoring_${s}`)]))}
            >
              <SelectTrigger aria-label={tEncounter("scoring")} disabled={locked}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENCOUNTER_SCORINGS.map((s) => (
                  <SelectItem key={s} value={s}>{tEncounter(`scoring_${s}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="bg-grid-3" style={{ marginBottom: 6 }}>
            {POINT_FIELDS.map(([field, label]) => (
              <div key={field} className="bg-field">
                <label htmlFor={field} className="bg-label">{tEncounter(label)}</label>
                <input
                  id={field}
                  type="number"
                  step="0.5"
                  min={0}
                  max={99}
                  className="bg-input"
                  disabled={locked}
                  {...register(field, { valueAsNumber: true })}
                />
              </div>
            ))}
          </div>
          {help(tEncounter("pointsHelp", { bye: encounterOutcomePoints("win", config) }))}
          <div aria-live="polite">
            {issues.map((issue) => (
              <div key={issue}>{errMsg(tEncounter(`issue_${issue}`))}</div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
