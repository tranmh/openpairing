"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
import type { FieldErrors, UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { isSystem } from "@/lib/tournament-types";
import { roundsAreManual } from "@/lib/wizard/round-suggestion";
import {
  KnockoutConfigFields,
  RoundRobinConfigFields,
} from "../stage-config-fields";
import { errMsg, help } from "./field-helpers";

/** Wizard step 3 (classic): format & rounds, adapted to the tournament type. */
export function WizardFormatStep({
  type,
  isTeam,
  isWam,
  isKnockout,
  isRoundRobin,
  register,
  errors,
  setValue,
  watch,
  expected,
  setExpected,
  suggestion,
}: {
  type: TournamentFormValues["type"];
  isTeam: boolean;
  isWam: boolean;
  isKnockout: boolean;
  isRoundRobin: boolean;
  register: UseFormRegister<TournamentFormValues>;
  errors: FieldErrors<TournamentFormValues>;
  setValue: UseFormSetValue<TournamentFormValues>;
  watch: UseFormWatch<TournamentFormValues>;
  expected: number | "";
  setExpected: Dispatch<SetStateAction<number | "">>;
  suggestion: number | null;
}) {
  const t = useTranslations("tournament");
  const tw = useTranslations("wizard");

  return (
    <>
      {/* Team / WAM board count */}
      {(isTeam || isWam) && (
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label htmlFor="boardCount" className="bg-label">
            {isWam ? t("wamGroupSize") : t("numberOfBoards")}
          </label>
          <input
            id="boardCount"
            type="number"
            min={1}
            max={99}
            className="bg-input"
            style={{ maxWidth: 160 }}
            {...register("boardCount", { valueAsNumber: true })}
          />
          {errMsg(errors.boardCount?.message)}
        </div>
      )}

      {/* Manual-round types: Swiss / Swiss-Team / WAM */}
      {roundsAreManual(type) && (
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label className="bg-label" htmlFor="expectedParticipants">
            {tw("expected" + (isTeam ? "Teams" : "Players"))}
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              id="expectedParticipants"
              type="number"
              min={2}
              className="bg-input"
              style={{ maxWidth: 140 }}
              value={expected}
              onChange={(e) =>
                setExpected(e.target.value === "" ? "" : Number.parseInt(e.target.value, 10))
              }
            />
            {suggestion !== null && (
              <button
                type="button"
                className="bg-chip"
                onClick={() => setValue("rounds", suggestion, { shouldValidate: true })}
              >
                {tw("useSuggested", { rounds: suggestion })}
              </button>
            )}
          </div>
          {suggestion !== null
            ? help(tw("suggestedRounds", { rounds: suggestion, players: expected as number }))
            : help(tw("expectedHelp"))}
        </div>
      )}

      {/* Rounds */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label htmlFor="rounds" className="bg-label">{t("roundsLabel")}</label>
        {roundsAreManual(type) ? (
          <>
            <input
              id="rounds"
              type="number"
              min={1}
              max={99}
              className="bg-input"
              style={{ maxWidth: 160 }}
              {...register("rounds", { valueAsNumber: true })}
            />
            {errMsg(errors.rounds?.message)}
          </>
        ) : (
          <p style={{ fontSize: 13, color: "var(--bg-muted)" }}>{tw("roundsAutoNote")}</p>
        )}
      </div>

      {/* Round-robin specifics — shared block, see stage-config-fields.tsx */}
      {isRoundRobin && (
        <RoundRobinConfigFields
          values={{
            mode: watch("rrMode") ?? "standard",
            sortOrder: watch("rrSortOrder") ?? "rank",
            cycles: watch("replays") ?? 1,
          }}
          onChange={(patch) => {
            if (patch.mode !== undefined) setValue("rrMode", patch.mode);
            if (patch.sortOrder !== undefined) setValue("rrSortOrder", patch.sortOrder);
            if (patch.cycles !== undefined) setValue("replays", patch.cycles);
          }}
          show={{ mode: true, sortOrder: true, cycles: true }}
          teamVariant={isSystem(type, "RR_TEAM")}
        />
      )}

      {/* Knockout specifics — shared block, see stage-config-fields.tsx */}
      {isKnockout && (
        <KnockoutConfigFields
          values={{
            bracketFormat: watch("koBracketFormat") ?? "SINGLE_ELIMINATION",
            seedingMethod: watch("koSeedingMethod") ?? "BY_RATING",
            thirdPlaceMatch: watch("koThirdPlaceMatch") ?? false,
            grandFinalMode: watch("koGrandFinalMode") ?? "SINGLE_FINAL",
          }}
          onChange={(patch) => {
            if (patch.bracketFormat !== undefined) setValue("koBracketFormat", patch.bracketFormat);
            if (patch.seedingMethod !== undefined) setValue("koSeedingMethod", patch.seedingMethod);
            if (patch.thirdPlaceMatch !== undefined) setValue("koThirdPlaceMatch", patch.thirdPlaceMatch);
            if (patch.grandFinalMode !== undefined) setValue("koGrandFinalMode", patch.grandFinalMode);
          }}
          teamVariant={isSystem(type, "KNOCKOUT_TEAM")}
          show={{ seedingMethod: true, gamesPerMatch: true }}
          gamesPerMatchInputProps={register("koGamesPerMatch", { valueAsNumber: true })}
          footer={
            // A team bracket breaks a level match with team matches: its help says how (D3.5).
            isSystem(type, "KNOCKOUT") && watch("koBracketFormat") === "DOUBLE_ELIMINATION" ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                  <input
                    id="koAllStartUpper"
                    type="checkbox"
                    checked={watch("koAllStartUpper") ?? true}
                    onChange={(e) => setValue("koAllStartUpper", e.target.checked)}
                  />
                  <label htmlFor="koAllStartUpper" className="bg-label" style={{ marginBottom: 0 }}>{t("koAllStartUpper")}</label>
                </div>
                {help(t("koAllStartUpperHelp"))}
                {help(tw("koTiebreakDefaultsNote"))}
              </>
            ) : isSystem(type, "KNOCKOUT_TEAM") ? (
              <>
                {help(tw("koTiebreakDefaultsNote"))}
                {help(t("koTeamTiedMatchHelp"))}
              </>
            ) : (
              help(tw("koTiebreakDefaultsNote"))
            )
          }
        />
      )}
    </>
  );
}
