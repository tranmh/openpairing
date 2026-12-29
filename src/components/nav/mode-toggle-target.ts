/**
 * Pure helper that decides where the mode toggle should navigate, given the
 * current pathname and the navbar variant. Lives in its own module so it can
 * be unit-tested without rendering React.
 *
 *   variant="dashboard"  (the user is in edit mode)
 *     - on /tournaments/{id}/{tab}... → the public twin of that tab
 *       (/public/tournaments/{id}/pairings for /tournaments/{id}/pairings, …)
 *     - elsewhere                  → /
 *
 *   variant="public"     (the user is in public view)
 *     - on /public/tournaments/{slugOrId}/{tab}... →
 *       /public/tournaments/{slugOrId}/manage?tab={tab}
 *       (a server route that resolves slug→id and redirects into the matching
 *       dashboard tab — the viewer must not lose their place when switching.)
 *     - elsewhere → /tournaments
 */
import { publicSubpathForDashboardSegment } from "@/lib/url/public-url";

const TOURNAMENT_ID_RE = /^\/tournaments\/([^/]+)(?:\/([^/?#]+))?/;
const PUBLIC_TOURNAMENT_RE = /^\/public\/tournaments\/([^/]+)(?:\/([^/?#]+))?/;

const RESERVED_DASHBOARD_SEGMENTS = new Set(["new"]);

export function computeModeToggleTarget(
  variant: "dashboard" | "public",
  pathname: string,
): string {
  if (variant === "dashboard") {
    const match = pathname.match(TOURNAMENT_ID_RE);
    const candidate = match?.[1];
    if (candidate && !RESERVED_DASHBOARD_SEGMENTS.has(candidate)) {
      return `/public/tournaments/${candidate}${publicSubpathForDashboardSegment(match?.[2])}`;
    }
    return "/";
  }
  const publicMatch = pathname.match(PUBLIC_TOURNAMENT_RE);
  const slugOrId = publicMatch?.[1];
  if (slugOrId) {
    // The index route (no tab segment) renders the standings tab — carry
    // that over instead of dropping the viewer on the dashboard overview.
    const tab = publicMatch?.[2] ?? "standings";
    // `manage` itself must never round-trip as a tab.
    const tabParam = tab && tab !== "manage" ? `?tab=${encodeURIComponent(tab)}` : "";
    return `/public/tournaments/${slugOrId}/manage${tabParam}`;
  }
  return "/tournaments";
}
