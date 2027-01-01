import { isAdminTier } from "@/lib/roles";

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
  /**
   * The parts of the site that belong to this entry, when they are more than
   * `href` and the pages below it: it is highlighted there too.
   */
  areas?: readonly string[];
};

/** Full message path for a nav label (see {@link NavLink.labelKey}). */
export function navLabelPath(labelKey: string): string {
  return labelKey.includes(".") ? labelKey : `nav.${labelKey}`;
}

/**
 * The top bar: the same entries in the same order on every page and for every
 * visitor, signed in or not. What belongs to an account is in its menu
 * ({@link accountLinks}), what belongs to a page is on the page.
 */
export const barLinks: readonly NavLink[] = [
  {
    labelKey: "tournaments",
    href: "/#tournaments",
    group: "primary",
    areas: ["/", "/public/tournaments", "/public/events", "/tournaments", "/events", "/archive"],
  },
  { labelKey: "clubs", href: "/public/clubs", group: "primary", areas: ["/public/clubs", "/league"] },
  { labelKey: "players", href: "/public/players", group: "primary" },
  { labelKey: "rankings.presets.default", href: "/public/players/rankings", group: "primary" },
  { labelKey: "ageAdjusted", href: "/public/players/talent-index", group: "more" },
  { labelKey: "percentileMap", href: "/public/players/percentile-map", group: "more" },
  { labelKey: "perfGap", href: "/public/players/perf-gap", group: "more" },
  { labelKey: "milestones", href: "/public/players/milestones", group: "more" },
  { labelKey: "stats", href: "/public/stats", group: "more" },
  { labelKey: "help", href: "/help", group: "primary" },
];

export type AccountLink = Pick<NavLink, "labelKey" | "href">;

/**
 * The menu behind the account's name. `clubs`: false in the offline version,
 * whose clubs live on the hosted server.
 */
export function accountLinks({ role, clubs }: { role: string; clubs: boolean }): AccountLink[] {
  return [
    { labelKey: "myProfile", href: "/me" },
    { labelKey: "tournament.tabMyTournaments", href: "/tournaments" },
    ...(clubs ? [{ labelKey: "clubRating.myClubs", href: "/league/my" }] : []),
    { labelKey: "tournament.settings", href: "/account/settings" },
    ...(isAdminTier(role) ? [{ labelKey: "admin", href: "/admin" }] : []),
  ];
}

export const footerLinks: Pick<NavLink, "labelKey" | "href">[] = [
  // The offline binaries (docs/plans/offline-single-binary.md, Phase 2b): in
  // the footer, so every page — public and dashboard — links it without
  // widening a header row.
  { labelKey: "offlineApp", href: "/download" },
  { labelKey: "impressum", href: "/impressum" },
  { labelKey: "datenschutz", href: "/datenschutz" },
];

/** Split header links into the inline row and the "More" dropdown, keeping their order. */
export function splitNavLinks(links: readonly NavLink[]): { primary: NavLink[]; more: NavLink[] } {
  return {
    primary: links.filter((link) => link.group === "primary"),
    more: links.filter((link) => link.group === "more"),
  };
}
