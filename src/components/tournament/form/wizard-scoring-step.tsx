"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { FieldErrors, UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { fideRatingTypeForTimeControl } from "@/lib/rating-lists/fide-fallback";
import { errMsg } from "./field-helpers";
import { TeamByeMatchPointsField } from "./team-bye-match-points-field";

/** The wizard's formats step: the time control and rating; scoring and order under "Advanced settings". */
export function WizardScoringStep({
  register,
  errors,
  setValue,
  watch,
  isKnockout,
  teamByeScored = false,
  children,
}: {
  register: UseFormRegister<TournamentFormValues>;
  errors: FieldErrors<TournamentFormValues>;
  setValue: UseFormSetValue<TournamentFormValues>;
  watch: UseFormWatch<TournamentFormValues>;
  isKnockout: boolean;
  /** SWISS_TEAM / RR_TEAM: a team bye is scored (`matchPointsForBye`). */
  teamByeScored?: boolean;
  /** Several formats: between the format and the advanced settings. */
  children?: ReactNode;
}) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const tTc = useTranslations("timeControlType");
  const tSort = useTranslations("sortingDisplay");
  const tPa = useTranslations("pairingsAccordingTo");
  const tRl = useTranslations("ratingList");
  const tw = useTranslations("wizard");
  // An error in a closed part would be out of sight.
  const advancedError = Boolean(errors.pointsForBye || errors.pointsForRequestedBye || errors.matchPointsForBye);

  return (
    <>
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        {/* A 1-against-1 match: its sections name the formats. */}
        {!watch("isMatch") && (
        <div className="bg-field">
          <label className="bg-label">{t("timeControlType")}</label>
          <Select
            value={watch("timeControlType")}
            onValueChange={(v) => {
              const next = v as TournamentFormValues["timeControlType"];
              // Follow the Bedenkzeittyp with the FIDE rating flavour
              // unless the user has manually diverged from the derived
              // value (same rule as tournament-form.tsx).
              const derivedFromPrev = fideRatingTypeForTimeControl(watch("timeControlType"));
              setValue("timeControlType", next);
              if ((watch("fideRatingType") ?? "FIDE_STANDARD") === derivedFromPrev) {
                setValue("fideRatingType", fideRatingTypeForTimeControl(next));
              }
            }}
            items={{ STANDARD: tTc("STANDARD"), RAPID: tTc("RAPID"), BLITZ: tTc("BLITZ") }}
          >
            <SelectTrigger aria-label={t("timeControlType")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="STANDARD">{tTc("STANDARD")}</SelectItem>
              <SelectItem value="RAPID">{tTc("RAPID")}</SelectItem>
              <SelectItem value="BLITZ">{tTc("BLITZ")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input id="ratedFide" type="checkbox" checked={watch("ratedFide")} onChange={(e) => setValue("ratedFide", e.target.checked)} />
            <label htmlFor="ratedFide" className="bg-label" style={{ marginBottom: 0 }}>{t("ratedFide")}</label>
          </div>
          {watch("ratedFide") && (
            <div className="bg-field" style={{ marginBottom: 0 }}>
              <label htmlFor="fideRatingType" className="bg-label">{t("fideRatingType")}</label>
              <Select
                value={watch("fideRatingType") ?? "FIDE_STANDARD"}
                onValueChange={(v) => setValue("fideRatingType", v as "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ")}
              >
                <SelectTrigger id="fideRatingType" className="bg-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="FIDE_STANDARD">{tRl("standard")}</SelectItem>
                  <SelectItem value="FIDE_RAPID">{tRl("rapid")}</SelectItem>
                  <SelectItem value="FIDE_BLITZ">{tRl("blitz")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input id="ratedNational" type="checkbox" checked={watch("ratedNational")} onChange={(e) => setValue("ratedNational", e.target.checked)} />
          <label htmlFor="ratedNational" className="bg-label" style={{ marginBottom: 0 }}>{t("ratedNational")}</label>
        </div>
        <div className="bg-field" style={{ marginBottom: 0 }}>
          <label htmlFor="federation" className="bg-label">{t("country")}</label>
          <input
            id="federation"
            className="bg-input"
            style={{ maxWidth: 120, textTransform: "uppercase" }}
            maxLength={3}
            placeholder={t("countryPlaceholder")}
            {...register("federation")}
          />
          {errMsg(errors.federation?.message)}
        </div>
      </div>

      {children}

      <details open={advancedError || undefined} style={{ marginTop: 18 }} data-testid="wizard-advanced">
        <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: 12 }}>{tw("advanced")}</summary>
        <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label className="bg-label">{t("colorForHome")}</label>
          <Select
            value={watch("colorForHome")}
            onValueChange={(v) => setValue("colorForHome", v as TournamentFormValues["colorForHome"])}
            items={{ WHITE: tc("white"), BLACK: tc("black") }}
          >
            <SelectTrigger aria-label={t("colorForHome")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="WHITE">{tc("white")}</SelectItem>
              <SelectItem value="BLACK">{tc("black")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        </div>

      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label className="bg-label">{t("sortingDisplay")}</label>
        {(() => {
          const fideType = watch("fideRatingType") ?? "FIDE_STANDARD";
          const opts: Record<string, string> = {
            NATIONAL_RATING: tSort("NATIONAL_RATING", { fideType }),
            INTERNATIONAL_RATING: tSort("INTERNATIONAL_RATING", { fideType }),
            INT_THEN_NAT_RATING: tSort("INT_THEN_NAT_RATING", { fideType }),
            NAT_THEN_INT_RATING: tSort("NAT_THEN_INT_RATING", { fideType }),
            RATING_MAX: tSort("RATING_MAX", { fideType }),
            NATIONAL_RATING_ONLY: tSort("NATIONAL_RATING_ONLY", { fideType }),
            INTERNATIONAL_RATING_ONLY: tSort("INTERNATIONAL_RATING_ONLY", { fideType }),
          };
          return (
            <Select
              value={watch("sortingDisplay")}
              onValueChange={(v) => setValue("sortingDisplay", v as TournamentFormValues["sortingDisplay"])}
              items={opts}
            >
              <SelectTrigger aria-label={t("sortingDisplay")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(opts).map(([k, label]) => (
                  <SelectItem key={k} value={k}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        })()}
        {(() => {
          const tct = watch("timeControlType");
          const sorting = watch("sortingDisplay");
          const nationalFirst =
            sorting === "NATIONAL_RATING" ||
            sorting === "NAT_THEN_INT_RATING" ||
            sorting === "NATIONAL_RATING_ONLY";
          if (tct !== "RAPID" && tct !== "BLITZ") return null;
          const fideType = watch("fideRatingType") ?? "FIDE_STANDARD";
          return (
            <small
              aria-live="polite"
              style={{ display: "block", color: "var(--bg-accent)", fontSize: "0.6875rem", marginTop: 4, fontWeight: 600 }}
            >
              {nationalFirst
                ? t("rapidBlitzSortingHint", {
                    option: tSort("INT_THEN_NAT_RATING", { fideType }),
                  })
                : t("rapidBlitzRatingChainHint")}
            </small>
          );
        })()}
      </div>

      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label className="bg-label">{t("pairingsAccordingTo")}</label>
        <Select
          value={watch("pairingsAccordingTo")}
          onValueChange={(v) => setValue("pairingsAccordingTo", v as TournamentFormValues["pairingsAccordingTo"])}
          items={{ GAME_POINTS_1_HALF_0: tPa("GAME_POINTS_1_HALF_0"), MATCH_POINTS_2_1_0: tPa("MATCH_POINTS_2_1_0"), GAME_POINTS_3_1_0: tPa("GAME_POINTS_3_1_0") }}
        >
          <SelectTrigger aria-label={t("pairingsAccordingTo")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="GAME_POINTS_1_HALF_0">{tPa("GAME_POINTS_1_HALF_0")}</SelectItem>
            <SelectItem value="MATCH_POINTS_2_1_0">{tPa("MATCH_POINTS_2_1_0")}</SelectItem>
            <SelectItem value="GAME_POINTS_3_1_0">{tPa("GAME_POINTS_3_1_0")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!isKnockout && (
        <div className="bg-grid-2" style={{ marginBottom: 14 }}>
          <div className="bg-field">
            <label htmlFor="pointsForBye" className="bg-label">{t("pointsForBye")}</label>
            <input id="pointsForBye" type="number" step="0.5" min={0} max={1} className="bg-input" {...register("pointsForBye", { valueAsNumber: true })} />
            {errMsg(errors.pointsForBye?.message)}
          </div>
          <div className="bg-field">
            <label htmlFor="pointsForRequestedBye" className="bg-label">{t("pointsForRequestedBye")}</label>
            <input id="pointsForRequestedBye" type="number" step="0.5" min={0} max={1} className="bg-input" {...register("pointsForRequestedBye", { valueAsNumber: true })} />
            {errMsg(errors.pointsForRequestedBye?.message)}
          </div>
          {teamByeScored && (
            <TeamByeMatchPointsField
              value={watch("matchPointsForBye")}
              scoring={{
                pairingsAccordingTo: watch("pairingsAccordingTo"),
                boardCount: watch("boardCount") || 1,
                leagueMatchPointsWin: watch("leagueMatchPointsWin"),
                leagueMatchPointsDraw: watch("leagueMatchPointsDraw"),
                leagueMatchPointsLoss: watch("leagueMatchPointsLoss"),
                leagueMatchPointsForfeitLoss: watch("leagueMatchPointsForfeitLoss"),
                leagueOutcomeHalfBoards: watch("leagueOutcomeHalfBoards"),
              }}
              boardCount={watch("boardCount") || 1}
              onChange={(v) => setValue("matchPointsForBye", v)}
              error={errors.matchPointsForBye?.message}
            />
          )}
        </div>
      )}
      </details>
    </>
  );
}
