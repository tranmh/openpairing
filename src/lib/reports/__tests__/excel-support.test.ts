// src/lib/reports/__tests__/excel-support.test.ts
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { REPORT_TYPES } from "@/lib/reports/format";
import { EXCEL_REPORTS } from "@/lib/export/excel-reports";
import {
  PRINT_ONLY_REPORT_TYPES,
  WHOLE_TOURNAMENT_TABLE_REPORT_TYPES,
  hasExcelExport,
  isExcelReportBuildable,
} from "@/lib/reports/excel-support";
import {
  MATRIX_TOURNAMENT_TYPES,
  PRINT_ONLY,
  expectedAvailable,
  expectedExcelBuildable,
} from "@/lib/reports/__tests__/availability-matrix";

describe("hasExcelExport (client-safe twin of EXCEL_REPORTS)", () => {
  test.each(REPORT_TYPES.map((r) => r.key))("%s", (type) => {
    expect(hasExcelExport(type)).toBe(EXCEL_REPORTS[type] !== null);
  });

  test("the print-only list is exactly the null entries", () => {
    expect([...PRINT_ONLY_REPORT_TYPES].sort()).toEqual(
      REPORT_TYPES.map((r) => r.key).filter((k) => EXCEL_REPORTS[k] === null).sort(),
    );
  });
});

describe("WHOLE_TOURNAMENT_TABLE_REPORT_TYPES (client-safe twin of the wholeTournamentTable flag)", () => {
  test("is exactly the flagged EXCEL_REPORTS entries", () => {
    const flagged = REPORT_TYPES.map((r) => r.key).filter(
      (k) => (EXCEL_REPORTS[k] as { wholeTournamentTable?: true } | null)?.wholeTournamentTable === true,
    );
    expect([...WHOLE_TOURNAMENT_TABLE_REPORT_TYPES].sort()).toEqual(flagged.sort());
  });
});

describe("isExcelReportBuildable (all seven tournament types, FIDE-rated or not)", () => {
  const cases = MATRIX_TOURNAMENT_TYPES.flatMap((tournamentType) =>
    [true, false].flatMap((ratedFide) => [false, true].map((leagueSeason) => [tournamentType, ratedFide, leagueSeason] as const)),
  );
  test.each(cases)("%s (ratedFide %s, league season %s)", (tournamentType, ratedFide, leagueSeason) => {
    const actual = REPORT_TYPES.map((r) => r.key).filter((k) =>
      isExcelReportBuildable(k, { tournamentType, ratedFide, leagueSeason }),
    );
    const expected = REPORT_TYPES.map((r) => r.key).filter((k) =>
      expectedExcelBuildable(k, tournamentType, ratedFide, false, leagueSeason),
    );
    expect(actual).toEqual(expected);
  });

  test("knockouts lose nothing against print but the print-only types (F-B6: standings and crosstable ranked by the bracket)", () => {
    for (const tournamentType of ["KNOCKOUT", "KNOCKOUT_TEAM"] as const) {
      const lost = REPORT_TYPES.map((r) => r.key).filter(
        (k) =>
          expectedAvailable(k, tournamentType, true) &&
          !PRINT_ONLY.includes(k) &&
          !isExcelReportBuildable(k, { tournamentType, ratedFide: true }),
      );
      expect(lost, tournamentType).toEqual([]);
    }
  });
});

describe("the official DWZ evaluation is print-only, also for admins", () => {
  test.each(MATRIX_TOURNAMENT_TYPES)("%s", (tournamentType) => {
    expect(
      isExcelReportBuildable("official-dwz", { tournamentType, ratedFide: true, viewerIsSuperAdmin: true }),
    ).toBe(false);
    expect(hasExcelExport("official-dwz")).toBe(false);
  });
});
