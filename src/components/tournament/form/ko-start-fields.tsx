"use client";

import { useTranslations } from "next-intl";
import type { UseFormSetValue } from "react-hook-form";
import { MIN_PER_BRACKET } from "@/lib/knockout/split-start";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { help } from "./field-helpers";

type Values = Pick<TournamentFormValues, "koAllStartUpper" | "koUpperStartCount" | "koLowerStartCount">;

/** Double elimination: everybody in the upper bracket, or how many start in each. */
export function KoStartFields({
  values,
  setValue,
  disabled = false,
}: {
  values: Values;
  setValue: UseFormSetValue<TournamentFormValues>;
  disabled?: boolean;
}) {
  const t = useTranslations("tournament");
  const allUpper = values.koAllStartUpper ?? true;
  const upper = values.koUpperStartCount ?? null;
  const lower = values.koLowerStartCount ?? null;
  const count = (field: "koUpperStartCount" | "koLowerStartCount", value: number | null, label: string) => (
    <div className="bg-field">
      <label htmlFor={field} className="bg-label">{label}</label>
      <input
        id={field}
        type="number"
        className="bg-input"
        min={MIN_PER_BRACKET}
        max={500}
        value={value ?? ""}
        placeholder={t("koStartHalf")}
        disabled={disabled}
        onChange={(e) => {
          const n = Number.parseInt(e.target.value, 10);
          setValue(field, Number.isNaN(n) ? null : n, { shouldDirty: true, shouldValidate: true });
        }}
      />
    </div>
  );
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          id="koAllStartUpper"
          type="checkbox"
          checked={allUpper}
          disabled={disabled}
          onChange={(e) => setValue("koAllStartUpper", e.target.checked, { shouldDirty: true })}
        />
        <label htmlFor="koAllStartUpper" className="bg-label" style={{ marginBottom: 0 }}>
          {t("koAllStartUpper")}
        </label>
      </div>
      {!allUpper && (
        <div className="bg-grid-2" style={{ marginTop: 10 }}>
          {count("koUpperStartCount", upper, t("koUpperStartCount"))}
          {count("koLowerStartCount", lower, t("koLowerStartCount"))}
        </div>
      )}
      {!allUpper && upper !== null && lower !== null && <p style={{ fontSize: "0.8125rem", margin: "6px 0 0" }}>{t("koStartSum", { count: upper + lower })}</p>}
      {help(t("koAllStartUpperHelp"))}
    </div>
  );
}
