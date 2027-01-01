"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { MatchSettings } from "@/lib/match-format/preset";
import { MATCH_FIRST_WHITE, MAX_MATCH_GAMES } from "@/lib/match-format/sections";
import { SectionsEditor } from "./sections-editor";

const LEVEL_RULES = ["DRAW", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL", "MANUAL"] as const;

/** The settings of a 1-against-1 match: wizard, expert form and a club's new tournament. */
export function MatchSettingsFields({
  value,
  onChange,
  players,
  locked = false,
}: {
  value: MatchSettings;
  onChange: (patch: Partial<MatchSettings>) => void;
  /** The names of the two, where they are known already; else the places of the starting list. */
  players?: readonly [string, string];
  /** The match is paired: its games and colours change on the pairings page. */
  locked?: boolean;
}) {
  const t = useTranslations("matchFormat");
  const tt = useTranslations("tournament");
  const ids = useId();
  const white = { FIRST: players?.[0] ?? t("first"), SECOND: players?.[1] ?? t("second"), DRAW: t("draw") };
  return (
    <div data-testid="match-settings">
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{t("title")}</h3>
      <SectionsEditor sections={value.matchSections} onChange={(matchSections) => onChange({ matchSections })} disabled={locked} maxGames={MAX_MATCH_GAMES} />
      <div className="bg-grid-2" style={{ margin: "14px 0" }}>
        <label className="bg-field" htmlFor={`${ids}-white`}>
          <span className="bg-label">{t("firstWhite")}</span>
          <select id={`${ids}-white`} className="bg-select" value={value.matchFirstWhite} disabled={locked} onChange={(e) => onChange({ matchFirstWhite: e.target.value as MatchSettings["matchFirstWhite"] })}>
            {MATCH_FIRST_WHITE.map((w) => (
              <option key={w} value={w}>{white[w]}</option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-level`}>
          <span className="bg-label">{t("level")}</span>
          <select id={`${ids}-level`} className="bg-select" value={value.koTiebreakPolicy} onChange={(e) => onChange({ koTiebreakPolicy: e.target.value as MatchSettings["koTiebreakPolicy"] })}>
            {LEVEL_RULES.map((rule) => (
              <option key={rule} value={rule}>{rule === "DRAW" ? t("levelDraw") : tt(`koTiebreakPolicy_${rule}`)}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="bg-field">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input id={`${ids}-all`} type="checkbox" checked={value.koPlayAllGames} onChange={(e) => onChange({ koPlayAllGames: e.target.checked })} />
          <label htmlFor={`${ids}-all`} className="bg-label" style={{ marginBottom: 0 }}>{tt("koPlayAllGames")}</label>
        </div>
        <small style={{ color: "var(--bg-muted)", fontSize: "0.6875rem", marginTop: 4 }}>{tt("koPlayAllGamesHelp")}</small>
      </div>
    </div>
  );
}
