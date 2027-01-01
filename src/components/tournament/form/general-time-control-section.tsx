"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { fideRatingTypeForTimeControl } from "@/lib/rating-lists/fide-fallback";
import type { TournamentFormSectionProps } from "./form-context";
import { help } from "./field-helpers";

/**
 * General tab: time control, time-control type, visibility.
 *
 * `visibilityLocked`: a test copy (docs/plans/arbiter-flexibility.md, Phase 6)
 * stays a draft — the settings PUT answers TEST_COPY_NOT_PUBLIC to any other
 * visibility — so the control is disabled on DRAFT with the block's reason.
 */
export function GeneralTimeControlSection({
  values,
  setValue,
  register,
  visibilityLocked = false,
}: TournamentFormSectionProps & { visibilityLocked?: boolean }) {
  const t = useTranslations("tournament");
  const tTc = useTranslations("timeControlType");
  const tBlocks = useTranslations("blocks");

  return (
    <>
      {/* Time Control */}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        {/* A 1-against-1 match: its sections name times and formats. */}
        {!values.isMatch && <>
        <div className="bg-field">
          <label htmlFor="timeControl" className="bg-label">{t("timeControl")}</label>
          <input id="timeControl" className="bg-input" {...register("timeControl")} placeholder={t("timeControlPlaceholder")} />
        </div>
        <div className="bg-field">
          <label className="bg-label">{t("timeControlType")}</label>
          <Select
            value={values.timeControlType}
            onValueChange={(v) => {
              const next = v as TournamentFormValues["timeControlType"];
              // Follow the Bedenkzeittyp with the FIDE rating flavour
              // (Blitz tournament → Blitz Elo) unless the arbiter has
              // manually diverged from the derived value.
              const derivedFromPrev = fideRatingTypeForTimeControl(values.timeControlType);
              setValue("timeControlType", next);
              if ((values.fideRatingType ?? "FIDE_STANDARD") === derivedFromPrev) {
                setValue("fideRatingType", fideRatingTypeForTimeControl(next));
              }
            }}
            items={{ STANDARD: tTc("STANDARD"), RAPID: tTc("RAPID"), BLITZ: tTc("BLITZ") }}
          >
            <SelectTrigger aria-label={t("timeControlType")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="STANDARD">{tTc("STANDARD")}</SelectItem>
              <SelectItem value="RAPID">{tTc("RAPID")}</SelectItem>
              <SelectItem value="BLITZ">{tTc("BLITZ")}</SelectItem>
            </SelectContent>
          </Select>
          {help(t("timeControlTypeHelp"))}
        </div>
        </>}
      </div>

      {/* Visibility */}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label className="bg-label">{t("visibility")}</label>
          <Select
            value={visibilityLocked ? "DRAFT" : (values.visibility ?? "PUBLISHED")}
            onValueChange={(v) => setValue("visibility", v as TournamentFormValues["visibility"])}
            items={{ PUBLISHED: t("visibilityPublished"), DRAFT: t("visibilityDraft") }}
          >
            <SelectTrigger aria-label={t("visibility")}
              disabled={visibilityLocked}
              aria-describedby={visibilityLocked ? "visibility-test-copy" : undefined}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="PUBLISHED">{t("visibilityPublished")}</SelectItem>
              <SelectItem value="DRAFT">{t("visibilityDraft")}</SelectItem>
            </SelectContent>
          </Select>
          {visibilityLocked && (
            <p id="visibility-test-copy" className="bg-panel warn" role="note" style={{ padding: "8px 12px", fontSize: "0.8125rem", marginTop: 6 }}>
              {tBlocks("reason.TEST_COPY_NOT_PUBLIC")}
            </p>
          )}
          {help(t("visibilityHelp"))}
        </div>
      </div>
    </>
  );
}
