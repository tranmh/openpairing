"use client";

import { useTranslations } from "next-intl";
import type { WamGameForm } from "@/lib/wam/game-form";
import { help } from "./field-helpers";

/** How the groups of a WAM play; the number of rounds follows from it and the group size. */
export function WamGameFormField({ value, disabled = false, onChange }: { value: WamGameForm; disabled?: boolean; onChange: (form: WamGameForm) => void }) {
  const t = useTranslations("tournament");
  const options: { form: WamGameForm; label: string }[] = [
    { form: "ROUND_ROBIN", label: t("wamFormRoundRobin") },
    { form: "KNOCKOUT", label: t("wamFormKnockout") },
  ];
  return (
    <fieldset className="bg-field" style={{ marginBottom: 14, border: 0, padding: 0 }} disabled={disabled}>
      <legend className="bg-label">{t("wamGameForm")}</legend>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px" }}>
        {options.map(({ form, label }) => (
          <label key={form} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.875rem" }}>
            <input type="radio" name="wamGameForm" value={form} checked={value === form} onChange={() => onChange(form)} />
            {label}
          </label>
        ))}
      </div>
      {help(disabled ? t("wamGameFormLocked") : t("wamGameFormHelp"))}
    </fieldset>
  );
}
