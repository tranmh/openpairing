"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { GAME_CONFIRMATIONS, RATING_VARIANTS, type ClubRatingConfig } from "@/lib/club-rating/settings";
import { saveRatingSettings } from "./rating-api";
import { useClubAction } from "./use-club-action";

const WEIGHTS = [
  ["weightStandard", "STANDARD"],
  ["weightRapid", "RAPID"],
  ["weightBlitz", "BLITZ"],
] as const;

export function RatingSettingsForm({ clubId, settings }: { clubId: string; settings: ClubRatingConfig }) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const tm = useTranslations("timeControlType");
  const ids = useId();
  const { busy, run } = useClubAction();
  const { register, handleSubmit, control } = useForm<ClubRatingConfig>({ defaultValues: settings });
  const variant = useWatch({ control, name: "variant" });

  return (
    <form className="space-y-4" onSubmit={handleSubmit((v) => run(() => saveRatingSettings(clubId, v)))} data-testid="club-rating-settings">
      <div className="bg-grid-3">
        <label className="bg-field" htmlFor={`${ids}-start`}>
          <span className="bg-label">{t("startRating")}</span>
          <input id={`${ids}-start`} type="number" min={100} max={4000} step={1} required className="bg-input" {...register("startRating", { valueAsNumber: true })} />
        </label>
        <label className="bg-field" htmlFor={`${ids}-k`}>
          <span className="bg-label">{t("kFactor")}</span>
          <input id={`${ids}-k`} type="number" min={1} max={200} step="any" required className="bg-input" {...register("kFactor", { valueAsNumber: true })} />
        </label>
      </div>
      <fieldset className="space-y-1 text-sm">
        <legend className="bg-label">{t("variant")}</legend>
        {RATING_VARIANTS.map((v) => (
          <label key={v} className="flex items-start gap-2">
            <input type="radio" value={v} className="mt-1" {...register("variant")} />
            {t(`variantOption.${v}`)}
          </label>
        ))}
      </fieldset>
      {variant === "COMBINED" && (
        <div className="bg-grid-3" data-testid="club-rating-weights">
          {WEIGHTS.map(([field, mode]) => (
            <label key={field} className="bg-field" htmlFor={`${ids}-${field}`}>
              <span className="bg-label">{t("weight", { mode: tm(mode) })}</span>
              <input id={`${ids}-${field}`} type="number" min={0} max={10} step="any" required className="bg-input" {...register(field, { valueAsNumber: true })} />
            </label>
          ))}
        </div>
      )}
      <fieldset className="space-y-1 text-sm">
        <legend className="bg-label">{t("confirmation")}</legend>
        {GAME_CONFIRMATIONS.map((c) => (
          <label key={c} className="flex items-start gap-2">
            <input type="radio" value={c} className="mt-1" {...register("gameConfirmation")} />
            {t(`rule.${c}`)}
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">{t("recalculated")}</p>
      <Button type="submit" disabled={busy}>
        {tc("save")}
      </Button>
    </form>
  );
}
