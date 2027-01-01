// src/lib/reports/__tests__/availability-matrix.ts
//
// Which report types the reports page offers for which tournament, written
// out literally. One table, read by every surface that decides availability,
// so they cannot drift:
//
//   - src/lib/reports/__tests__/availability.test.ts — the rule itself
//     (`isReportAvailable`);
//   - src/components/reports/__tests__/report-availability-ui.test.tsx — the
//     toolbar's report picker and the bulk dialog's checklist;
//   - src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx
//     — the Excel export (an unavailable type answers 400, single and bulk);
//   - src/lib/reports/__tests__/excel-support.test.ts and
//     src/components/reports/__tests__/bulk-output-logic.test.ts — what the
//     Excel export can build (`expectedExcelBuildable`), and so what the bulk
//     dialog offers in its Excel mode.
//
// A change to the rule changes this table, and every one of those tests.
import type { ReportType } from "@/lib/reports/format";
import type { TournamentType } from "@/generated/prisma/client";

export const MATRIX_TOURNAMENT_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const satisfies readonly TournamentType[];

type Row = Record<(typeof MATRIX_TOURNAMENT_TYPES)[number], boolean>;

const ALL: Row = {
  SWISS: true,
  ROUND_ROBIN: true,
  WAM: true,
  KNOCKOUT: true,
  SWISS_TEAM: true,
  RR_TEAM: true,
  KNOCKOUT_TEAM: true,
};
/** `isSystem(type, "SWISS", "ROUND_ROBIN", "WAM")`: KNOCKOUT is not one. */
const INDIVIDUAL_NON_KO: Row = {
  SWISS: true,
  ROUND_ROBIN: true,
  WAM: true,
  KNOCKOUT: false,
  SWISS_TEAM: false,
  RR_TEAM: false,
  KNOCKOUT_TEAM: false,
};
/** The three team types (`isLeagueDivisionType`). */
const TEAM_ONLY: Row = {
  SWISS: false,
  ROUND_ROBIN: false,
  WAM: false,
  KNOCKOUT: false,
  SWISS_TEAM: true,
  RR_TEAM: true,
  KNOCKOUT_TEAM: true,
};
const NOT_INDIVIDUAL_NON_KO: Row = {
  SWISS: false,
  ROUND_ROBIN: false,
  WAM: false,
  KNOCKOUT: true,
  SWISS_TEAM: true,
  RR_TEAM: true,
  KNOCKOUT_TEAM: true,
};

/** A FIDE-rated tournament (`ratedFide: true`). */
export const AVAILABLE_RATED: Record<ReportType, Row> = {
  "starting-rank": ALL,
  alphabetical: ALL,
  pairings: ALL,
  results: ALL,
  standings: ALL,
  "standings-2col": ALL,
  crosstable: ALL,
  // F-C3: a knockout's progress table runs bracket round by bracket round.
  progress: ALL,
  statistics: ALL,
  "norm-list": INDIVIDUAL_NON_KO,
  it1: INDIVIDUAL_NON_KO,
  it3: ALL,
  "arbiter-report": ALL,
  "player-cards": INDIVIDUAL_NON_KO,
  "name-cards": ALL,
  "game-protocols": ALL,
  "match-protocols": NOT_INDIVIDUAL_NON_KO,
  "prize-list": ALL,
  "rating-report": ALL,
  // Every type: team boards are rated like individual games. Super admins only
  // (`SUPER_ADMIN_ONLY`).
  "official-dwz": ALL,
  upsets: ALL,
  // A division of a league season only (`LEAGUE_ONLY`): a team type, the cup included.
  "league-top-scorers": TEAM_ONLY,
  "league-team-season": TEAM_ONLY,
};

/** The types a tournament that is not FIDE-rated loses on top. */
export const FIDE_ONLY: readonly ReportType[] = ["norm-list", "it1", "it3", "rating-report"];

/**
 * The types only a SUPER_ADMIN viewer gets (DB role) (`viewerIsSuperAdmin`): the
 * official DWZ evaluation, computed with an approximated probability table.
 */
export const SUPER_ADMIN_ONLY: readonly ReportType[] = ["official-dwz"];

/**
 * The types only a division of a league season gets (`leagueSeason`: the
 * tournament's event is of kind LEAGUE_SEASON): the league statistics and the
 * team season sheets (team leagues, Phase 6).
 */
export const LEAGUE_ONLY: readonly ReportType[] = ["league-top-scorers", "league-team-season"];

export function expectedAvailable(
  report: ReportType,
  tournamentType: (typeof MATRIX_TOURNAMENT_TYPES)[number],
  ratedFide: boolean,
  viewerIsSuperAdmin = false,
  leagueSeason = false,
): boolean {
  if (!ratedFide && FIDE_ONLY.includes(report)) return false;
  if (!viewerIsSuperAdmin && SUPER_ADMIN_ONLY.includes(report)) return false;
  if (!leagueSeason && LEAGUE_ONLY.includes(report)) return false;
  return AVAILABLE_RATED[report][tournamentType];
}

/** Print-only report types: no Excel builder. */
export const PRINT_ONLY: readonly ReportType[] = [
  "name-cards",
  "game-protocols",
  "match-protocols",
  "prize-list",
  "official-dwz",
  "upsets",
];
/**
 * What the Excel export builds for a single-stage tournament: offered by the
 * reports page and not print-only. A knockout's standings and crosstable are
 * built ranked by the bracket (F-B6), its progress table bracket round by
 * bracket round (F-C3).
 */
export function expectedExcelBuildable(
  report: ReportType,
  tournamentType: (typeof MATRIX_TOURNAMENT_TYPES)[number],
  ratedFide: boolean,
  viewerIsSuperAdmin = false,
  leagueSeason = false,
): boolean {
  return (
    expectedAvailable(report, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason) &&
    !PRINT_ONLY.includes(report)
  );
}
