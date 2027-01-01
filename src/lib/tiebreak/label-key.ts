/**
 * The translated name of a tiebreak column. The names live under
 * `tiebreak.labels`, whose keys predate the `TiebreakType` enum spelling for
 * a few types (`BUCHHOLZ_CUT_1` for `BUCHHOLZ_CUT1`, …): `tiebreakLabelKey`
 * maps a type to its key, null for a type without one — the caller then
 * shows `TIEBREAK_LABELS` (English) or the abbreviation.
 *
 * Pure; read by the kiosk's tiebreak legend (team leagues, Phase 6 item 8).
 */
import { TIEBREAK_LABELS } from "./types";

/** `tiebreak.labels.<key>` keys spelled differently from their `TiebreakType`. */
const RENAMED: Readonly<Record<string, string>> = {
  BUCHHOLZ_CUT1: "BUCHHOLZ_CUT_1",
  PERFORMANCE: "PERFORMANCE_RATING",
  GREATER_NUMBER_OF_VICTORIES: "NUMBER_OF_VICTORIES",
  MOST_GAMES_AS_BLACK: "GAMES_AS_BLACK",
  KOYA: "KOYA_SYSTEM",
  TEAM_MATCH_POINTS: "MATCH_POINTS",
  TEAM_GAME_POINTS: "GAME_POINTS",
};

/** `TiebreakType`s whose name is under `tiebreak.labels.<the same key>`. */
const SAME_KEY: ReadonlySet<string> = new Set([
  "POINTS",
  "BUCHHOLZ",
  "SONNEBORN_BERGER",
  "PROGRESSIVE_SCORE",
  "DIRECT_ENCOUNTER",
  "RATING_SUM_OPPONENTS",
  "RATING_AVG_OPPONENTS",
  "MANUALLY_INPUT",
  "TEAM_BUCHHOLZ",
  "TEAM_SONNEBORN_BERGER",
  "TEAM_DIRECT_ENCOUNTER",
  "TEAM_BERLIN",
  "ENCOUNTER_GAME_DIFFERENCE",
  "SUM_BUCHHOLZ_VARIABLE",
  "AVG_RECURSIVE_PERFORMANCE",
]);

/** The key under `tiebreak.labels` naming `type`; null: none. */
export function tiebreakLabelKey(type: string): string | null {
  if (Object.hasOwn(RENAMED, type)) return RENAMED[type];
  return SAME_KEY.has(type) ? type : null;
}

/**
 * The name of a tiebreak column for a legend: the translation of its
 * `tiebreak.labels` key, else the English label, else the abbreviation.
 * `translate` is a translator of the `tiebreak.labels` namespace.
 */
export function tiebreakName(column: { type: string; abbreviation: string }, translate: (key: string) => string): string {
  const key = tiebreakLabelKey(column.type);
  if (key) return translate(key);
  return Object.hasOwn(TIEBREAK_LABELS, column.type) ? TIEBREAK_LABELS[column.type] : column.abbreviation;
}

/** A column's short heading in the reader's language (`tiebreak.abbreviations`, the same keys as the names). */
export function tiebreakAbbreviation(column: { type: string; abbreviation: string }, translate: (key: string) => string): string {
  const key = tiebreakLabelKey(column.type);
  return key ? translate(key) : column.abbreviation;
}
