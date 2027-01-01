"use client";

import { useTranslations } from "next-intl";
import { EventSearchField } from "@/components/tournament/event-search-field";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { teamOptionPatch } from "@/lib/team/system-options";
import { divisionFieldsClearedFor } from "@/lib/validations/tournament";
import { MATCH_PRESET, NO_MATCH_PRESET } from "@/lib/match-format/preset";

/** General tab: type chips, event, name, remarks, organizer / website / email, public slug. */
export function GeneralBasicsSection({ values, setValue, register, errors, mode }: TournamentFormSectionProps) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const tType = useTranslations("tournamentType");
  const tEvent = useTranslations("event");

  return (
    <>
      {/* Tournament Type — chip picker */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label className="bg-label">{t("tournamentType")}</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {(
            [
              "SWISS",
              "ROUND_ROBIN",
              "SWISS_TEAM",
              "RR_TEAM",
              "WAM",
              "KNOCKOUT",
              "KNOCKOUT_TEAM",
              "MATCH",
            ] as const
          ).map((typ) => {
            const on = typ === "MATCH" ? values.isMatch === true : values.type === typ && !values.isMatch;
            return (
            <button
              key={typ}
              type="button"
              className={`bg-chip${on ? " on" : ""}`}
              // The PUT rejects type changes unconditionally — clicking a
              // different chip in edit mode used to fail silently on
              // save. Conversion happens via the dedicated button on the
              // overview page (SWISS↔RR, SWISS_TEAM↔RR_TEAM).
              disabled={mode === "edit" && !on}
              onClick={() => {
                if (on) return;
                const preset = typ === "MATCH" ? MATCH_PRESET : values.isMatch ? NO_MATCH_PRESET : {};
                for (const [field, value] of Object.entries(preset)) setValue(field as keyof typeof values, value as never);
                if (typ === "MATCH") return;
                setValue("type", typ);
                // A team type keeps only the bracket / round-robin options it
                // has (src/lib/team/system-options.ts).
                const patch = teamOptionPatch(typ, values);
                if (patch.koBracketFormat) setValue("koBracketFormat", patch.koBracketFormat);
                if (patch.rrMode) setValue("rrMode", patch.rrMode);
                // An individual type has no division settings (hidden fields the schema refuses).
                for (const [field, value] of Object.entries(divisionFieldsClearedFor(typ))) {
                  setValue(field as keyof typeof values, value as never);
                }
              }}
            >
              {tType(typ)}
            </button>
            );
          })}
        </div>
        {mode === "edit" && help(t("typeChangeViaConvertHint"))}
      </div>

      {/* Event (Veranstaltung) */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label className="bg-label">{tEvent("eventField")}</label>
        <EventSearchField
          value={values.eventId || null}
          onChange={(id) => setValue("eventId", id, { shouldDirty: true })}
        />
        {help(tEvent("eventFieldHelp"))}
      </div>

      {/* Name */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label htmlFor="name" className="bg-label">{t("tournamentName")}</label>
        <input id="name" className="bg-input" {...register("name")} />
        {errMsg(errors.name?.message)}
      </div>

      {/* Remarks */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label htmlFor="remarks" className="bg-label">{t("remarks")}</label>
        <textarea id="remarks" className="bg-textarea" {...register("remarks")} />
        {help(t("remarksHelp"))}
      </div>

      {/* Organizer / Website / Email row */}
      <div className="bg-grid-3" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="organizer" className="bg-label">{t("organizers")}</label>
          <input id="organizer" className="bg-input" {...register("organizer")} />
        </div>
        <div className="bg-field">
          <label htmlFor="website" className="bg-label">{t("website")}</label>
          <input id="website" className="bg-input" {...register("website")} />
        </div>
        <div className="bg-field">
          <label htmlFor="email" className="bg-label">{tc("email")}</label>
          <input id="email" type="email" className="bg-input" {...register("email")} />
        </div>
      </div>

      {/* Public URL Slug */}
      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label htmlFor="publicSlug" className="bg-label">{t("publicUrlSlug")}</label>
        <input
          id="publicSlug"
          className="bg-input"
          placeholder={t("publicUrlSlugPlaceholder")}
          {...register("publicSlug")}
        />
        {help(t("publicUrlSlugHelp"))}
        {errMsg(errors.publicSlug?.message)}
      </div>
    </>
  );
}
