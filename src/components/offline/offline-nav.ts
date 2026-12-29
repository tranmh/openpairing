import type { NavLink } from "@/components/nav/nav-links";
import { isOfflineProfile } from "@/lib/offline/profile";
import { isAdminTier } from "@/lib/roles";

/**
 * The "Offline & Sync" entry of the dashboard header (docs/plans/offline-
 * single-binary.md, Phase 3b, B): offline profile only, for the local owner
 * (ADMIN), in the "More" dropdown — so the inline row's measured widths
 * (`nav/inline-nav.ts`) are unchanged. Outside the profile the links come
 * back as they went in (the same array). In the profile the hosted-only links
 * (`NavLink.hostedOnly`: the team-league club directory, administered online)
 * are left out for every role.
 */
export const OFFLINE_NAV_LINK: NavLink = { labelKey: "offlineBinary.navLabel", href: "/sync", group: "more" };

export function withOfflineNavLink(links: NavLink[], role: string): NavLink[] {
  if (!isOfflineProfile()) return links;
  const local = links.filter((link) => !link.hostedOnly);
  return isAdminTier(role) ? [...local, OFFLINE_NAV_LINK] : local;
}
