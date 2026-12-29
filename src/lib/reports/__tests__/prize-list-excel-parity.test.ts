/**
 * HTML / Excel parity of the prize list's scope (final review finding 17).
 *
 * The prize list is print-only: `EXCEL_REPORTS["prize-list"]` is `null`, so
 * the Excel export cannot hand out a second prize list awarded from another
 * table (single mode builds no workbook, bulk skips the entry). The print view
 * — single and bulk, both through the `REPORT_VIEWS` registry — reads the
 * shared `loadPrizeList` (src/lib/reports/prize-list.ts). Should an Excel
 * prize list be added, it must read the same loader; this test then demands
 * it.
 *
 * The standings reports already name their stage on both sides: the HTML view
 * heads a pipeline's table "<tournament> — <stage>" (`reportHeaderForStage`,
 * reports-pipeline-stage-scope.test.tsx), the Excel export answers a pipeline
 * with the stage workbook whose sheets are titled per stage
 * (`stageSheetStandings`, excel-stage-route.test.ts / stage-workbook.test.ts).
 */
import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXCEL_REPORTS, getExcelReport } from "@/lib/export/excel-reports";

const ROOT = join(__dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf-8");

describe("prize list: one scope for print and Excel", () => {
  test("the print view awards from the shared prize-list loader", () => {
    const view = read("app/(dashboard)/tournaments/[id]/reports/_views/prize-list-view.tsx");
    expect(view).toContain("loadPrizeList(");
    // Not its own (stage 0) table any more.
    expect(view).not.toContain("loadReportFirstStage");
    expect(view).not.toContain("calculateStandings");
  });

  test("Excel has no prize list of its own — or one that reads the same loader", () => {
    if (EXCEL_REPORTS["prize-list"] === null) {
      expect(getExcelReport("prize-list")).toBeUndefined();
      return;
    }
    expect(read("lib/export/excel-reports.ts")).toContain("loadPrizeList(");
  });
});
