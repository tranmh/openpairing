import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { db } from "@/lib/db";
import { loadChromeData } from "@/lib/public/chrome-data";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { loadPublicTeamPage } from "@/lib/league/public-team-load";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { forfeitsCell } from "@/components/league/public/stats-tables";
import { CalendarLinks, FixtureTable } from "@/components/league/match-facts/fixture-table";

type Params = { slugOrId: string; teamId: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slugOrId, teamId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  // The metadata of a page that answers 404 names nothing (review m8): a league division and a team of it only.
  if (!tournament || !(await loadPublicLeagueDivision(tournament.id))) return {};
  const team = await db.team.findFirst({ where: { id: teamId, tournamentId: tournament.id }, select: { name: true } });
  if (!team) return {};
  return { title: buildPageTitle({ page: team.name, contexts: tournamentContexts(tournament) }) };
}

/**
 * A team of a league division (docs/plans/team-leagues.md, Phase 6): its
 * place in the public table, its squad with appearances, points, percentage
 * and performance (the division statistics' rules), its fixtures with
 * results and its calendar feed. League divisions only; 404 otherwise.
 */
export default async function PublicLeagueTeamPage({ params }: { params: Promise<Params> }) {
  const { slugOrId, teamId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const division = await loadPublicLeagueDivision(chrome.tournament.id);
  if (!division) notFound();
  const page = await loadPublicTeamPage(division, teamId);
  if (!page) notFound();
  const t = await getTranslations("leaguePublic");
  const ts = await getTranslations("standings");
  const format = await getFormat();
  const { basePath } = chrome;
  const event = chrome.event;
  const clubHref = page.team.clubId && event ? `/public/events/${event.slug}/clubs/${page.team.clubId}` : null;

  return (
    <>
      <LeagueChrome chrome={chrome} activeTab="division" />
      <div className="mx-auto max-w-6xl space-y-8" style={{ padding: "24px 32px" }}>
        <header data-testid="team-header">
          <h2 className="bg-h2">
            {page.team.name}
            {page.team.withdrawn && <span className="text-muted-foreground" style={{ fontSize: "0.875rem", marginLeft: 8 }}>({ts("withdrawn")})</span>}
          </h2>
          {page.team.clubName && (
            <p className="text-sm">
              {t("club")}:{" "}
              {clubHref ? (
                <Link href={clubHref} className="hover:underline">
                  {page.team.clubName}
                </Link>
              ) : (
                page.team.clubName
              )}
            </p>
          )}
          {page.place && (
            <p className="text-sm" data-testid="team-place">
              <Link href={`${basePath}/division`} className="hover:underline">
                {t("place", {
                  rank: page.place.rank,
                  teams: page.place.teams,
                  mp: format.score(page.place.matchPoints),
                  bp: format.score(page.place.gamePoints),
                })}
              </Link>
              {page.place.afterRound !== null && (
                <span className="text-muted-foreground"> · {t("afterRoundShort", { round: page.place.afterRound })}</span>
              )}
            </p>
          )}
          {(page.tableWhere === "groups" || page.tableWhere === "stages") && (
            <p className="text-sm" data-testid="team-table-elsewhere">
              {page.tableWhere === "groups" ? t("tableInGroups") : t("tableInStages")}{" "}
              <Link href={basePath} className="hover:underline">
                {t("openStandings")}
              </Link>
            </p>
          )}
        </header>

        <section aria-labelledby="squad-heading" data-testid="team-squad">
          <h2 id="squad-heading" className="bg-h2" style={{ marginBottom: 10 }}>
            {t("squadTitle")}
          </h2>
          {page.squad.length === 0 ? (
            <div className="bg-empty">
              <h3>{t("noSquad")}</h3>
            </div>
          ) : (
            <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
              <table className="bg-table">
                <thead>
                  <tr>
                    {!page.lineupDivision && <th scope="col" className="num">{t("board")}</th>}
                    <th scope="col">{t("player")}</th>
                    <th scope="col" className="right">{t("rating")}</th>
                    <th scope="col" className="right" title={t("appearancesName")}>{t("appearances")}</th>
                    <th scope="col" className="right" title={t("gamesName")}>{t("games")}</th>
                    <th scope="col" className="right">{t("points")}</th>
                    <th scope="col" className="right">%</th>
                    <th scope="col" className="right" title={t("forfeitsName")}>{t("forfeits")}</th>
                    <th scope="col" className="right" title={t("performanceName")}>{t("performance")}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.squad.map((p) => (
                    <tr key={p.playerId} data-testid="squad-row" className={p.active ? undefined : "row-withdrawn"}>
                      {!page.lineupDivision && <td className="num">{p.rosterBoard ?? <span title={t("substitute")}>{t("substituteShort")}</span>}</td>}
                      <th scope="row" style={{ textAlign: "start", fontWeight: 600 }}>
                        {p.title && <span style={{ marginRight: 4 }}>{p.title}</span>}
                        {p.name}
                      </th>
                      <td className="num right">{p.rating > 0 ? p.rating : "–"}</td>
                      <td className="num right">{p.stats?.appearances ?? 0}</td>
                      <td className="num right">{p.stats?.games ?? 0}</td>
                      <td className="num right">
                        {p.stats ? format.score(p.stats.points) : "–"}
                        {p.stats?.official && (
                          <sup title={t("officialMark")} className="text-muted-foreground">
                            <span aria-hidden="true">†</span>
                            <span className="sr-only">{t("officialMark")}</span>
                          </sup>
                        )}
                      </td>
                      <td className="num right">{p.stats?.percentage == null ? "–" : format.number(p.stats.percentage, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                      <td className="num right">
                        {p.stats ? forfeitsCell(p.stats) : "–"}
                      </td>
                      <td className="num right">{p.stats?.performance ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-muted-foreground">{page.lineupDivision ? t("squadFootnoteLineups") : t("squadFootnote")}</p>
        </section>

        <section aria-labelledby="team-fixtures-heading" data-testid="team-fixtures">
          <h2 id="team-fixtures-heading" className="bg-h2" style={{ marginBottom: 10 }}>
            {t("fixturesTitle")}
          </h2>
          <div className="print:hidden" style={{ marginBottom: 8 }}>
            <CalendarLinks
              path={`/api/public/tournaments/${division.publicSlug ?? division.id}/teams/${page.team.id}/ical`}
              baseUrl={getServerBaseUrl()}
            />
          </div>
          <div style={{ overflow: "auto" }}>
            <FixtureTable
              fixtures={page.fixtures}
              showDivision={false}
              hrefForRound={(f) => `${basePath}/pairings?round=${f.roundNumber}`}
              hrefForMatch={(f) => `${basePath}/matches/${f.teamPairingId}`}
              hrefForTeam={(id) => `${basePath}/teams/${id}`}
            />
          </div>
        </section>
      </div>
    </>
  );
}
