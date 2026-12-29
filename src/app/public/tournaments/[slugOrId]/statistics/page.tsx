import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { loadLeagueStatsInput } from "@/lib/league/player-stats-load";
import { divisionStatsView } from "@/lib/league/player-stats-view";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { StatsTables } from "@/components/league/public/stats-tables";

export async function generateMetadata({ params }: { params: Promise<{ slugOrId: string }> }): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("leaguePublic");
  const tournament = await getPublicTournamentMeta(slugOrId);
  // A page that answers 404 (not a league division) names nothing (review m8).
  if (!tournament || !(await loadPublicLeagueDivision(tournament.id))) return {};
  return { title: buildPageTitle({ page: t("statisticsTitle"), contexts: tournamentContexts(tournament) }) };
}

/**
 * A league division's player statistics (docs/plans/team-leagues.md,
 * Phase 6): top scorers, best percentage (the division's minimum games),
 * best per board, with the counting rules as a footnote. League divisions
 * only; 404 otherwise.
 */
export default async function PublicDivisionStatisticsPage({ params }: { params: Promise<{ slugOrId: string }> }) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const division = await loadPublicLeagueDivision(chrome.tournament.id);
  if (!division) notFound();
  const stats = divisionStatsView(await loadLeagueStatsInput([division.id]), division.id);
  const { basePath } = chrome;

  return (
    <>
      <LeagueChrome chrome={chrome} activeTab="statistics" />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        <StatsTables stats={stats} scope="division" teamHref={(team) => `${basePath}/teams/${team.id}`} />
      </div>
    </>
  );
}
