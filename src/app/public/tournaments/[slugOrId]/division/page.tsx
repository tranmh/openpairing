import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadDivisionView, loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { DivisionTableView } from "@/components/league/public/division-table";
import { DivisionProgressView } from "@/components/league/public/division-progress";
import { MatchDaysView } from "@/components/league/public/match-days";

export async function generateMetadata({ params }: { params: Promise<{ slugOrId: string }> }): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("leaguePublic");
  const tournament = await getPublicTournamentMeta(slugOrId);
  // A page that answers 404 (not a league division) names nothing (review m8).
  if (!tournament || !(await loadPublicLeagueDivision(tournament.id))) return {};
  return { title: buildPageTitle({ page: t("divisionTitle"), contexts: tournamentContexts(tournament) }) };
}

/**
 * A league division's public page (docs/plans/team-leagues.md, Phase 6): the
 * combined table and crosstable with zones, tiebreak names, marks and
 * footnotes, the round-by-round progress and the fixtures by match day.
 * League divisions only (a team type in a league season); 404 otherwise, so
 * every other tournament keeps exactly the pages it had.
 */
export default async function PublicDivisionPage({ params }: { params: Promise<{ slugOrId: string }> }) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const division = await loadPublicLeagueDivision(chrome.tournament.id);
  if (!division) notFound();
  const t = await getTranslations("leaguePublic");
  const view = await loadDivisionView(division);
  const { basePath } = chrome;

  return (
    <>
      <LeagueChrome chrome={chrome} activeTab="division" />
      <div className="mx-auto max-w-6xl space-y-8" style={{ padding: "24px 32px" }}>
        {view.table ? (
          <DivisionTableView table={view.table} basePath={basePath} />
        ) : view.tableElsewhere ? (
          <div className="bg-empty" data-testid="division-table-elsewhere">
            <h3>{view.tableElsewhere === "stages" ? t("tableInStages") : t("tableInGroups")}</h3>
            <p>
              <Link href={basePath} className="hover:underline">
                {t("openStandings")}
              </Link>
            </p>
          </div>
        ) : (
          <div className="bg-empty" data-testid="division-cup">
            <h3>{t("cupNoTable")}</h3>
            <p>
              <Link href={`${basePath}/bracket`} className="hover:underline">
                {t("openBracket")}
              </Link>
            </p>
          </div>
        )}
        {view.progress && <DivisionProgressView table={view.progress} />}
        <MatchDaysView matchDays={view.matchDays} basePath={basePath} />
        <p className="text-sm print:hidden">
          <Link href={`${basePath}/statistics`} className="hover:underline">
            {t("toStatistics")}
          </Link>
        </p>
      </div>
    </>
  );
}
