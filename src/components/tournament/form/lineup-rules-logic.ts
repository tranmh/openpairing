/**
 * The division's lineup rules as the settings form edits them
 * (docs/plans/team-leagues.md, Phase 4; league WTO port, phase 1):
 * `leagueLineupRules` is JSON text (`Tournament.leagueLineupRules`); the form
 * reads it leniently with the WTO values filled in for a missing key
 * (`resolveDivisionLineupValues`) and writes back only what differs from the
 * WTO — a rule switched off, a value other than the WTO's, a WTO value
 * switched off as an explicit null. An all-WTO value is stored as null.
 */
import {
  DEFAULT_LINEUP_RULES,
  readDivisionLineupRules,
  resolveDivisionLineupValues,
  WTO_LINEUP_VALUES,
  wtoMinPlayers,
  type LineupRule,
  type LineupViolationMode,
} from "@/lib/league/lineup-rules";

export interface LineupRulesForm {
  enabled: Record<LineupRule, boolean>;
  minPlayers: number | null;
  forfeitCap: number | null;
  lockInAppearances: number | null;
  guestsPerMatch: number | null;
  violations: LineupViolationMode;
  weekendIsOneDay: boolean;
  postponeLastRound: boolean;
  postponePastNextRound: boolean;
}

const VALUE_KEYS = [
  "minPlayers",
  "forfeitCap",
  "lockInAppearances",
  "guestsPerMatch",
  "violations",
  "weekendIsOneDay",
  "postponeLastRound",
  "postponePastNextRound",
] as const;

/**
 * `boardCount`: the division's boards — the WTO value of `minPlayers` is half
 * of them (league WTO port, phase 4: SVW WTO § 15 (3) / (7), `wtoMinPlayers`).
 */
export function lineupRulesForm(stored: string | null | undefined, boardCount?: number | null): LineupRulesForm {
  const d = readDivisionLineupRules(stored ?? null);
  return { enabled: { ...DEFAULT_LINEUP_RULES, ...(d.rules ?? {}) }, ...resolveDivisionLineupValues(stored ?? null, boardCount) };
}

export function lineupRulesText(form: LineupRulesForm, boardCount?: number | null): string | null {
  // `duplicate` is never stored (not switchable, review finding m1).
  const off = Object.fromEntries(Object.entries(form.enabled).filter(([r, on]) => !on && r !== "duplicate").map(([r]) => [r, false]));
  const value: Record<string, unknown> = {};
  if (Object.keys(off).length > 0) value.rules = off;
  for (const key of VALUE_KEYS) {
    const wto = key === "minPlayers" ? wtoMinPlayers(boardCount) : WTO_LINEUP_VALUES[key];
    if (form[key] !== wto) value[key] = form[key];
  }
  return Object.keys(value).length > 0 ? JSON.stringify(value) : null;
}
