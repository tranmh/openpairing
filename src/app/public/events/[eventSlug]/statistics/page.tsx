import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { loadPublicDivisions, loadPublicSeason, loadSeasonStatsInput } from "@/lib/league/season-hub-load";
import { seasonStatsView } from "@/lib/league/player-stats-view";
import { sortDivisions } from "@/lib/league/season";
import { StatsTables } from "@/components/league/public/stats-tables";
import { LeagueOnlineOnly, leagueSeasonPagesOffline } from "@/components/league/public/online-only";

export async function generateMetadata({ params }: { params: Promise<{ eventSlug: string }> }): Promise<Metadata> {
  const { eventSlug } = await params;
  const season = await loadPublicSeason(eventSlug);
  if (!season) return {};
  const t = await getTranslations("leaguePublic");
  return { title: buildPageTitle({ page: t("seasonStatisticsTitle"), contexts: [season.name] }) };
}

/**
 * A league season's player statistics across its published divisions
 * (docs/plans/team-leagues.md, Phase 6): top scorers and best percentage
 * over every division (a person who played in two divisions is one line),
 * with links to each division's own statistics (best per board, its own
 * minimum games). League seasons only; 404 otherwise.
 */
export default async function PublicSeasonStatisticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventSlug: string }>;
  searchParams: Promise<{ scorers?: string; percentage?: string }>;
}) {
  const { eventSlug } = await params;
  const sp = await searchParams;
  // The offline binary holds single divisions, not the season: online only.
  if (leagueSeasonPagesOffline()) return <LeagueOnlineOnly />;
  const season = await loadPublicSeason(eventSlug);
  if (!season) notFound();
  const t = await getTranslations("leaguePublic");
  const [divisions, input] = await Promise.all([loadPublicDivisions(season.id), loadSeasonStatsInput(season.id)]);
  // A season's lists are paged (review m3): `?scorers=` / `?percentage=` name the page of each.
  const pages = { topScorers: Number(sp.scorers ?? 1), bestPercentage: Number(sp.percentage ?? 1) };
  const stats = seasonStatsView(input, { pages });
  const slugOf = new Map(divisions.map((d) => [d.id, d.publicSlug ?? d.id]));
  const seasonKey = season.publicSlug ?? season.id;

  return (
    <div className="mx-auto max-w-6xl space-y-6" style={{ padding: "24px 32px" }}>
      <p className="text-sm print:hidden">
        <Link href={`/public/events/${seasonKey}`} className="hover:underline">
          ← {season.name}
        </Link>
      </p>
      <h1 className="bg-h2">{t("seasonStatisticsTitle")}</h1>
      <nav aria-label={t("divisionStatisticsNav")} className="flex flex-wrap gap-4 text-sm print:hidden" data-testid="season-stats-divisions">
        {sortDivisions(divisions).map((d) => (
          <Link key={d.id} href={`/public/tournaments/${d.publicSlug ?? d.id}/statistics`} className="hover:underline">
            {d.name}
          </Link>
        ))}
      </nav>
      <StatsTables
        stats={stats}
        scope="season"
        pageHref={(list, page) => {
          const next = { scorers: stats.pages?.topScorers.page ?? 1, percentage: stats.pages?.bestPercentage.page ?? 1 };
          if (list === "topScorers") next.scorers = page;
          else next.percentage = page;
          return `/public/events/${seasonKey}/statistics?scorers=${next.scorers}&percentage=${next.percentage}`;
        }}
        teamHref={(team) => {
          const slug = slugOf.get(team.tournamentId);
          return slug ? `/public/tournaments/${slug}/teams/${team.id}` : null;
        }}
      />
    </div>
  );
}
