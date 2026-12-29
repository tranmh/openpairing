// src/lib/reports/__tests__/availability.test.ts
import { describe, expect, test } from "vitest";
import { REPORT_TYPES } from "@/lib/reports/format";
import { availableReportTypes, isReportAvailable } from "@/lib/reports/availability";
import { MATRIX_TOURNAMENT_TYPES, expectedAvailable } from "./availability-matrix";

const cases = MATRIX_TOURNAMENT_TYPES.flatMap((tournamentType) =>
  [true, false].flatMap((ratedFide) =>
    [false, true].flatMap((viewerIsSuperAdmin) =>
      [false, true].flatMap((leagueSeason) =>
        REPORT_TYPES.map((r) => [r.key, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason] as const),
      ),
    ),
  ),
);

describe("isReportAvailable: the availability matrix", () => {
  test.each(cases)(
    "%s × %s (ratedFide %s, super-admin viewer %s, league season %s)",
    (report, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason) => {
      expect(isReportAvailable(report, { tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason })).toBe(
        expectedAvailable(report, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason),
      );
    },
  );

  test("availableReportTypes keeps REPORT_TYPES order and objects", () => {
    for (const tournamentType of MATRIX_TOURNAMENT_TYPES) {
      for (const ratedFide of [true, false]) {
        for (const viewerIsSuperAdmin of [false, true]) {
          for (const leagueSeason of [false, true]) {
            expect(availableReportTypes({ tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason })).toEqual(
              REPORT_TYPES.filter((r) =>
                expectedAvailable(r.key, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason),
              ),
            );
          }
        }
      }
    }
  });

  test("the league reports are for the team divisions of a league season only; an omitted flag hides them", () => {
    for (const report of ["league-top-scorers", "league-team-season"] as const) {
      for (const tournamentType of MATRIX_TOURNAMENT_TYPES) {
        const team = tournamentType.endsWith("_TEAM");
        expect(isReportAvailable(report, { tournamentType, ratedFide: false })).toBe(false);
        expect(isReportAvailable(report, { tournamentType, ratedFide: false, leagueSeason: false })).toBe(false);
        expect(isReportAvailable(report, { tournamentType, ratedFide: false, leagueSeason: true })).toBe(team);
      }
    }
  });

  test("the DWZ engine test is for super admins only; an omitted flag hides it", () => {
    for (const tournamentType of MATRIX_TOURNAMENT_TYPES) {
      expect(isReportAvailable("official-dwz", { tournamentType, ratedFide: false })).toBe(false);
      expect(
        isReportAvailable("official-dwz", { tournamentType, ratedFide: false, viewerIsSuperAdmin: false }),
      ).toBe(false);
      expect(
        isReportAvailable("official-dwz", { tournamentType, ratedFide: false, viewerIsSuperAdmin: true }),
      ).toBe(true);
    }
  });
});
