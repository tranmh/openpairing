import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { fixtureJson, teamFixtures } from "@/lib/league/fixtures";
import { loadTournamentFixtures } from "@/lib/league/fixtures-load";
import { isTeamSystem } from "@/lib/tournament-types";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { CalendarLinks, FixtureTable } from "@/components/league/match-facts/fixture-table";

export async function generateMetadata({ params }: { params: Promise<{ slugOrId: string }> }): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("fixtures");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: t("title"), contexts: tournamentContexts(tournament) }) };
}

/**
 * The fixture list of a team tournament (docs/plans/team-leagues.md,
 * Phase 3): every match with its date, venue and postponed marker in
 * calendar order; `?team=` one team's matches with its calendar feed
 * (webcal subscription and .ics download). Team tournaments only.
 */
export default async function PublicFixturesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{ team?: string }>;
}) {
  const { slugOrId } = await params;
  const { team: teamParam } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  if (!isTeamSystem(tournament.type)) notFound();
  const t = await getTranslations("fixtures");
  const teams = await db.team.findMany({ where: { tournamentId: tournament.id }, orderBy: { startingRank: "asc" }, select: { id: true, name: true } });
  const team = teamParam ? teams.find((x) => x.id === teamParam) ?? null : null;
  const all = await loadTournamentFixtures(tournament.id);
  const fixtures = (team ? teamFixtures(all, team.id) : all).map((f) => fixtureJson(f, { remarks: "public", publicView: true }));
  const fixturesPath = `${basePath}/fixtures`;

  return (
    <>
      <PublicTournamentChrome
        activeTab="pairings"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}
        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl space-y-4" style={{ padding: "24px 32px" }}>
        <h2 className="bg-h2">
          {t("title")}
          {team ? ` · ${team.name}` : ""}
        </h2>
        <nav aria-label={t("teamFilter")} className="flex flex-wrap gap-2 text-sm print:hidden" data-testid="fixture-team-filter">
          <Link href={fixturesPath} className={team ? "hover:underline" : "font-semibold"} aria-current={team ? undefined : "page"}>
            {t("allTeams")}
          </Link>
          {teams.map((x) => (
            <Link
              key={x.id}
              href={`${fixturesPath}?team=${x.id}`}
              className={team?.id === x.id ? "font-semibold" : "hover:underline"}
              aria-current={team?.id === x.id ? "page" : undefined}
            >
              {x.name}
            </Link>
          ))}
        </nav>
        {team && (
          <CalendarLinks path={`/api/public/tournaments/${tournament.publicSlug ?? tournament.id}/teams/${team.id}/ical`} baseUrl={getServerBaseUrl()} />
        )}
        <FixtureTable fixtures={fixtures} showDivision={false} hrefForRound={(f) => `${basePath}/pairings?round=${f.roundNumber}`} />
      </div>
    </>
  );
}
