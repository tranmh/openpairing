/**
 * Builds a public tournament URL for a given origin + slug + sub-path.
 *
 * Falls back to the tournament id when the slug is empty/null. Throws if the
 * subPath looks like a protocol-relative URL ("//evil.example") to avoid the
 * caller accidentally producing an open redirect.
 */
export function buildPublicTournamentUrl(
  origin: string,
  slug: string | null | undefined,
  subPath: string = "",
  fallbackId?: string
): string {
  const base = origin.replace(/\/+$/, "");
  const slugOrId = slug && slug.length > 0 ? slug : (fallbackId ?? "");
  if (!slugOrId) {
    throw new Error(
      "buildPublicTournamentUrl: slug or fallbackId is required"
    );
  }
  let path = subPath.trim();
  if (path.startsWith("//")) {
    throw new Error(
      "buildPublicTournamentUrl: subPath must not start with '//'"
    );
  }
  if (path.length > 0 && !path.startsWith("/")) {
    path = "/" + path;
  }
  return `${base}/public/tournaments/${slugOrId}${path}`;
}

export type PublicSurface =
  | "standings"
  | "pairings"
  | "players"
  | "crosstable"
  | "registrations"
  | "check-in"
  | "reports";

const SUBPATHS: Record<PublicSurface, string> = {
  standings: "",
  pairings: "/pairings",
  players: "/players",
  crosstable: "/crosstable",
  registrations: "/register",
  // Check-in has no public counterpart; the dialog points to the
  // tournament's public landing page in that case. Reports' closest public
  // twin is the crosstable.
  "check-in": "",
  reports: "/crosstable",
};

export function publicSubpathFor(surface: PublicSurface): string {
  return SUBPATHS[surface];
}

/**
 * Public tab (ChromeTab in public-tournament-chrome.tsx) → dashboard
 * sub-path. Drives the "Bearbeiten"/mode-toggle jump so an arbiter looking
 * at the public pairings lands on the dashboard pairings, not the overview
 * (user report: "klicke auf bearbeiten, dann bin ich plötzlich nicht mehr
 * in der Rangliste").
 *
 * Unknown/counterpart-less tabs map to "" (tournament overview).
 */
const DASHBOARD_SUBPATH_BY_PUBLIC_TAB: Record<string, string> = {
  standings: "/standings",
  pairings: "/pairings",
  crosstable: "/standings",
  players: "/players",
  activity: "/activity",
  photos: "/media",
  register: "/registrations",
  games: "/broadcast",
  bracket: "/pairings",
  description: "/edit",
  portal: "",
  division: "/standings",
  statistics: "/standings",
  "final-table": "/final-table",
};

export function dashboardSubpathForPublicTab(
  tab: string | null | undefined,
): string {
  // Object.hasOwn: `tab` may be attacker-controlled (?tab= query) — a bare
  // index lookup would resolve "__proto__"/"constructor" to prototype junk.
  return tab && Object.hasOwn(DASHBOARD_SUBPATH_BY_PUBLIC_TAB, tab)
    ? DASHBOARD_SUBPATH_BY_PUBLIC_TAB[tab]
    : "";
}

/**
 * Dashboard route segment (first path segment after /tournaments/{id}) →
 * public sub-path. Inverse direction for "Öffentliche Ansicht"/mode toggle.
 * Segments without a public twin (edit, backups, check-in, teams, …) map to
 * "" (public standings landing).
 */
const PUBLIC_SUBPATH_BY_DASHBOARD_SEGMENT: Record<string, string> = {
  standings: "",
  pairings: "/pairings",
  players: "/players",
  activity: "/activity",
  media: "/photos",
  registrations: "/register",
  broadcast: "/games",
  reports: "/crosstable",
};

export function publicSubpathForDashboardSegment(
  segment: string | null | undefined,
): string {
  return segment && Object.hasOwn(PUBLIC_SUBPATH_BY_DASHBOARD_SEGMENT, segment)
    ? PUBLIC_SUBPATH_BY_DASHBOARD_SEGMENT[segment]
    : "";
}
