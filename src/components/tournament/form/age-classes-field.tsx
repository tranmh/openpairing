"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import {
  AGE_CLASS_PICKER_PRESETS,
  addAgeGroupTokens,
  ageClassLabel,
  ageGroupTokens,
  toggleAgeGroupToken,
} from "@/lib/category/age-class";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/**
 * Age classes and their cutoff date (docs/plans/jonas-swt-overwrite-remarks-age-class.md,
 * Phase B2). The classes stay stored as the comma-separated `ageGroups`
 * string ("U18,U12") the free-text field wrote, so its readers (the player
 * table's group filter, the DWZ export's `<ageClass>`) keep working; the
 * chips only edit that string. The cutoff (Stichtag) is `cutoffDate`; empty
 * means 1 January of the start year.
 */
export function AgeClassesField({
  values,
  setValue,
  register,
  errors,
}: Pick<TournamentFormSectionProps, "values" | "setValue" | "register" | "errors">) {
  const t = useTranslations("tournament");
  const [entry, setEntry] = useState("");
  const stored = values.ageGroups ?? "";
  const tokens = ageGroupTokens(stored);
  const write = (next: string) => setValue("ageGroups", next, { shouldDirty: true });
  const addEntry = () => {
    if (!entry.trim()) return;
    write(addAgeGroupTokens(stored, entry));
    setEntry("");
  };

  return (
    <div className="bg-grid-3" style={{ marginBottom: 14 }}>
      <div className="bg-field" style={{ gridColumn: "span 2" }}>
        <span id="ageGroups-label" className="bg-label">{t("ageGroups")}</span>
        {/* The stored string; the chips and the free entry write it. */}
        <input type="hidden" {...register("ageGroups")} />
        <div
          role="group"
          aria-labelledby="ageGroups-label"
          className="flex flex-wrap gap-2"
          data-testid="age-class-presets"
        >
          {AGE_CLASS_PICKER_PRESETS.map((years) => {
            const label = ageClassLabel(years);
            const on = tokens.includes(label);
            return (
              <button
                key={label}
                type="button"
                className={`bg-chip${on ? " on" : ""}`}
                aria-pressed={on}
                onClick={() => write(toggleAgeGroupToken(stored, label))}
              >
                {label}
              </button>
            );
          })}
        </div>
        {tokens.length > 0 && (
          <ul className="flex flex-wrap gap-2" style={{ marginTop: 8 }} aria-label={t("ageClassesSelected")}>
            {tokens.map((token) => (
              <li key={token}>
                <span className="bg-tag" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {token}
                  <button
                    type="button"
                    className="bg-btn ghost sm"
                    style={{ padding: "0 2px" }}
                    aria-label={t("ageClassRemove", { name: token })}
                    onClick={() => write(toggleAgeGroupToken(stored, token))}
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2" style={{ marginTop: 8 }}>
          <input
            id="ageGroups-entry"
            className="bg-input"
            aria-label={t("ageClassFreeEntry")}
            placeholder={t("ageGroupsPlaceholder")}
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
            // Leaving the box (e.g. clicking Save) keeps what was typed;
            // the blur runs before the click, so Add then finds it empty.
            onBlur={addEntry}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                // Enter adds the entry instead of submitting the form.
                e.preventDefault();
                addEntry();
              }
            }}
          />
          <button type="button" className="bg-btn sm" onClick={addEntry} disabled={!entry.trim()}>
            {t("ageClassAdd")}
          </button>
        </div>
        {help(t("ageClassesHelp"))}
      </div>
      <div className="bg-field">
        <label htmlFor="cutoffDate" className="bg-label">{t("cutoffDate")}</label>
        <input id="cutoffDate" type="date" className="bg-input" {...register("cutoffDate")} />
        {errMsg(errors.cutoffDate?.message)}
        {help(t("cutoffDateHelp"))}
      </div>
    </div>
  );
}
