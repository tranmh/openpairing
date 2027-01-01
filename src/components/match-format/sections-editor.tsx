"use client";

import { fairShares } from "@/lib/match-format/fair-weights";
import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { MATCH_FORMATS, MAX_MATCH_SECTIONS, MAX_WEIGHT, SECTION_DEFAULTS, roundPoints, sectionsTotal, timeControlIssue, type MatchSection } from "@/lib/match-format/sections";

/**
 * The sections of a match in their order: format, time control, games and
 * weight of each (docs/plans/match-formats.md). A time that does not fit its
 * format gets a warning, never a refusal.
 */
export function SectionsEditor({
  sections,
  onChange,
  disabled = false,
  maxGames,
  unit = "games",
}: {
  sections: readonly MatchSection[];
  onChange: (sections: MatchSection[]) => void;
  disabled?: boolean;
  /** The most games all sections have together. */
  maxGames: number;
  /** What `games` counts: the games of a match, or the rounds of a stage. */
  unit?: "games" | "rounds";
}) {
  const [applied, setApplied] = useState(0);
  const t = useTranslations("matchFormat");
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const locale = useLocale();
  const ids = useId();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(n);
  const total = sectionsTotal(sections);
  const points = roundPoints(sections.reduce((sum, s) => sum + s.games * s.weight, 0));
  const change = (i: number, patch: Partial<MatchSection>) => onChange(sections.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const whole = (value: string) => Math.min(maxGames, Math.max(1, Number.parseInt(value, 10) || 1));

  return (
    <div data-testid="sections-editor">
      <ol style={{ display: "grid", gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
        {sections.map((s, i) => {
          const issue = timeControlIssue(s.format, s.timeControl);
          const id = (field: string) => `${ids}-${i}-${field}`;
          return (
            <li key={i} className="bg-panel" style={{ padding: "10px 12px" }}>
              <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <legend className="sr-only">{t("section", { n: i + 1 })}</legend>
                <div className="match-section">
                  <label className="bg-field" htmlFor={id("format")}>
                    <span className="bg-label">{t("format")}</span>
                    <select
                      id={id("format")}
                      className="bg-select"
                      value={s.format}
                      onChange={(e) => {
                        const format = e.target.value as MatchSection["format"];
                        // The usual time of the new format, unless the arbiter wrote one of their own.
                        const usual = s.timeControl === SECTION_DEFAULTS[s.format].timeControl;
                        change(i, { format, ...(usual ? { timeControl: SECTION_DEFAULTS[format].timeControl } : {}) });
                      }}
                    >
                      {MATCH_FORMATS.map((f) => (
                        <option key={f} value={f}>{t(f)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="bg-field" htmlFor={id("time")}>
                    <span className="bg-label">{tt("timeControl")}</span>
                    <input
                      id={id("time")}
                      className="bg-input"
                      maxLength={32}
                      value={s.timeControl}
                      placeholder={SECTION_DEFAULTS[s.format].timeControl}
                      aria-describedby={issue ? id("issue") : undefined}
                      onChange={(e) => change(i, { timeControl: e.target.value })}
                    />
                  </label>
                  <label className="bg-field" htmlFor={id("games")}>
                    <span className="bg-label">{t(unit)}</span>
                    <input id={id("games")} type="number" className="bg-input" min={1} max={maxGames} value={s.games} onChange={(e) => change(i, { games: whole(e.target.value) })} />
                  </label>
                  <label className="bg-field" htmlFor={id("weight")}>
                    <span className="bg-label">{t("weight")}</span>
                    <input
                      id={id("weight")}
                      type="number"
                      className="bg-input"
                      min={0.001}
                      max={MAX_WEIGHT}
                      step="any"
                      // Text while it is typed ("0." on the way to 0.5).
                      key={`${i}-${sections.length}-${applied}`}
                      defaultValue={s.weight}
                      onChange={(e) => {
                        const weight = Number.parseFloat(e.target.value);
                        if (weight > 0 && weight <= MAX_WEIGHT) change(i, { weight: Math.round(weight * 1000) / 1000 || 0.001 });
                      }}
                      onBlur={(e) => {
                        e.target.value = String(s.weight);
                      }}
                    />
                  </label>
                  {sections.length > 1 && !disabled && (
                    <button type="button" className="bg-btn ghost sm" style={{ alignSelf: "end" }} aria-label={t("remove", { n: i + 1 })} title={t("remove", { n: i + 1 })} onClick={() => onChange(sections.filter((_, n) => n !== i))}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </fieldset>
              {issue && (
                <p id={id("issue")} role="status" style={{ marginTop: 6, fontSize: "0.75rem", color: "var(--bg-warn)" }}>
                  {"⚠ "}
                  {issue.code === "unreadable"
                    ? t("unreadable")
                    : issue.code === "tooShort"
                      ? t("tooShort", { minutes: number(issue.minutes) })
                      : t("otherFormat", { minutes: number(issue.minutes), format: t(issue.format) })}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 10 }}>
        {!disabled && (
          <button
            type="button"
            className="bg-btn ghost sm"
            disabled={sections.length >= MAX_MATCH_SECTIONS || total >= maxGames}
            onClick={() => onChange([...sections, { ...SECTION_DEFAULTS.BLITZ, games: Math.min(SECTION_DEFAULTS.BLITZ.games, maxGames - total) }])}
          >
            {t("add")}
          </button>
        )}
        <span style={{ fontSize: "0.8125rem", color: total > maxGames ? "var(--bg-err)" : "var(--bg-muted)" }}>
          {`${t(unit)}: ${total}${total > maxGames ? ` / ${maxGames}` : ""} · ${tc("score")}: ${number(points)}`}
        </span>
      </div>
      <small style={{ display: "block", color: "var(--bg-muted)", fontSize: "0.6875rem", marginTop: 4 }}>
        {unit === "games" && <>{t("hint")} {t("weightHelp")}</>}
      </small>
      <FairWeights
        sections={sections}
        disabled={disabled}
        onApply={(weights) => {
          setApplied((n) => n + 1);
          onChange(sections.map((s) => ({ ...s, weight: weights.get(s.format) ?? s.weight })));
        }}
      />
    </div>
  );
}

/** "Automatically fair": the weights that let every format decide alike, with why, to take over. */
function FairWeights({
  sections,
  disabled,
  onApply,
}: {
  sections: readonly MatchSection[];
  disabled: boolean;
  onApply: (weights: Map<MatchSection["format"], number>) => void;
}) {
  const t = useTranslations("matchFormat");
  const locale = useLocale();
  const shares = fairShares(sections.map((s) => ({ format: s.format, count: s.games })));
  if (shares.length < 2) return null;
  const weights = new Map(shares.map((s) => [s.format, s.weight]));
  const fits = sections.every((s) => s.weight === weights.get(s.format));
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(n);
  return (
    <div className="bg-panel" data-testid="fair-weights" style={{ marginTop: 10, padding: "10px 12px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 12px" }}>
      {!disabled && (
        <button type="button" className="bg-btn sm" disabled={fits} onClick={() => onApply(weights)}>
          {t("fair")}
        </button>
      )}
      <strong style={{ fontSize: "0.875rem" }}>{shares.map((s) => `${t(s.format)} ×${number(s.weight)}`).join(" · ")}</strong>
      {fits && <span role="status" style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>✓ {t("fairApplied")}</span>}
      <small style={{ flexBasis: "100%", fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("fairHelp", { most: Math.max(...shares.map((s) => s.count)) })}</small>
    </div>
  );
}

/** "Several formats" on or off, and the sections while it is on. */
export function SectionsToggle({
  sections,
  onChange,
  start,
  disabled = false,
  maxGames,
}: {
  sections: MatchSection[] | null | undefined;
  onChange: (sections: MatchSection[] | null) => void;
  /** The sections to begin with. */
  start: MatchSection[];
  disabled?: boolean;
  maxGames: number;
}) {
  const t = useTranslations("matchFormat");
  const id = useId();
  return (
    <div className="bg-field" style={{ gridColumn: "1 / -1" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: sections ? 10 : 0 }}>
        <input id={id} type="checkbox" checked={Boolean(sections)} disabled={disabled} onChange={(e) => onChange(e.target.checked ? start : null)} />
        <label htmlFor={id} className="bg-label" style={{ marginBottom: 0 }}>{t("several")}</label>
      </div>
      {sections && <SectionsEditor sections={sections} onChange={onChange} disabled={disabled} maxGames={maxGames} />}
    </div>
  );
}
