import { canManageTournaments, isAdminTier } from "@/lib/roles";

/**
 * Where a header link sits on wide screens: `primary` links are inline in
 * the header row, `more` links go into the "More" dropdown at its end. The
 * mobile sheet lists every link regardless of group.
 */
export type NavGroup = "primary" | "more";

export type NavLink = {
  /**
   * Message key for the link label. Plain keys resolve under the `nav`
   * namespace; keys containing a dot are ABSOLUTE message paths (used to
   * reuse an existing label from another namespace instead of duplicating
   * it into `nav.*` across all 31 locales) — see {@link navLabelPath}.
   */
  labelKey: string;
  href: string;
  /** Inline row or "More" dropdown — see {@link NavGroup}. */
  group: NavGroup;
  adminOnly?: boolean;
  /**
   * When true the link is only shown to roles in the "manage" tier
   * (ARBITER, ADMIN, SUPER_ADMIN). Used for Events and Rating-Lists which
   * non-managers cannot interact with.
   */
  managerOnly?: boolean;
  /**
   * A surface administered on the hosted server only: left out of the
   * offline profile's header (`withOfflineNavLink`). The team-league club
   * directory: its tables are not part of the offline payload.
   */
  hostedOnly?: boolean;
};

/** Full message path for a nav label (see {@link NavLink.labelKey}). */
export function navLabelPath(labelKey: string): string {
  return labelKey.includes(".") ? labelKey : `nav.${labelKey}`;
}

/**
 * Dashboard header: the work links stay inline (tournaments, events, rating
 * lists, admin); the public directory, the player-analytics pages and help
 * (also in the user menu) go under "More".
 */
export const dashboardLinks: NavLink[] = [
  { labelKey: "tournaments", href: "/tournaments", group: "primary" },
  { labelKey: "events", href: "/events", group: "primary", managerOnly: true },
  { labelKey: "ratingLists", href: "/rating-lists", group: "primary", managerOnly: true },
  // Team leagues: the club directory (Phase 2), under "More" (no wider row).
  { labelKey: "leagueClubs", href: "/league/clubs", group: "more", managerOnly: true, hostedOnly: true },
  { labelKey: "players", href: "/public/players", group: "more" },
  { labelKey: "rankings.presets.default", href: "/public/players/rankings", group: "more" },
  { labelKey: "ageAdjusted", href: "/public/players/talent-index", group: "more" },
  { labelKey: "percentileMap", href: "/public/players/percentile-map", group: "more" },
  { labelKey: "perfGap", href: "/public/players/perf-gap", group: "more" },
  { labelKey: "milestones", href: "/public/players/milestones", group: "more" },
  { labelKey: "admin", href: "/admin", group: "primary", adminOnly: true },
  { labelKey: "help", href: "/help", group: "more" },
];

/**
 * Public header: the discovery links (clubs, players, rankings) and help
 * stay inline; the player-analytics pages and the site statistics go under
 * "More".
 */
export const publicLinks: NavLink[] = [
  { labelKey: "clubs", href: "/public/clubs", group: "primary" },
  { labelKey: "players", href: "/public/players", group: "primary" },
  { labelKey: "rankings.presets.default", href: "/public/players/rankings", group: "primary" },
  { labelKey: "ageAdjusted", href: "/public/players/talent-index", group: "more" },
  { labelKey: "percentileMap", href: "/public/players/percentile-map", group: "more" },
  { labelKey: "perfGap", href: "/public/players/perf-gap", group: "more" },
  { labelKey: "milestones", href: "/public/players/milestones", group: "more" },
  { labelKey: "stats", href: "/public/stats", group: "more" },
  { labelKey: "help", href: "/help", group: "primary" },
];

export const footerLinks: Pick<NavLink, "labelKey" | "href">[] = [
  // The offline binaries (docs/plans/offline-single-binary.md, Phase 2b): in
  // the footer, so every page — public and dashboard — links it without
  // widening a header row.
  { labelKey: "offlineApp", href: "/download" },
  { labelKey: "impressum", href: "/impressum" },
  { labelKey: "datenschutz", href: "/datenschutz" },
];

/**
 * Filter dashboardLinks for a specific role. Mirrors the role policy in
 * docs/plans/role-separation.md.
 *
 * - PLAYER / VIEWER / unknown → tournaments + help only.
 * - ARBITER → everything except admin.
 * - ADMIN / SUPER_ADMIN → everything.
 */
export function getDashboardLinks(role: string): NavLink[] {
  const isAdmin = isAdminTier(role);
  const canManage = canManageTournaments(role);
  return dashboardLinks.filter((link) => {
    if (link.adminOnly && !isAdmin) return false;
    if (link.managerOnly && !canManage) return false;
    return true;
  });
}

/** Split header links into the inline row and the "More" dropdown, keeping their order. */
export function splitNavLinks(links: NavLink[]): { primary: NavLink[]; more: NavLink[] } {
  return {
    primary: links.filter((link) => link.group === "primary"),
    more: links.filter((link) => link.group === "more"),
  };
}
