import { redirect } from "next/navigation";
import { getTournamentAccess, type DashboardAccess } from "@/lib/tournament-access";

/**
 * Guards of dashboard pages. Next renders a page beside its layouts, not after
 * them: when only the layout redirects, the page's data still travels in the
 * response to a visitor who may not see it. So every page of a guarded area
 * calls its guard itself, before its first database read.
 */

/** A tournament's dashboard page: who has no dashboard access gets the public view (a draft: 404 there). */
export async function requireTournamentPage(tournamentId: string): Promise<DashboardAccess> {
  const access = await getTournamentAccess(tournamentId);
  if (!access) redirect(`/public/tournaments/${encodeURIComponent(tournamentId)}`);
  return access;
}
