export type TournamentTab = {
  labelKey: string;
  path: string;
};

export interface TournamentTabsOptions {
  tournamentType: string;
  registrationOpen: boolean;
  checkInEnabled: boolean;
  canAccessConfig?: boolean;
  /**
   * Foreign ARBITER browsing someone else's tournament. Hides the
   * operational tabs (registrations, check-in, activity, backups) but keeps
   * settings as a view-only surface.
   */
  readOnly?: boolean;
  /**
   * The tournament's games are played in the app (`Tournament.onlinePlay`,
   * docs/plans/online-play.md): shows the Online tab.
   */
  onlinePlay?: boolean;
  /** The tournament has an entry fee (src/lib/fees/): shows the Fees tab. */
  entryFees?: boolean;
}

import { isKnockoutTournament, isTeamTournament } from "@/lib/tournament-types";

export function getTournamentTabs(options: TournamentTabsOptions): TournamentTab[] {
  const {
    tournamentType,
    registrationOpen,
    checkInEnabled,
    canAccessConfig = true,
    readOnly = false,
    onlinePlay = false,
    entryFees = false,
  } = options;
  const isTeam = isTeamTournament(tournamentType);

  const tabs: TournamentTab[] = [
    { labelKey: "overview", path: "" },
    { labelKey: "players", path: "/players" },
  ];

  if (isTeam) {
    tabs.push({ labelKey: "teams", path: "/teams" });
  }

  tabs.push({ labelKey: "pairings", path: "/pairings" });
  // A knockout has its bracket, no table.
  if (!isKnockoutTournament(tournamentType)) tabs.push({ labelKey: "standings", path: "/standings" });
  tabs.push({ labelKey: "reports", path: "/reports" });

  // Online play: the live boards. Read-only visitors may watch (the page
  // hides every control and the chat input for them).
  if (onlinePlay) {
    tabs.push({ labelKey: "online", path: "/online" });
  }

  // Broadcast is an operational surface: its APIs use the strict mutation
  // guard and its page redirects read-only visitors to the overview, so the
  // tab is hidden for them like activity / registrations / check-in.
  if (!readOnly) {
    tabs.push({ labelKey: "broadcast", path: "/broadcast" });
  }

  if (registrationOpen && !readOnly) {
    tabs.push({ labelKey: "registrations", path: "/registrations" });
  }

  if (entryFees && !readOnly) {
    tabs.push({ labelKey: "fees", path: "/fees" });
  }

  if (!readOnly) {
    tabs.push({ labelKey: "hall", path: "/hall" });
    tabs.push({ labelKey: "scoreSheets", path: "/score-sheets" });
    tabs.push({ labelKey: "survey", path: "/survey" });
  }

  if (checkInEnabled && !readOnly) {
    tabs.push({ labelKey: "checkIn", path: "/check-in" });
  }

  // Activity is visible to ALL collaborators (OWNER, FULL, OPERATIONS) so an
  // ops-only arbiter can audit what their owner/full peers changed. Sits
  // before the config-gated tabs. Read-only visitors are not collaborators —
  // the audit log stays private to the tournament's own team.
  if (!readOnly) {
    tabs.push({ labelKey: "activity", path: "/activity" });
  }

  if (canAccessConfig) {
    tabs.push({ labelKey: "stages", path: "/stages" });
    tabs.push({ labelKey: "media", path: "/media" });
    tabs.push({ labelKey: "backups", path: "/backups" });
  }
  // Settings: editable for config-level collaborators, view-only for
  // read-only visitors (they may study the configuration, not change it).
  if (canAccessConfig || readOnly) {
    tabs.push({ labelKey: "settings", path: "/edit" });
  }

  return tabs;
}
