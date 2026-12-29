// src/lib/reports/availability.ts
//
// Which report types a tournament offers: the one rule behind the reports
// toolbar's picker, the bulk dialog's checklist (pinned to it by
// src/components/reports/__tests__/report-availability-ui.test.tsx) and the
// Excel export, which answers 400 for a type the page does not offer.
// The rule written out: src/lib/reports/__tests__/availability-matrix.ts.
// Client-safe (imported by the toolbar).
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import { isLeagueDivisionType, isSystem } from "@/lib/tournament-types";

export interface ReportAvailabilityInput {
  tournamentType: string;
  ratedFide: boolean;
  /**
   * The viewer is a SUPER_ADMIN (database role, `src/lib/reports/viewer.ts`).
   * Omitted = not: an omitted flag hides the super-admin-only report.
   */
  viewerIsSuperAdmin?: boolean;
  /**
   * The tournament belongs to an event of kind LEAGUE_SEASON
   * (`isLeagueSeason`). Omitted = not: the league reports are hidden.
   */
  leagueSeason?: boolean;
}

export function isReportAvailable(
  type: ReportType,
  { tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason }: ReportAvailabilityInput,
): boolean {
  // KNOCKOUT is not one of these: its player cards, norm list and IT1 are
  // hidden like a team type's.
  const isIndividual = isSystem(tournamentType, "SWISS", "ROUND_ROBIN", "WAM");
  switch (type) {
    case "norm-list":
    case "it1":
      return isIndividual && ratedFide;
    case "it3":
      return ratedFide;
    case "player-cards":
      return isIndividual;
    case "match-protocols":
      return !isIndividual;
    // FIDE rates game-by-game, so the rating report is type-agnostic
    // (team types feed board-level games) — gated on FIDE rating only.
    case "rating-report":
      return ratedFide;
    // Every type (team boards are rated like individual games), but super
    // admins only: the DWZ engine test is experimental — the port is not
    // verified against the DSB's evaluation and its table is approximated
    // (open issue A19).
    case "official-dwz":
      return viewerIsSuperAdmin === true;
    // Team leagues (Phase 6): a division of a league season — a team type
    // (`isLeagueDivisionType`, the cup included: its players and fixtures
    // count alike) in an event of kind LEAGUE_SEASON.
    case "league-top-scorers":
    case "league-team-season":
      return leagueSeason === true && isLeagueDivisionType(tournamentType);
    // "progress": every type — a knockout's table runs bracket round by
    // bracket round (F-C3, src/lib/reports/knockout-progress.ts).
    default:
      return true;
  }
}

/** The available `REPORT_TYPES` entries, in their order. */
export function availableReportTypes(input: ReportAvailabilityInput) {
  return REPORT_TYPES.filter((rt) => isReportAvailable(rt.key, input));
}
