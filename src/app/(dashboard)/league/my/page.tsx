import { loadClubsWithJoinRequests } from "@/lib/clubs/join-requests";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { ClubKindBadge } from "@/components/clubs/club-kind-badge";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { loadMyLeagueRoles } from "@/lib/league/officials";
import { loadMyClubs } from "@/lib/club-rating/load";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";

export async function generateMetadata(): Promise<Metadata> {
  const tr = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: tr("myClubs") }) };
}

/**
 * "My teams" (docs/plans/team-leagues.md, Phase 5): the teams the signed-in
 * user is an official of and the clubs they administer. Any account (a
 * captain is typically a player account).
 */
export default async function MyLeaguePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/league/my");
  await requireCurrentLeagueSession();
  const t = await getTranslations("captain");
  const tr = await getTranslations("clubRating");
  const tl = await getTranslations("league");
  const [mine, clubs, waiting] = await Promise.all([loadMyLeagueRoles(session.user.id), loadMyClubs(session.user.id), loadClubsWithJoinRequests(session.user.id)]);
  const tj = await getTranslations("clubJoin");
  return (
    <ContentWrapper>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{tr("myClubs")}</h1>
        <Link href="/league/clubs/new" className="bg-btn acc" data-testid="my-club-new">
          {tl("clubs.create")}
        </Link>
      </div>
      {waiting.length > 0 && (
        <section className="bg-form-card mb-6" aria-labelledby="my-join-requests">
          <h2 id="my-join-requests">{tj("title")}</h2>
          <ul className="space-y-1 text-sm" data-testid="my-join-requests">
            {waiting.map((c) => (
              <li key={c.id}>
                <Link href={`/league/my/clubs/${c.id}/rating/settings`} className="font-medium hover:underline">
                  {c.name}: {tj("open", { count: c.open })}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="bg-form-card" aria-labelledby="my-teams">
        <h2 id="my-teams">{t("myTeams")}</h2>
        {mine.teams.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="my-teams-empty">
            {t("myTeamsEmpty")}
          </p>
        ) : (
          <ul className="space-y-1 text-sm" data-testid="my-teams">
            {mine.teams.map((team) => (
              <li key={team.id}>
                <Link href={`/league/my/teams/${team.id}`} className="font-medium hover:underline">
                  {team.name}
                </Link>
                {" — "}
                {team.division.name}
                {team.season?.label ? ` (${team.season.label})` : ""}
                {" · "}
                {team.roles.map((r) => t(`role.${r}`)).join(", ")}
              </li>
            ))}
          </ul>
        )}
      </section>
      {clubs.length > 0 && (
        <section className="bg-form-card mt-6" aria-labelledby="my-club-areas">
          <h2 id="my-club-areas">{tr("myClubs")}</h2>
          <ul className="space-y-1 text-sm" data-testid="my-club-areas">
            {clubs.map((c) => (
              <li key={c.id}>
                <Link href={`/league/my/clubs/${c.id}/tournaments`} className="font-medium hover:underline">
                  {c.name}
                </Link>{" "}
                <ClubKindBadge kind="group" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {mine.clubs.length > 0 && (
        <section className="bg-form-card mt-6" aria-labelledby="my-clubs">
          <h2 id="my-clubs">{t("myClubs")}</h2>
          <ul className="space-y-1 text-sm" data-testid="my-clubs">
            {mine.clubs.map((c) => (
              <li key={c.id}>
                <Link href={`/league/my/clubs/${c.id}`} className="font-medium hover:underline">
                  {c.name}
                </Link>{" "}
                <ClubKindBadge kind="group" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </ContentWrapper>
  );
}
