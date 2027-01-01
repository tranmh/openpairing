"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { getRoundRobinRoundCount } from "@/lib/pairing/round-robin";
import { help } from "./field-helpers";

/** How often everybody meets everybody: any whole number from 1, and the rounds it makes with the field as it is. */
export function CyclesField({ id = "replays", value, entrants, onChange }: { id?: string; value: number; entrants?: number | null; onChange: (cycles: number) => void }) {
  const t = useTranslations("tournament");
  // The text while it is no number yet ("" between two digits).
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="bg-field">
      <label htmlFor={id} className="bg-label">{t("cycles")}</label>
      <input
        id={id}
        type="number"
        min={1}
        step={1}
        className="bg-input"
        style={{ maxWidth: 160 }}
        value={text ?? String(value)}
        onChange={(e) => {
          const n = Number(e.target.value);
          const valid = e.target.value !== "" && Number.isInteger(n) && n >= 1;
          setText(valid ? null : e.target.value);
          if (valid) onChange(n);
        }}
        onBlur={() => setText(null)}
      />
      {help(t("cyclesHelp"))}
      {entrants != null && entrants >= 3 && (
        <p style={{ fontSize: "0.8125rem", margin: "4px 0 0", fontWeight: 600 }} data-testid="cycles-total">
          {t("plannedRoundsCycles", { rounds: getRoundRobinRoundCount(entrants, value), cycles: value, perCycle: getRoundRobinRoundCount(entrants) })}
        </p>
      )}
    </div>
  );
}
