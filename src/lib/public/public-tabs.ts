/**
 * Single source of truth for which tabs a public tournament page shows.
 * Used by PublicTournamentChrome to render the tab row and by the event
 * sibling strip to know which sub-pages exist for a sibling (so a pill can
 * keep the current sub-page without ever landing on a 404).
 */
import { isKnockoutTournament } from "@/lib/tournament-types";

export type PublicTabKey =
  | "description"
  | "standings"
  | "pairings"
  | "crosstable"
  | "players"
  | "activity"
  | "bracket"
  | "games"
  | "photos"
  | "hall"
  | "dwz"
  | "portal"
  | "register"
  | "upsets"
  // All stages together: reached from the stage tabs, no tab of its own.
  | "final-table"
  // Team leagues (Phase 6): a league division's own pages.
  | "division"
  | "statistics";

export interface PublicTab {
  key: PublicTabKey;
  /** Appended to the tournament base path: "", "/<segment>" or "?view=…". */
  suffix: string;
}

export interface PublicTabsInput {
  type: string;
  registrationOpen: boolean;
  hasBroadcastGames: boolean;
  hasPhotos: boolean;
  /** The arbiter has drawn the hall (docs/plans/tournament-day.md). */
  hasHallPlan?: boolean;
  /** The tournament is rated for the DWZ: the calculator. */
  ratedNational?: boolean;
  /** Description body exists (in the active locale or as fallback). */
  hasDescription?: boolean;
  /**
   * A pipeline with a KNOCKOUT / KNOCKOUT_TEAM stage while `type` is not a
   * knockout type (a Swiss → KO pipeline, or a conversion to knockout
   * mid-event — docs/plans/arbiter-flexibility.md Phase 3). See
   * `hasKnockoutBracket` (src/lib/stages/public-surface.ts).
   */
  hasKnockoutStage?: boolean;
  /** A WAM whose groups play a knockout each: their trees instead of the crosstable. */
  groupKnockout?: boolean;
  /**
   * A division of a league season (a team type of an event of kind
   * LEAGUE_SEASON, docs/plans/team-leagues.md Phase 6): the division page
   * (table + crosstable, progress, fixtures by match day) and the player
   * statistics follow the standings. Absent / false: the tabs as before.
   */
  leagueDivision?: boolean;
}

/**
 * Tabs are sequence-stable; KO has the bracket for standings and crosstable (the bracket page
 * 404s for a tournament without a bracket). A pipeline with a knockout stage
 * keeps the crosstable of its score stage and adds the bracket after it.
 * Activity sits after Players.
 */
export function getPublicTabs({
  type,
  registrationOpen,
  hasBroadcastGames,
  hasPhotos,
  hasHallPlan = false,
  ratedNational = false,
  hasDescription = false,
  hasKnockoutStage = false,
  groupKnockout = false,
  leagueDivision = false,
}: PublicTabsInput): PublicTab[] {
  const isKnockout = isKnockoutTournament(type);
  const tabs: PublicTab[] = [];
  if (hasDescription) {
    // In-page sub-view of the standings landing.
    tabs.push({ key: "description", suffix: "?view=description" });
  }
  // A knockout has no table: its bracket comes first, and the bare address shows it too.
  tabs.push(isKnockout ? { key: "bracket", suffix: "/bracket" } : { key: "standings", suffix: "" });
  if (leagueDivision) tabs.push({ key: "division", suffix: "/division" });
  tabs.push({ key: "pairings", suffix: "/pairings" });
  if (hasBroadcastGames) tabs.push({ key: "games", suffix: "/games" });
  if (!isKnockout) {
    // Crosstable for Swiss/RR/WAM and their team variants — KO has no
    // meaningful pairings matrix and uses the bracket instead.
    // WAM groups with a knockout each have their trees there.
    tabs.push(groupKnockout ? { key: "bracket", suffix: "/crosstable" } : { key: "crosstable", suffix: "/crosstable" });
    if (hasKnockoutStage) tabs.push({ key: "bracket", suffix: "/bracket" });
  }
  if (hasHallPlan) tabs.push({ key: "hall", suffix: "/hall" });
  tabs.push({ key: "players", suffix: "/players" });
  // The biggest upsets; a league division has its own statistics.
  tabs.push(leagueDivision ? { key: "statistics", suffix: "/statistics" } : { key: "upsets", suffix: "/upsets" });
  if (ratedNational) tabs.push({ key: "dwz", suffix: "/dwz" });
  if (hasPhotos) tabs.push({ key: "photos", suffix: "/photos" });
  tabs.push({ key: "activity", suffix: "/activity" });
  if (registrationOpen) tabs.push({ key: "register", suffix: "/register" });
  tabs.push({ key: "portal", suffix: "/portal" });
  return tabs;
}

/**
 * Path-level sub-pages (`""` or `"/<segment>"`) of the public tabs — the
 * query-string description view collapses into the overview.
 */
export function getPublicTabPaths(input: PublicTabsInput): string[] {
  return getPublicTabs(input)
    .map((tab) => tab.suffix)
    .filter((suffix) => !suffix.startsWith("?"));
}
