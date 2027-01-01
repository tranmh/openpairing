"use client";

import { useTranslations } from "next-intl";
import type { StartBracket } from "@/lib/knockout/split-start";
import type { FinalView } from "@/lib/follow-up/load";
import { readWay, wayKey } from "@/lib/follow-up/preview";
import type { Assignment } from "@/lib/follow-up/rules";

/** Where somebody goes: eliminated, a stage, or a bracket of a double elimination. */
export function WaySelect({
  value,
  finals,
  label,
  disabled,
  onChange,
}: {
  value: { targetId: string | null; bracket?: StartBracket | null } | null;
  finals: readonly FinalView[];
  label: string;
  disabled?: boolean;
  onChange: (way: Assignment | null) => void;
}) {
  const t = useTranslations("followUp");
  const tk = useTranslations("knockout");
  return (
    <select className="bg-select" style={{ width: "auto", maxWidth: "100%" }} aria-label={label} disabled={disabled} value={wayKey(value)} onChange={(e) => onChange(readWay(e.target.value))}>
      <option value="">{t("eliminated")}</option>
      {finals.flatMap((f) => [
        <option key={f.id} value={wayKey({ targetId: f.id })}>{f.name}</option>,
        ...(f.doubleElimination
          ? (["WINNER", "LOSER"] as const).map((bracket) => (
              <option key={`${f.id}/${bracket}`} value={wayKey({ targetId: f.id, bracket })}>
                {f.name} · {tk(bracket === "WINNER" ? "bracketLabel.winners" : "bracketLabel.losers")}
              </option>
            ))
          : []),
      ])}
    </select>
  );
}
