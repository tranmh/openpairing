import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { loadMyLeagueRoles } from "@/lib/league/officials";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("captain");
  return { title: buildPageTitle({ page: t("myTitle") }) };
}

/**
 * "My teams" (docs/plans/team-leagues.md, Phase 5): the teams the signed-in
 * user is an official of and the clubs they administer. Any account (a
 * captain is typically a player account).
 */
export default async function MyLeaguePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/league/my");
  const t = await getTranslations("captain");
  const mine = await loadMyLeagueRoles(session.user.id);
  return (
    <ContentWrapper>
      <h1 className="mb-6 text-2xl font-bold">{t("myTitle")}</h1>
      <section className="bg-form-card" aria-labelledby="my-teams">
        <h4 id="my-teams">{t("myTeams")}</h4>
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
      {mine.clubs.length > 0 && (
        <section className="bg-form-card mt-6" aria-labelledby="my-clubs">
          <h4 id="my-clubs">{t("myClubs")}</h4>
          <ul className="space-y-1 text-sm" data-testid="my-clubs">
            {mine.clubs.map((c) => (
              <li key={c.id}>
                <Link href={`/league/my/clubs/${c.id}`} className="font-medium hover:underline">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ContentWrapper>
  );
}
