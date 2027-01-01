import type { AccountLink } from "@/components/nav/nav-links";
import { isOfflineProfile } from "@/lib/offline/profile";
import { isAdminTier } from "@/lib/roles";

/**
 * The "Offline & Sync" entry of the account menu (docs/plans/offline-
 * single-binary.md, Phase 3b, B): offline profile only, for the local owner
 * (ADMIN). The top bar itself is the same in both profiles.
 */
export const OFFLINE_NAV_LINK: AccountLink = { labelKey: "offlineBinary.navLabel", href: "/sync" };

export function offlineAccountLinks(role: string): AccountLink[] {
  return isOfflineProfile() && isAdminTier(role) ? [OFFLINE_NAV_LINK] : [];
}
