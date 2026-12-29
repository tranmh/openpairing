"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/** Other tab: unrated player handling. */
export function OtherUnratedSection({ values, setValue, errors }: TournamentFormSectionProps) {
  const t = useTranslations("tournament");

  return (
    <>
      {/* Unrated player handling */}
      <div className="bg-field" style={{ marginBottom: 18 }}>
        <label className="bg-label">{t("unratedHandling")}</label>
        <Select
          value={values.unratedHandling ?? "ESTIMATE_REQUIRED"}
          onValueChange={(v) =>
            setValue(
              "unratedHandling",
              v as TournamentFormValues["unratedHandling"],
            )
          }
          items={{
            ESTIMATE_REQUIRED: t("unratedHandlingESTIMATE_REQUIRED"),
            SORT_TO_END: t("unratedHandlingSORT_TO_END"),
            BLANKET_DEFAULT: t("unratedHandlingBLANKET_DEFAULT"),
          }}
        >
          <SelectTrigger aria-label={t("unratedHandling")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ESTIMATE_REQUIRED">
              {t("unratedHandlingESTIMATE_REQUIRED")}
            </SelectItem>
            <SelectItem value="SORT_TO_END">
              {t("unratedHandlingSORT_TO_END")}
            </SelectItem>
            <SelectItem value="BLANKET_DEFAULT">
              {t("unratedHandlingBLANKET_DEFAULT")}
            </SelectItem>
          </SelectContent>
        </Select>
        {help(t("unratedHandlingHelp"))}
        {values.unratedHandling === "BLANKET_DEFAULT" && (
          <div
            className="bg-field"
            style={{ marginTop: 10, paddingLeft: 14, borderLeft: "2px solid var(--bg-rule2)" }}
          >
            <label htmlFor="unratedDefaultRating" className="bg-label">
              {t("unratedDefaultRating")}
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <input
                id="unratedDefaultRating"
                type="number"
                min={100}
                max={3500}
                className="bg-input"
                style={{ width: 128 }}
                value={values.unratedDefaultRating ?? ""}
                onChange={(e) =>
                  setValue(
                    "unratedDefaultRating",
                    e.target.value === ""
                      ? null
                      : Number.parseInt(e.target.value, 10),
                  )
                }
              />
              {[800, 1200, 1400].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="bg-chip"
                  onClick={() => setValue("unratedDefaultRating", preset)}
                >
                  {t(`unratedDefaultRatingPreset${preset}`)}
                </button>
              ))}
            </div>
            {help(t("unratedDefaultRatingHelp"))}
            {errMsg(errors.unratedDefaultRating?.message)}
          </div>
        )}
      </div>
    </>
  );
}
