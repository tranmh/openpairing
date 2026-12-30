import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { teamOfficialGrantEnd } from "@/lib/auth-helpers";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { CaptainMatch } from "@/components/league/captain/captain-match";
import { loadCaptainMatchView } from "@/lib/league/captain-view";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("captain");
  return { title: buildPageTitle({ page: t("matchTitle") }) };
}

/**
 * One match of the team for its officials (Phase 5): the report, the lineup,
 * the postponement requests. A match of another team, or a user who is no
 * official of the team: 404. An ended grant reads only (`grantEnded`).
 */
export default async function CaptainMatchPage({ params }: { params: Promise<{ teamId: string; matchId: string }> }) {
  const { teamId, matchId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=/league/my/teams/${teamId}/matches/${matchId}`);
  await requireCurrentLeagueSession();
  const roles = (await db.teamOfficial.findMany({ where: { userId: session.user.id, teamId }, select: { role: true } })).map((r) => r.role);
  if (roles.length === 0) notFound();
  // Final review: an ended grant (withdrawn team, completed division, past
  // season) reads only — the page hides the actions as the API GET does.
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { active: true, tournament: { select: { status: true, event: { select: { nextSeason: { select: { id: true } } } } } } },
  });
  if (!team) notFound();
  const view = await loadCaptainMatchView({ teamId, matchId, roles, userId: session.user.id, grantEnded: teamOfficialGrantEnd(team) });
  if (!view) notFound();
  const t = await getTranslations("captain");
  const format = await getFormat();
  const { match } = view;
  return (
    <ContentWrapper>
      <p className="mb-2 text-sm">
        <Link href={`/league/my/teams/${teamId}`} className="hover:underline">
          ← {t("teamTitle")}
        </Link>
      </p>
      <h1 className="mb-1 text-2xl font-bold">
        {match.home.name} – {match.away?.name ?? t("bye")}
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {view.division.name} · {t("roundN", { round: match.roundNumber })}
        {match.facts?.at ? ` · ${format.dateTime(match.facts.at)}` : ""}
        {match.facts?.venue?.name ? ` · ${match.facts.venue.name}` : ""}
        {` · ${match.homeScore} : ${match.awayScore}`}
      </p>
      <CaptainMatch teamId={teamId} view={view} />
    </ContentWrapper>
  );
}
