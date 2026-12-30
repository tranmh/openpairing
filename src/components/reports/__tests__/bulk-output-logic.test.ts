// The bulk output dialog's checklist per output mode, and the request it
// builds. Print mode offers what the reports page offers (availability
// matrix); Excel mode offers only what the Excel export can build for the
// tournament, so the dialog never sends an entry the route refuses.
import { describe, expect, test } from "vitest";
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import {
  MATRIX_TOURNAMENT_TYPES,
  expectedAvailable,
  expectedExcelBuildable,
} from "@/lib/reports/__tests__/availability-matrix";
import {
  bulkDialogReportTypes,
  bulkReportCount,
  bulkReportsParam,
} from "../bulk-output-logic";

const cases = MATRIX_TOURNAMENT_TYPES.flatMap((tournamentType) =>
  [true, false].flatMap((ratedFide) => [false, true].map((leagueSeason) => [tournamentType, ratedFide, leagueSeason] as const)),
);
const KEYS = REPORT_TYPES.map((r) => r.key);

describe("bulkDialogReportTypes", () => {
  test.each(cases)("print: %s (ratedFide %s, league season %s) = the reports page's types", (tournamentType, ratedFide, leagueSeason) => {
    expect(bulkDialogReportTypes("print", { tournamentType, ratedFide, leagueSeason }).map((r) => r.key)).toEqual(
      KEYS.filter((k) => expectedAvailable(k, tournamentType, ratedFide, false, leagueSeason)),
    );
  });

  test.each(cases)("excel: %s (ratedFide %s, league season %s) = what the Excel export builds", (tournamentType, ratedFide, leagueSeason) => {
    expect(bulkDialogReportTypes("excel", { tournamentType, ratedFide, leagueSeason }).map((r) => r.key)).toEqual(
      KEYS.filter((k) => expectedExcelBuildable(k, tournamentType, ratedFide, false, leagueSeason)),
    );
  });

  test("excel never offers a print-only type; a knockout's standings and crosstable (F-B6) and its progress table (F-C3) are offered", () => {
    for (const [tournamentType, ratedFide, leagueSeason] of cases) {
      const offered = bulkDialogReportTypes("excel", { tournamentType, ratedFide, leagueSeason }).map((r) => r.key);
      for (const printOnly of ["name-cards", "game-protocols", "match-protocols", "prize-list", "official-dwz", "upsets"] as const) {
        expect(offered, `${tournamentType} ${printOnly}`).not.toContain(printOnly);
      }
      if (tournamentType === "KNOCKOUT" || tournamentType === "KNOCKOUT_TEAM") {
        for (const table of ["standings", "standings-2col", "crosstable", "progress"] as const) {
          expect(offered, `${tournamentType} ${table}`).toContain(table);
        }
      }
    }
  });
});

describe("bulkReportsParam / bulkReportCount", () => {
  const selection = (entries: [ReportType, number[]][]) => new Map<ReportType, number[]>(entries);

  test("round-specific entries name each round; others are bare", () => {
    const selected = selection([
      ["starting-rank", []],
      ["pairings", [1, 2]],
      ["crosstable", []],
    ]);
    const offered = bulkDialogReportTypes("print", { tournamentType: "SWISS", ratedFide: true });
    expect(bulkReportsParam(selected, offered)).toBe("starting-rank,pairings:1,pairings:2,crosstable");
    expect(bulkReportCount(selected, offered)).toBe(4);
  });

  test("a selection kept from print mode that Excel cannot build is not sent in Excel mode", () => {
    const selected = selection([
      ["name-cards", []],
      ["standings", [1, 2]],
      ["game-protocols", [1]],
      ["match-protocols", [2]],
      ["starting-rank", []],
      ["prize-list", []],
    ]);
    const ko = { tournamentType: "KNOCKOUT_TEAM", ratedFide: true };
    expect(bulkReportsParam(selected, bulkDialogReportTypes("print", ko))).toBe(
      "name-cards,standings:1,standings:2,game-protocols:1,match-protocols:2,starting-rank,prize-list",
    );
    expect(bulkReportsParam(selected, bulkDialogReportTypes("excel", ko))).toBe("standings:1,standings:2,starting-rank");
    expect(bulkReportCount(selected, bulkDialogReportTypes("excel", ko))).toBe(3);
    // Nothing Excel can build: nothing to send, the Generate button stays disabled.
    const onlyPrint = selection([["name-cards", []], ["prize-list", []]]);
    expect(bulkReportsParam(onlyPrint, bulkDialogReportTypes("excel", ko))).toBe("");
    expect(bulkReportCount(onlyPrint, bulkDialogReportTypes("excel", ko))).toBe(0);
  });

  test("non-knockout Excel keeps the score tables", () => {
    const selected = selection([["standings", [2]], ["crosstable", []], ["prize-list", []]]);
    const swiss = bulkDialogReportTypes("excel", { tournamentType: "SWISS_TEAM", ratedFide: false });
    expect(bulkReportsParam(selected, swiss)).toBe("standings:2,crosstable");
  });
});
