/**
 * The public chrome of a league division's own pages (division, statistics,
 * team, match card; docs/plans/team-leagues.md, Phase 6): the tournament
 * chrome with the division's tab active.
 */
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import type { loadChromeData } from "@/lib/public/chrome-data";
import type { PublicTabKey } from "@/lib/public/public-tabs";

export function LeagueChrome({
  chrome,
  activeTab,
}: {
  chrome: Awaited<ReturnType<typeof loadChromeData>>;
  activeTab: PublicTabKey;
}) {
  return (
    <PublicTournamentChrome
      activeTab={activeTab}
      basePath={chrome.basePath}
      tournament={chrome.tournament}
      currentRound={chrome.currentRound}
      roundsPlayed={chrome.roundsPlayed}
      event={chrome.event}
      editHref={chrome.editHref}
      playerCount={chrome.playerCount}
      hasBroadcastGames={chrome.hasBroadcastGames}
    />
  );
}
