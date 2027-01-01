"use client";

import { useTranslations } from "next-intl";
import type { FinalView } from "@/lib/follow-up/load";
import { nextRule } from "@/lib/follow-up/preview";
import type { PlaceRule, RuleProblem } from "@/lib/follow-up/rules";
import { WaySelect } from "./way-select";

/** Places from–to → a stage; every other place is out. Places named twice are listed below. */
export function RulesEditor({
  rules,
  finals,
  places,
  grouped,
  problems,
  dirty,
  working,
  onChange,
  onSave,
}: {
  rules: readonly PlaceRule[];
  finals: readonly FinalView[];
  places: number;
  /** The table has groups: a rule can take only the best of a place. */
  grouped: boolean;
  problems: readonly RuleProblem[];
  dirty: boolean;
  working: boolean;
  onChange: (rules: PlaceRule[]) => void;
  onSave: () => void;
}) {
  const t = useTranslations("followUp");
  const tc = useTranslations("common");
  const patch = (index: number, change: Partial<PlaceRule>) => onChange(rules.map((r, i) => (i === index ? { ...r, ...change } : r)));
  const place = (index: number, field: "from" | "to", label: string) => (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {label}
      <input
        type="number"
        className="bg-input"
        style={{ width: 72 }}
        min={1}
        max={500}
        disabled={field === "to" && rules[index].to === null}
        value={rules[index][field] || ""}
        onChange={(e) => {
          const value = e.target.valueAsNumber || 0;
          // The other end follows, so that a range never runs backwards.
          const { from, to } = rules[index];
          const other = field === "from" ? { to: to === null ? null : Math.max(value, to) } : value > 0 && value < from ? { from: value } : {};
          patch(index, { [field]: value, ...other });
        }}
      />
    </label>
  );
  const valid = rules.every((r) => r.from >= 1 && (r.to === null || r.to >= r.from) && (r.best == null || r.best >= 1));
  return (
    <section className="bg-panel" style={{ padding: "14px 16px" }} aria-labelledby="stage-rules">
      <h2 id="stage-rules" style={{ fontSize: "1.125rem", margin: "0 0 4px" }}>{t("rules")}</h2>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "0 0 10px" }}>{t("rulesHint")}{grouped && ` ${t("bestHint")}`}</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {rules.map((rule, i) => (
          <li key={i} data-testid="stage-rule" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "6px 0" }}>
            {place(i, "from", t("placeFrom"))}
            {place(i, "to", t("placeTo"))}
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.8125rem" }}>
              <input type="checkbox" checked={rule.to === null} onChange={(e) => patch(i, { to: e.target.checked ? null : Math.max(rule.from, places) })} />
              {t("toEnd")}
            </label>
            {grouped && (
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.8125rem" }}>
                {t("onlyBest")}
                <input type="number" className="bg-input" style={{ width: 72 }} min={1} max={500} placeholder={t("all")} value={rule.best || ""} onChange={(e) => patch(i, { best: e.target.valueAsNumber || null })} />
              </label>
            )}
            <span aria-hidden="true" className="rtl:rotate-180">→</span>
            <WaySelect value={rule} finals={finals} label={t("rules")} onChange={(way) => patch(i, { targetId: way?.targetId ?? null, bracket: way?.bracket ?? null })} />
            <button type="button" className="bg-btn ghost sm" aria-label={`${tc("delete")}: ${rule.from}–${rule.to ?? t("toEnd")}`} onClick={() => onChange(rules.filter((_, j) => j !== i))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {problems.map((p) => (
        <p key={`${p.kind}/${p.from}`} role="status" data-testid={`rule-${p.kind}`} style={{ margin: "6px 0", padding: "6px 10px", fontSize: "0.8125rem", borderInlineStart: "3px solid var(--bg-warn)", background: "var(--bg-bg2)" }}>
          {t(p.kind, { places: p.from === p.to ? String(p.from) : `${p.from}–${p.to}` })}
        </p>
      ))}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="button" className="bg-btn ghost sm" onClick={() => onChange([...rules, nextRule(rules, places, finals.map((f) => f.id))])}>
          {t("addRule")}
        </button>
        {dirty && (
          <button type="button" className="bg-btn sm" disabled={working || !valid} onClick={onSave}>
            {tc("save")}
          </button>
        )}
      </div>
    </section>
  );
}
