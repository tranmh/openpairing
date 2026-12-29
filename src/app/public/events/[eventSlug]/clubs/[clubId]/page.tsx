import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { clubFixtures, fixtureJson } from "@/lib/league/fixtures";
import { loadPublicClubFixtures } from "@/lib/league/fixtures-public";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { CalendarLinks, FixtureTable } from "@/components/league/match-facts/fixture-table";
import { loadClubStatsInput, loadPublicSeasonClub } from "@/lib/league/season-hub-load";
import { seasonStatsView } from "@/lib/league/player-stats-view";
import { StatsTables } from "@/components/league/public/stats-tables";
import { LeagueOnlineOnly, leagueSeasonPagesOffline } from "@/components/league/public/online-only";

export async function generateMetadata({ params }: { params: Promise<{ eventSlug: string; clubId: string }> }): Promise<Metadata> {
  const { eventSlug, clubId } = await params;
  const loaded = await loadPublicClubFixtures(eventSlug, clubId);
  if (!loaded) return {};
  return { title: buildPageTitle({ page: loaded.club.name, contexts: [loaded.event.name] }) };
}

/**
 * A club across a season's published divisions (docs/plans/team-leagues.md,
 * Phase 3 fixtures; Phase 6 teams, venues and statistics): its teams with
 * their divisions (linked to the team pages), its venues, its players'
 * statistics across its teams, and every match of its teams in calendar
 * order, `?homeOnly=1` its home matches only, with the calendar feed
 * (webcal subscription and .ics download) of either list.
 */
export default async function PublicClubFixturesPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventSlug: string; clubId: string }>;
  searchParams: Promise<{ homeOnly?: string }>;
}) {
  const { eventSlug, clubId } = await params;
  const homeOnly = (await searchParams).homeOnly === "1";
  // The offline binary carries no club directory and no season (Phase 6): online only.
  if (leagueSeasonPagesOffline()) return <LeagueOnlineOnly />;
  const loaded = await loadPublicClubFixtures(eventSlug, clubId);
  if (!loaded) notFound();
  const { event, club, fixtures } = loaded!;
  const t = await getTranslations("fixtures");
  const seasonKey = event.publicSlug ?? event.id;
  const pagePath = `/public/events/${seasonKey}/clubs/${club.id}`;
  const icalPath = `/api/public/events/${seasonKey}/clubs/${club.id}/ical${homeOnly ? "?homeOnly=1" : ""}`;
  const shown = clubFixtures(fixtures, club.id, { homeOnly }).map((f) => fixtureJson(f, { remarks: "public", publicView: true }));
  const details = await loadPublicSeasonClub(event.id, club.id, fixtures);
  // Only the club's teams' boards (review m3), not the season's.
  const stats = seasonStatsView(await loadClubStatsInput(details?.teams ?? []), { clubId: club.id });
  const tl = await getTranslations("leaguePublic");
  const teamHref = (team: { id: string; tournamentId: string }) => {
    const d = details?.teams.find((x) => x.id === team.id)?.tournament;
    return d ? `/public/tournaments/${d.publicSlug ?? d.id}/teams/${team.id}` : null;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4" style={{ padding: "24px 32px" }}>
      <p className="text-sm">
        <Link href={`/public/events/${seasonKey}`} className="hover:underline">
          ← {event.name}
        </Link>
      </p>
      <h1 className="bg-h2" data-testid="club-name">{club.name}</h1>
      <nav aria-label={t("homeFilter")} className="flex flex-wrap gap-4 text-sm print:hidden" data-testid="club-home-filter">
        <Link href={pagePath} className={homeOnly ? "hover:underline" : "font-semibold"} aria-current={homeOnly ? undefined : "page"}>
          {t("allMatches")}
        </Link>
        <Link href={`${pagePath}?homeOnly=1`} className={homeOnly ? "font-semibold" : "hover:underline"} aria-current={homeOnly ? "page" : undefined}>
          {t("homeOnly")}
        </Link>
      </nav>
      {details && (
        <section aria-labelledby="club-teams-heading" data-testid="club-teams">
          <h2 id="club-teams-heading" className="bg-h3" style={{ marginBottom: 6 }}>
            {tl("clubTeamsTitle")}
          </h2>
          <ul className="text-sm">
            {details.teams.map((team) => (
              <li key={team.id} data-testid="club-team">
                <Link href={`/public/tournaments/${team.tournament.publicSlug ?? team.tournament.id}/teams/${team.id}`} className="font-medium hover:underline">
                  {team.name}
                </Link>{" "}
                <span className="text-muted-foreground">
                  ·{" "}
                  <Link href={`/public/tournaments/${team.tournament.publicSlug ?? team.tournament.id}/division`} className="hover:underline">
                    {team.tournament.name}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
          {details.website && (
            <p className="text-sm" style={{ marginTop: 6 }}>
              <a href={details.website} rel="noopener noreferrer nofollow" className="hover:underline">
                {tl("clubWebsite")}
              </a>
            </p>
          )}
          {details.venues.length > 0 && (
            <>
              <h2 className="bg-h3" style={{ marginTop: 12, marginBottom: 6 }}>
                {tl("venuesTitle")}
              </h2>
              <ul className="text-sm" data-testid="club-venues">
                {details.venues.map((v) => (
                  <li key={v.id}>
                    {v.number}. {[v.name, v.address, v.city].filter(Boolean).join(", ")}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <h2 className="bg-h3">{t("title")}</h2>
      <CalendarLinks path={icalPath} baseUrl={getServerBaseUrl()} />
      <FixtureTable
        fixtures={shown}
        showDivision
        hrefForRound={(f) => `/public/tournaments/${f.tournamentSlug ?? f.tournamentId}/pairings?round=${f.roundNumber}`}
        hrefForMatch={(f) => `/public/tournaments/${f.tournamentSlug ?? f.tournamentId}/matches/${f.teamPairingId}`}
        hrefForTeam={(id, f) => `/public/tournaments/${f.tournamentSlug ?? f.tournamentId}/teams/${id}`}
      />
      <section aria-labelledby="club-stats-heading" style={{ marginTop: 24 }}>
        <h2 id="club-stats-heading" className="bg-h2" style={{ marginBottom: 10 }}>
          {tl("clubStatisticsTitle")}
        </h2>
        <StatsTables stats={stats} scope="club" teamHref={teamHref} />
      </section>
    </div>
  );
}
