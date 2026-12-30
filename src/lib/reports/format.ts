// src/lib/reports/format.ts
import type { GameResult } from "@/generated/prisma/client";
import { encounterScoreLabel } from "@/lib/encounter/display";

/**
 * Result labels for the print reports, the public pairings page and the Excel
 * export ("+ - -" forfeits, "1 - bye", "" for NOT_PLAYED / unknown).
 * Deliberately different from pairing/result-display.ts `RESULT_DISPLAY`, the
 * pairing-UI convention ("1 - 0 ff", "1 (bye)", "—"); they agree only on
 * WHITE_WIN, BLACK_WIN and DRAW. See src/lib/__tests__/score-equivalence.test.ts.
 */
const REPORT_RESULT_DISPLAY: Record<string, string> = {
  WHITE_WIN: "1 - 0",
  BLACK_WIN: "0 - 1",
  DRAW: "\u00BD - \u00BD",
  WHITE_WIN_FORFEIT: "+ - -",
  BLACK_WIN_FORFEIT: "- - +",
  DOUBLE_FORFEIT: "- - -",
  DRAW_FORFEIT: "\u00BDff - \u00BDff",
  BYE: "1 - bye",
  HALF_POINT_BYE: "\u00BD - bye",
  ZERO_POINT_BYE: "0 - bye",
  NOT_PLAYED: "",
};

/** Full result display (e.g., "1 - 0", "½ - ½") */
export function formatResult(result: GameResult | string): string {
  return lookup(REPORT_RESULT_DISPLAY, result);
}

/** A pairing's result: an encounter's score ("2 : 1"), else the result. */
export function formatPairingResult(row: { result: GameResult | string; encounterResults?: unknown }): string {
  return encounterScoreLabel(row) ?? formatResult(row.result);
}

/** Own keys only: an unknown code ("toString", "__proto__") is an empty cell, not a prototype member. */
function lookup(table: Record<string, string>, result: string): string {
  return Object.hasOwn(table, result) ? table[result] : "";
}

const COMPACT_WHITE: Record<string, string> = {
  WHITE_WIN: "1",
  BLACK_WIN: "0",
  DRAW: "\u00BD",
  WHITE_WIN_FORFEIT: "+",
  BLACK_WIN_FORFEIT: "-",
  DOUBLE_FORFEIT: "-",
  DRAW_FORFEIT: "\u00BDff",
  BYE: "1",
  HALF_POINT_BYE: "\u00BD",
  ZERO_POINT_BYE: "0",
  NOT_PLAYED: "",
};

const COMPACT_BLACK: Record<string, string> = {
  WHITE_WIN: "0",
  BLACK_WIN: "1",
  DRAW: "\u00BD",
  WHITE_WIN_FORFEIT: "-",
  BLACK_WIN_FORFEIT: "+",
  DOUBLE_FORFEIT: "-",
  DRAW_FORFEIT: "\u00BDff",
  BYE: "1",
  HALF_POINT_BYE: "\u00BD",
  ZERO_POINT_BYE: "0",
  NOT_PLAYED: "",
};

/**
 * Compact result from the perspective of a specific player color.
 * For crosstable cells: "1" (win), "0" (loss), "½" (draw), "+" (forfeit win), "-" (forfeit loss),
 * "½ff" (forfeit draw — half point, game not played).
 */
export function formatResultCompact(
  result: GameResult | string,
  perspective: "white" | "black" = "white",
): string {
  return perspective === "white"
    ? lookup(COMPACT_WHITE, result)
    : lookup(COMPACT_BLACK, result);
}

/** Format score: "5" for whole, "4.5" for half points */
export function formatScore(value: number): string {
  return value % 1 === 0 ? value.toFixed(0) : value.toFixed(1);
}

/** Format a tiebreak value for display. Always two decimals (FIDE convention). */
export function formatTiebreak(value: number): string {
  return value.toFixed(2);
}

/** Report type definitions */
export type ReportType =
  | "starting-rank"
  | "alphabetical"
  | "pairings"
  | "results"
  | "standings"
  | "standings-2col"
  | "crosstable"
  | "progress"
  | "statistics"
  | "norm-list"
  | "it1"
  | "it3"
  | "arbiter-report"
  | "player-cards"
  | "name-cards"
  | "game-protocols"
  | "match-protocols"
  | "prize-list"
  | "rating-report"
  | "upsets"
  | "official-dwz"
  | "league-top-scorers"
  | "league-team-season";

export const REPORT_TYPES: {
  key: ReportType;
  label: string;
  roundSpecific: boolean;
}[] = [
  { key: "starting-rank", label: "Starting Rank List", roundSpecific: false },
  { key: "alphabetical", label: "Alphabetical List", roundSpecific: false },
  { key: "pairings", label: "Pairings", roundSpecific: true },
  { key: "results", label: "Results", roundSpecific: true },
  { key: "standings", label: "Standings", roundSpecific: true },
  { key: "standings-2col", label: "Standings (2-Column)", roundSpecific: true },
  { key: "crosstable", label: "Crosstable", roundSpecific: false },
  { key: "progress", label: "Progress Table", roundSpecific: false },
  { key: "statistics", label: "Statistics", roundSpecific: false },
  { key: "norm-list", label: "Norm List", roundSpecific: false },
  { key: "it1", label: "Certificate of Title Result (IT1)", roundSpecific: false },
  { key: "it3", label: "IT3 Tournament Report", roundSpecific: false },
  { key: "arbiter-report", label: "Arbiter Report", roundSpecific: false },
  { key: "player-cards", label: "Player Cards", roundSpecific: false },
  { key: "name-cards", label: "Name Cards", roundSpecific: false },
  { key: "game-protocols", label: "Game Protocols", roundSpecific: true },
  { key: "match-protocols", label: "Match Protocols", roundSpecific: true },
  { key: "prize-list", label: "Prize List", roundSpecific: false },
  { key: "rating-report", label: "FIDE Rating Report (RTG)", roundSpecific: false },
  // Admins only (availability.ts): computed with an approximated probability
  // table (src/lib/dwz/official/lookup-table.ts).
  { key: "upsets", label: "Biggest Upsets", roundSpecific: false },
  { key: "official-dwz", label: "DWZ Engine Test (experimental)", roundSpecific: false },
  // Team leagues (docs/plans/team-leagues.md, Phase 6): the divisions of a
  // league season only (availability.ts).
  { key: "league-top-scorers", label: "League Top Scorers", roundSpecific: false },
  { key: "league-team-season", label: "Team Season Sheets", roundSpecific: false },
];
