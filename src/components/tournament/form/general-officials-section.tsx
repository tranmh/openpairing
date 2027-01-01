"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/** General tab: officials, location / federation, FIDE event code. */
export function GeneralOfficialsSection({ register, errors, values }: TournamentFormSectionProps) {
  const t = useTranslations("tournament");

  return (
    <>
      {/* Officials */}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="director" className="bg-label">{t("tournamentDirector")}</label>
          <input id="director" className="bg-input" {...register("director")} />
        </div>
        <div className="bg-field">
          <label htmlFor="chiefArbiter" className="bg-label">{t("chiefArbiter")}</label>
          <input id="chiefArbiter" className="bg-input" {...register("chiefArbiter")} />
        </div>
      </div>

      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="deputyChiefArbiter" className="bg-label">{t("deputyChiefArbiter")}</label>
          <input id="deputyChiefArbiter" className="bg-input" {...register("deputyChiefArbiter")} />
        </div>
        <div className="bg-field">
          <label htmlFor="arbiters" className="bg-label">{t("arbiters")}</label>
          <input id="arbiters" className="bg-input" {...register("arbiters")} />
        </div>
      </div>

      {/* Location / Federation */}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="federation" className="bg-label">{t("country")}</label>
          <input
            id="federation"
            className="bg-input"
            placeholder={t("countryPlaceholder")}
            maxLength={3}
            style={{ textTransform: "uppercase" }}
            {...register("federation")}
          />
          {errMsg(errors.federation?.message)}
        </div>
        <div className="bg-field">
          <label htmlFor="location" className="bg-label">{t("location")}</label>
          <input id="location" className="bg-input" {...register("location")} />
        </div>
        <div className="bg-field">
          <label htmlFor="postalCode" className="bg-label">{t("postalCode")}</label>
          <input id="postalCode" className="bg-input" inputMode="numeric" maxLength={5} style={{ maxWidth: 120 }} {...register("postalCode", { setValueAs: (v) => (typeof v === "string" && v.trim() ? v.trim() : null) })} />
          {errMsg(errors.postalCode?.message && t("postalCodeInvalid"))}
          {values.postalCode || /(?<!\d)\d{5}(?!\d)/.test(values.location ?? "") ? help(t("postalCodeHelp")) : <small data-testid="place-missing" style={{ color: "var(--bg-err)", fontSize: "0.6875rem", marginTop: 4 }}>{t("placeMissing")}</small>}
        </div>
      </div>

      {/* FIDE event code (self-contained block — see #14) */}
      <div className="bg-grid-2" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="fideEventCode" className="bg-label">{t("fideEventCode")}</label>
          <input id="fideEventCode" className="bg-input" {...register("fideEventCode")} />
          {help(t("fideEventCodeHelp"))}
        </div>
      </div>
    </>
  );
}
