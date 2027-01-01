"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TournamentFormSectionProps } from "./form-context";
import { help } from "./field-helpers";

/** Other tab: sorting / display rating and the rapid / blitz rating-chain hint. */
export function OtherSortingSection({ values, setValue }: TournamentFormSectionProps) {
  const t = useTranslations("tournament");
  const tSort = useTranslations("sortingDisplay");

  return (
    <>
      {/* Sorting/Display */}
      <div className="bg-field" style={{ marginBottom: 18 }}>
        <label className="bg-label">{t("sortingDisplay")}</label>
        {(() => {
          const fideType = values.fideRatingType ?? "FIDE_STANDARD";
          return (
            <Select
              value={values.sortingDisplay}
              onValueChange={(v) => setValue("sortingDisplay", v as TournamentFormValues["sortingDisplay"])}
              items={{ NATIONAL_RATING: tSort("NATIONAL_RATING", { fideType }), INTERNATIONAL_RATING: tSort("INTERNATIONAL_RATING", { fideType }), INT_THEN_NAT_RATING: tSort("INT_THEN_NAT_RATING", { fideType }), NAT_THEN_INT_RATING: tSort("NAT_THEN_INT_RATING", { fideType }), RATING_MAX: tSort("RATING_MAX", { fideType }), NATIONAL_RATING_ONLY: tSort("NATIONAL_RATING_ONLY", { fideType }), INTERNATIONAL_RATING_ONLY: tSort("INTERNATIONAL_RATING_ONLY", { fideType }) }}
            >
              <SelectTrigger aria-label={t("sortingDisplay")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NATIONAL_RATING">{tSort("NATIONAL_RATING", { fideType })}</SelectItem>
                <SelectItem value="INTERNATIONAL_RATING">{tSort("INTERNATIONAL_RATING", { fideType })}</SelectItem>
                <SelectItem value="INT_THEN_NAT_RATING">{tSort("INT_THEN_NAT_RATING", { fideType })}</SelectItem>
                <SelectItem value="NAT_THEN_INT_RATING">{tSort("NAT_THEN_INT_RATING", { fideType })}</SelectItem>
                <SelectItem value="RATING_MAX">{tSort("RATING_MAX", { fideType })}</SelectItem>
                <SelectItem value="NATIONAL_RATING_ONLY">{tSort("NATIONAL_RATING_ONLY", { fideType })}</SelectItem>
                <SelectItem value="INTERNATIONAL_RATING_ONLY">{tSort("INTERNATIONAL_RATING_ONLY", { fideType })}</SelectItem>
              </SelectContent>
            </Select>
          );
        })()}
        {help(t("sortingDisplayHelp"))}
        {(() => {
          // FIDE seeding for Rapid/Blitz events: flavour Elo → Standard
          // Elo → national rating. National-first sorting additionally
          // gets the recommendation to switch to int-first.
          const tct = values.timeControlType;
          const sorting = values.sortingDisplay;
          const nationalFirst =
            sorting === "NATIONAL_RATING" ||
            sorting === "NAT_THEN_INT_RATING" ||
            sorting === "NATIONAL_RATING_ONLY";
          if (tct !== "RAPID" && tct !== "BLITZ") return null;
          const fideType = values.fideRatingType ?? "FIDE_STANDARD";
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
    </>
  );
}
