// src/lib/reports/excel-support.ts
//
// Which report types have an Excel export, for client code (the reports
// toolbar hides its Excel button for the others; the bulk dialog's Excel mode
// lists only what the export builds). `EXCEL_REPORTS`
// (src/lib/export/excel-reports.ts) cannot be imported there (exceljs,
// next-intl/server), so its type is derived from this list: an entry is
// `null` exactly for these types, or it does not compile.
import type { ReportType } from "@/lib/reports/format";
import {
  isReportAvailable,
  type ReportAvailabilityInput,
} from "@/lib/reports/availability";

/** Print-only report types: no Excel builder (`EXCEL_REPORTS[type] === null`). */
export const PRINT_ONLY_REPORT_TYPES = [
  "name-cards",
  "game-protocols",
  "match-protocols",
  "prize-list",
  // v1 of the official DWZ evaluation: print only.
  "official-dwz",
  "upsets",
] as const satisfies readonly ReportType[];

export type PrintOnlyReportType = (typeof PRINT_ONLY_REPORT_TYPES)[number];

/**
 * Whole-tournament score tables: the `wholeTournamentTable` entries of
 * `EXCEL_REPORTS` (a test keeps the two equal). The export answers them with
 * the stage workbook on a pipeline; a single-stage KNOCKOUT / KNOCKOUT_TEAM
 * gets its standings and crosstable ranked by the bracket (F-B6).
 */
export const WHOLE_TOURNAMENT_TABLE_REPORT_TYPES = [
  "standings",
  "standings-2col",
  "crosstable",
  "progress",
] as const satisfies readonly ReportType[];

export function hasExcelExport(type: ReportType): boolean {
  return !(PRINT_ONLY_REPORT_TYPES as readonly string[]).includes(type);
}

/**
 * The Excel export builds this report for the tournament: the reports page
 * offers it (`isReportAvailable`) and it has a builder. Every other report is
 * refused, so the bulk dialog's Excel mode lists exactly these. A knockout's
 * standings and crosstable are built ranked by the bracket, like the page
 * (F-B6); its progress table is not offered.
 */
export function isExcelReportBuildable(
  type: ReportType,
  input: ReportAvailabilityInput,
): boolean {
  return isReportAvailable(type, input) && hasExcelExport(type);
}
