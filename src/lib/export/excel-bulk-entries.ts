// src/lib/export/excel-bulk-entries.ts
//
// The `reports` parameter of the bulk Excel export
// (`?bulk=true&reports=type[:round],…`; docs/plans/maintainability-refactoring.md,
// Issue 3 follow-up 1).
//
// The route's SafeSheetWorkbook never throws over a sheet name, so a repeated
// entry would otherwise be built once per repetition (`player-cards` × 1,000 on
// a 500-player tournament is half a million worksheets). Identical entries are
// therefore built once, and the route refuses more distinct built entries than
// `maxExcelBulkEntries` allows.
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";

/** The report types only a league division offers (`isReportAvailable`). */
const LEAGUE_ONLY_REPORTS: ReadonlySet<ReportType> = new Set<ReportType>(["league-top-scorers", "league-team-season"]);
import { getExcelReport } from "@/lib/export/excel-reports";

export interface ExcelBulkEntry {
  /** Raw type; the route refuses unknown and print-only types (400). */
  type: string;
  /** Parsed round; undefined = none given, or a type that ignores the round. */
  round: number | undefined;
}

const ROUND_SPECIFIC = new Set<string>(
  REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key),
);

/**
 * Entries in request order, first occurrence kept. Two entries are identical
 * when they name the same type and the same round once parsed (`1` = `01`).
 * A type that is not round-specific drops its round: its builder reads neither
 * `round` nor `roundData` (pinned in excel-sheet-names.test.ts), so
 * `player-cards:1` and `player-cards:2` build the same sheets. Unknown types
 * keep their round; the route refuses them anyway.
 */
export function parseExcelBulkEntries(param: string): ExcelBulkEntry[] {
  const seen = new Set<string>();
  const entries: ExcelBulkEntry[] = [];
  for (const raw of param.split(",")) {
    const [type, roundStr] = raw.split(":");
    const known = REPORT_TYPES.some((r) => r.key === type);
    const round =
      roundStr && (!known || ROUND_SPECIFIC.has(type))
        ? parseInt(roundStr, 10)
        : undefined;
    const key = `${type}:${String(round)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ type, round });
  }
  return entries;
}

/**
 * The most distinct entries an honest bulk request can have built: one per
 * report type with an Excel builder that ignores the round, and per
 * round-specific type one per existing round (the route refuses a round-less
 * entry of such a type). Seventeen types have a builder, thirteen of them
 * without a round; the two league reports (team leagues, Phase 6) count only
 * for a league division, which offers them. So a tournament with R rounds
 * allows 11 + 4 × R entries, a league division 13 + 4 × R. A request over it
 * must name rounds that do not exist; refusing it caps the work at the size
 * of the largest legitimate workbook.
 */
export function maxExcelBulkEntries(roundCount: number, options: { leagueDivision?: boolean } = {}): number {
  return REPORT_TYPES.reduce((total, r) => {
    if (!getExcelReport(r.key)) return total;
    if (!options.leagueDivision && LEAGUE_ONLY_REPORTS.has(r.key)) return total;
    return total + (r.roundSpecific ? roundCount : 1);
  }, 0);
}
