"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { isSwissSystem, isSystem } from "@/lib/tournament-types";
import {
  fideModeBeingEnabled,
  fideModeCheckboxLock,
  firstNonSwissStage,
  type FideModeCheckboxReason,
  type FideModeStage,
} from "@/lib/tournament-settings/fide-mode-rules";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/** Other tab: Swiss pairing controls (FIDE mode, engine, algorithm, acceleration, colours, club protection). */
export function OtherPairingControlsSection({
  values,
  setValue,
  register,
  errors,
  readOnly,
  tournamentType,
  fideModeStatus,
  fideModeRevokedAt,
  hasGeneratedRounds,
  stages,
}: TournamentFormSectionProps & {
  fideModeStatus: "NONE" | "ACTIVE" | "REVOKED";
  fideModeRevokedAt: string | null;
  hasGeneratedRounds: boolean;
  stages?: readonly FideModeStage[];
}) {
  const t = useTranslations("tournament");
  const tFm = useTranslations("fideMode");
  const tApi = useTranslations("tournamentApi");
  const format = useFormat();
  // The server's FIDE-mode rule on the form's current values (decision
  // 2026-12-13): the box is disabled with the reason instead of a save
  // that fails.
  const fideLock = fideModeCheckboxLock({
    stored: fideModeStatus,
    values,
    type: tournamentType,
    hasRounds: hasGeneratedRounds,
    stages,
  });
  const algorithmFix = { field: t("pairingAlgorithm"), option: t("dutchSystem"), engine: t("pairingEngine") };
  const fideReasonText = (reason: FideModeCheckboxReason): string => {
    switch (reason) {
      case "needsDutchAlgorithm":
      case "needsDutchAlgorithmJavafo":
        return tFm(reason, algorithmFix);
      case "fideModeNonSwissStage":
        return tApi(reason, { stage: firstNonSwissStage(stages)?.name ?? "" });
      case "lockedAfterRound1":
      case "requiresSwissDutch":
        return tFm(reason);
      default:
        return tApi(reason);
    }
  };
  const fideReason = fideLock ? fideReasonText(fideLock) : null;
  // FIDE mode ticked in this form: what the same save may not carry.
  const fideExcludes = isSystem(tournamentType, "SWISS") && fideModeBeingEnabled(fideModeStatus, values);

  return (
    <>
      {/* Pairing Controls — only for Swiss types */}
      {isSwissSystem(tournamentType) && (
        <>
          <div style={{ borderTop: "1px solid var(--bg-rule)", paddingTop: 14, marginTop: 8 }}>
            <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{t("pairingControls")}</h3>
          </div>
          {/* FIDE Mode — individual Swiss only (C.04 Dutch; SWISS_TEAM is
              a separate C.04.6 track, RR/KO/WAM are outside C.04). */}
          {isSystem(tournamentType, "SWISS") && (
            <div className="bg-field" style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  id="fideMode"
                  type="checkbox"
                  checked={values.fideMode === "ACTIVE"}
                  disabled={readOnly || fideLock !== null}
                  title={fideReason ?? undefined}
                  aria-describedby={fideReason ? "fideMode-reason" : undefined}
                  onChange={(e) =>
                    setValue("fideMode", e.target.checked ? "ACTIVE" : "NONE")
                  }
                />
                <label htmlFor="fideMode" className="bg-label" style={{ marginBottom: 0 }}>
                  {tFm("label")}
                </label>
                {fideModeStatus === "ACTIVE" && (
                  <Badge>{tFm("activeBadge")}</Badge>
                )}
                {fideModeStatus === "REVOKED" && (
                  <Badge variant="destructive">
                    {tFm("revokedBadge", {
                      date: fideModeRevokedAt
                        ? format.date(fideModeRevokedAt)
                        : "—",
                    })}
                  </Badge>
                )}
              </div>
              {help(tFm("help"))}
              {fideReason && (
                <small id="fideMode-reason" style={{ display: "block", color: "var(--bg-muted)", fontSize: "0.6875rem", marginTop: 4 }}>
                  {fideReason}
                </small>
              )}
              {fideExcludes && help(tFm("excludedWhileEnabling"))}
            </div>
          )}
          <div className="bg-grid-3" style={{ marginBottom: 14 }}>
            <div className="bg-field">
              <label className="bg-label">{t("pairingEngine")}</label>
              <Select
                value={values.pairingEngine ?? "BBP_PAIRINGS"}
                onValueChange={(v) => setValue("pairingEngine", v as "BBP_PAIRINGS" | "JAVAFO")}
                items={{ BBP_PAIRINGS: "bbpPairings", JAVAFO: "JaVaFo (FIDE)" }}
              >
                <SelectTrigger aria-label={t("pairingEngine")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BBP_PAIRINGS">bbpPairings</SelectItem>
                  <SelectItem value="JAVAFO">JaVaFo (FIDE)</SelectItem>
                </SelectContent>
              </Select>
              {help(t("pairingEngineHelp"))}
              {values.pairingEngine === "JAVAFO" && help(t("javafoNote"))}
            </div>
            {values.pairingEngine === "BBP_PAIRINGS" && (
              <div className="bg-field">
                <label className="bg-label">{t("pairingAlgorithm")}</label>
                <Select
                  value={values.pairingAlgorithm ?? "DUTCH"}
                  onValueChange={(v) => setValue("pairingAlgorithm", v as "DUTCH" | "BURSTEIN")}
                  items={{ DUTCH: t("dutchSystem"), BURSTEIN: t("bursteinSystem") }}
                >
                  <SelectTrigger aria-label={t("pairingAlgorithm")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DUTCH">{t("dutchSystem")}</SelectItem>
                    <SelectItem value="BURSTEIN" disabled={fideExcludes}>
                      {t("bursteinSystem")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                {help(t("pairingAlgorithmHint"))}
              </div>
            )}
            <div className="bg-field">
              <label className="bg-label">{t("acceleration")}</label>
              <Select
                value={values.accelerationType ?? "NONE"}
                onValueChange={(v) =>
                  // STANDARD is a valid runtime value; the Zod enum widening
                  // (validations/tournament.ts) is owned by another change, so
                  // bridge the literal-union type here until that lands.
                  setValue(
                    "accelerationType",
                    v as unknown as "NONE" | "BAKU"
                  )
                }
                items={{ NONE: t("accelerationNone"), BAKU: t("bakuAcceleration"), STANDARD: t("standardAcceleration") }}
              >
                <SelectTrigger aria-label={t("acceleration")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">{t("accelerationNone")}</SelectItem>
                  <SelectItem value="BAKU">{t("bakuAcceleration")}</SelectItem>
                  <SelectItem value="STANDARD" disabled={fideExcludes}>
                    {t("standardAcceleration")}
                  </SelectItem>
                </SelectContent>
              </Select>
              {help(t("bakuNote"))}
            </div>
            <div className="bg-field">
              <label className="bg-label">{t("initialColor")}</label>
              <Select
                value={values.initialColor ?? "AUTO"}
                onValueChange={(v) => setValue("initialColor", v as "AUTO" | "WHITE" | "BLACK")}
                items={{ AUTO: t("autoColor"), WHITE: t("whiteForTop"), BLACK: t("blackForTop") }}
              >
                <SelectTrigger aria-label={t("initialColor")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">{t("autoColor")}</SelectItem>
                  <SelectItem value="WHITE">{t("whiteForTop")}</SelectItem>
                  <SelectItem value="BLACK">{t("blackForTop")}</SelectItem>
                </SelectContent>
              </Select>
              {help(t("initialColorHelp"))}
            </div>
            <div className="bg-field" style={{ paddingTop: 22 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  id="clubProtection"
                  type="checkbox"
                  checked={values.clubProtection ?? false}
                  disabled={fideExcludes}
                  title={fideExcludes ? tFm("excludedWhileEnabling") : undefined}
                  onChange={(e) => {
                    setValue("clubProtection", e.target.checked);
                    // Clear thresholds when disabling — otherwise the
                    // cross-field Zod rule blocks submit until the user
                    // manually empties the fields.
                    if (!e.target.checked) {
                      setValue("clubProtectionUntilRound", null);
                      setValue("clubProtectionMinScore", null);
                    }
                  }}
                />
                <label htmlFor="clubProtection" className="bg-label" style={{ marginBottom: 0 }}>
                  {t("clubProtection")}
                </label>
              </div>
              {help(t("clubProtectionHelp"))}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 8 }}>
                <div>
                  <label htmlFor="clubProtectionUntilRound" className="bg-label">
                    {t("clubProtectionUntilRound")}
                  </label>
                  <input
                    id="clubProtectionUntilRound"
                    type="number"
                    min={1}
                    max={99}
                    step={1}
                    className="bg-input"
                    placeholder={t("clubProtectionUntilRoundPlaceholder")}
                    disabled={!(values.clubProtection ?? false)}
                    {...register("clubProtectionUntilRound", {
                      setValueAs: (v) => {
                        if (v === "" || v === null || v === undefined) return null;
                        const n = Number(v);
                        return Number.isFinite(n) ? n : null;
                      },
                    })}
                  />
                  {errMsg(errors.clubProtectionUntilRound?.message)}
                </div>
                <div>
                  <label htmlFor="clubProtectionMinScore" className="bg-label">
                    {t("clubProtectionMinScore")}
                  </label>
                  <input
                    id="clubProtectionMinScore"
                    type="number"
                    min={0}
                    step={0.5}
                    className="bg-input"
                    placeholder={t("clubProtectionMinScorePlaceholder")}
                    disabled={!(values.clubProtection ?? false)}
                    {...register("clubProtectionMinScore", {
                      setValueAs: (v) => {
                        if (v === "" || v === null || v === undefined) return null;
                        const n = Number(v);
                        return Number.isFinite(n) ? n : null;
                      },
                    })}
                  />
                  {errMsg(errors.clubProtectionMinScore?.message)}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
