import { notFound } from "next/navigation";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * The team-league club directory (docs/plans/team-leagues.md, Phase 2) is
 * administered on the hosted server: its tables are not part of the offline
 * payload, so the offline profile has no such pages (404; the header link is
 * left out by `withOfflineNavLink`).
 */
export default function LeagueLayout({ children }: { children: React.ReactNode }) {
  if (isOfflineProfile()) notFound();
  return children;
}
