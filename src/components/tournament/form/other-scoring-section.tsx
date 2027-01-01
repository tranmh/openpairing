"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { effectiveByePoints } from "@/lib/pairing/converter";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { TeamByeMatchPointsField } from "./team-bye-match-points-field";
import { isSystem } from "@/lib/tournament-types";

/** Other tab: colour for home / pairings according to, rated flags and bye points. */
export function OtherScoringSection({ values, setValue, register, errors, isTeam, isKnockout, tournamentType }: TournamentFormSectionProps) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const tPa = useTranslations("pairingsAccordingTo");
  const tRl = useTranslations("ratingList");

  // Effective points a bye is worth, reactive to the points-scoring system /
  // tournament type. A bye is stored as a bucket (full / half / zero) but the
  // awarded points scale with the system (e.g. a full bye = 3 under 3/1/0), so
  // the typed value alone is misleading. Knockout byes are advancement (not
  // scored); team byes credit pointsForBye per board (see team-context.ts).
  const byePa = values.pairingsAccordingTo;
  const byeBoards = values.boardCount || 1;
  const byeHint = (value: number, opts?: { teamBoardScaled?: boolean }) => {
    if (!Number.isFinite(value) || isKnockout) return null;
    const text =
      isTeam && opts?.teamBoardScaled
        ? t("byeEffectiveTeamPoints", { points: value * byeBoards, value, boards: byeBoards })
        : isTeam
          ? null
          : t("byeEffectivePoints", { points: effectiveByePoints(value, byePa) });
    if (!text) return null;
    return (
      <small aria-live="polite" style={{ color: "var(--bg-accent)", fontSize: "0.6875rem", marginTop: 4, fontWeight: 600 }}>
        {text}
      </small>
    );
  };

  return (
    <>
      {/* Color / Pairings */}
      <div className="bg-grid-2" style={{ marginBottom: 18 }}>
        <div className="bg-field">
          <label className="bg-label">{t("colorForHome")}</label>
          <Select
            value={values.colorForHome}
            onValueChange={(v) => setValue("colorForHome", v as TournamentFormValues["colorForHome"])}
            items={{ WHITE: tc("white"), BLACK: tc("black") }}
          >
            <SelectTrigger aria-label={t("colorForHome")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="WHITE">{tc("white")}</SelectItem>
              <SelectItem value="BLACK">{tc("black")}</SelectItem>
            </SelectContent>
          </Select>
          {help(t("colorForHomeHelp"))}
        </div>
        <div className="bg-field">
          <label className="bg-label">{t("pairingsAccordingTo")}</label>
          <Select
            value={values.pairingsAccordingTo}
            onValueChange={(v) => setValue("pairingsAccordingTo", v as TournamentFormValues["pairingsAccordingTo"])}
            items={{ GAME_POINTS_1_HALF_0: tPa("GAME_POINTS_1_HALF_0"), MATCH_POINTS_2_1_0: tPa("MATCH_POINTS_2_1_0"), GAME_POINTS_3_1_0: tPa("GAME_POINTS_3_1_0") }}
          >
            <SelectTrigger aria-label={t("pairingsAccordingTo")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="GAME_POINTS_1_HALF_0">{tPa("GAME_POINTS_1_HALF_0")}</SelectItem>
              <SelectItem value="MATCH_POINTS_2_1_0">{tPa("MATCH_POINTS_2_1_0")}</SelectItem>
              <SelectItem value="GAME_POINTS_3_1_0">{tPa("GAME_POINTS_3_1_0")}</SelectItem>
            </SelectContent>
          </Select>
          {help(t("pairingsAccordingToHelp"))}
        </div>
      </div>

      {/* Rated / Points */}
      <div className="bg-grid-3" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              id="ratedFide"
              type="checkbox"
              checked={values.ratedFide}
              onChange={(e) => setValue("ratedFide", e.target.checked)}
            />
            <label htmlFor="ratedFide" className="bg-label" style={{ marginBottom: 0 }}>
              {t("ratedFide")}
            </label>
          </div>
          {values.ratedFide && (
            <div className="bg-field" style={{ marginBottom: 0 }}>
              <label htmlFor="fideRatingType" className="bg-label">
                {t("fideRatingType")}
              </label>
              <Select
                value={values.fideRatingType ?? "FIDE_STANDARD"}
                onValueChange={(v) =>
                  setValue("fideRatingType", v as "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ")
                }
              >
                <SelectTrigger id="fideRatingType" className="bg-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FIDE_STANDARD">{tRl("standard")}</SelectItem>
                  <SelectItem value="FIDE_RAPID">{tRl("rapid")}</SelectItem>
                  <SelectItem value="FIDE_BLITZ">{tRl("blitz")}</SelectItem>
                </SelectContent>
              </Select>
              {help(t("fideRatingTypeHelp"))}
            </div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            id="ratedNational"
            type="checkbox"
            checked={values.ratedNational}
            onChange={(e) => setValue("ratedNational", e.target.checked)}
          />
          <label htmlFor="ratedNational" className="bg-label" style={{ marginBottom: 0 }}>
            {t("ratedNational")}
          </label>
        </div>
        <div className="bg-field">
          <label htmlFor="pointsForBye" className="bg-label">{t("pointsForBye")}</label>
          <input id="pointsForBye" type="number" step="0.5" min="0" max="1" className="bg-input" {...register("pointsForBye", { valueAsNumber: true })} />
          {errMsg(errors.pointsForBye?.message)}
          {byeHint(values.pointsForBye, { teamBoardScaled: true })}
          {help(t("pointsForByeHelp"))}
        </div>
        <div className="bg-field">
          <label htmlFor="pointsForRequestedBye" className="bg-label">{t("pointsForRequestedBye")}</label>
          <input id="pointsForRequestedBye" type="number" step="0.5" min="0" max="1" className="bg-input" {...register("pointsForRequestedBye", { valueAsNumber: true })} />
          {errMsg(errors.pointsForRequestedBye?.message)}
          {byeHint(values.pointsForRequestedBye)}
          {help(t("pointsForRequestedByeHelp"))}
        </div>
        {isSystem(tournamentType, "SWISS_TEAM", "RR_TEAM") && (
          <TeamByeMatchPointsField
            value={values.matchPointsForBye}
            scoring={{
              pairingsAccordingTo: values.pairingsAccordingTo,
              boardCount: byeBoards,
              leagueMatchPointsWin: values.leagueMatchPointsWin,
              leagueMatchPointsDraw: values.leagueMatchPointsDraw,
              leagueMatchPointsLoss: values.leagueMatchPointsLoss,
              leagueMatchPointsForfeitLoss: values.leagueMatchPointsForfeitLoss,
              leagueOutcomeHalfBoards: values.leagueOutcomeHalfBoards,
            }}
            boardCount={byeBoards}
            onChange={(v) => setValue("matchPointsForBye", v)}
            error={errors.matchPointsForBye?.message}
          />
        )}
      </div>
    </>
  );
}
