"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { RATING_MODES, type ClubRatingConfig } from "@/lib/club-rating/settings";
import type { ClubGameValues } from "@/lib/validations/club-rating";
import { addGame } from "./rating-api";
import { OUTCOMES, resultOf, type Colour, type Outcome } from "./rating-logic";
import { useClubAction } from "./use-club-action";

/** A member enters a game against another member, seen from their own side. */
export function GameForm({
  clubId,
  opponents,
  confirmation,
  today,
}: {
  clubId: string;
  opponents: { id: string; name: string }[];
  confirmation: ClubRatingConfig["gameConfirmation"];
  /** "2026-12-30" in the clubs' time zone. */
  today: string;
}) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const tm = useTranslations("timeControlType");
  const ids = useId();
  const { busy, run } = useClubAction();
  const { register, handleSubmit, reset, getValues } = useForm<{ opponentId: string; colour: Colour; mode: ClubGameValues["mode"]; outcome: Outcome; playedAt: string }>({
    defaultValues: { opponentId: "", colour: "WHITE", mode: "BLITZ", outcome: "won", playedAt: today },
  });

  return (
    <form
      className="space-y-3"
      data-testid="club-game-form"
      onSubmit={handleSubmit(({ outcome, ...v }) =>
        run(
          () => addGame(clubId, { ...v, result: resultOf(v.colour, outcome) }),
          () => reset({ ...getValues(), opponentId: "" }),
        ),
      )}
    >
      <div className="bg-grid-3">
        <label className="bg-field" htmlFor={`${ids}-opponent`}>
          <span className="bg-label">{tp("opponent")}</span>
          <select id={`${ids}-opponent`} className="bg-select" required {...register("opponentId")}>
            <option value="" />
            {opponents.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-colour`}>
          <span className="bg-label">{t("myColour")}</span>
          <select id={`${ids}-colour`} className="bg-select" {...register("colour")}>
            <option value="WHITE">{tc("white")}</option>
            <option value="BLACK">{tc("black")}</option>
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-outcome`}>
          <span className="bg-label">{t("myResult")}</span>
          <select id={`${ids}-outcome`} className="bg-select" {...register("outcome")}>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {t(`outcome.${o}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-mode`}>
          <span className="bg-label">{t("mode")}</span>
          <select id={`${ids}-mode`} className="bg-select" {...register("mode")}>
            {RATING_MODES.map((m) => (
              <option key={m} value={m}>
                {tm(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-date`}>
          <span className="bg-label">{tc("date")}</span>
          <input id={`${ids}-date`} type="date" className="bg-input" required max={today} {...register("playedAt")} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">{t(`rule.${confirmation}`)}</p>
      <Button type="submit" disabled={busy}>
        {t("enterGame")}
      </Button>
    </form>
  );
}
