/**
 * The public view of a division's results (Phase 5 review M1): its release
 * flag (`leagueReleaseResults`), read only when a match of the list awaits
 * approval — a tournament without a captain report (every non-league one)
 * reads nothing more.
 */
import { db } from "@/lib/db";
import { reportAwaitsApproval, type ResultView } from "./match-decided";

export async function loadPublicResultView(
  tournamentId: string,
  matches: readonly { reportStatus?: string | null }[],
  client: Pick<typeof db, "tournament"> = db,
): Promise<ResultView> {
  if (!matches.some((m) => reportAwaitsApproval(m.reportStatus))) return { publicView: true, releaseResults: true };
  const t = await client.tournament.findUnique({ where: { id: tournamentId }, select: { leagueReleaseResults: true } });
  return { publicView: true, releaseResults: t?.leagueReleaseResults !== false };
}
