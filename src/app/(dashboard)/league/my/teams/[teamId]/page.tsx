import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { OfficialsPanel } from "@/components/league/captain/officials-panel";
import { ParticipationCard } from "@/components/league/captain/participation-card";
import { TONE_CLASS, reportTone } from "@/components/league/captain/captain-logic";
import { loadCaptainTeamView } from "@/lib/league/captain-view";
import type { TeamOfficialRoleName } from "@/lib/league/match-report";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("captain");
  return { title: buildPageTitle({ page: t("teamTitle") }) };
}

/** The user's roles on a team (none: not an official of it — the page is a 404). */
async function rolesOf(userId: string, teamId: string): Promise<TeamOfficialRoleName[]> {
  const rows = await db.teamOfficial.findMany({ where: { userId, teamId }, select: { role: true } });
  return rows.map((r) => r.role);
}

/**
 * A team as its officials see it (Phase 5): its season participation
 * (league WTO port, phase 3: a captain / deputy confirms it), its matches
 * with their report state (an entry awaiting this team's answer is marked)
 * and the team's officials (names).
 */
export default async function CaptainTeamPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=/league/my/teams/${teamId}`);
  await requireCurrentLeagueSession();
  const roles = await rolesOf(session.user.id, teamId);
  if (roles.length === 0) notFound();
  const view = await loadCaptainTeamView(teamId, roles);
  if (!view) notFound();
  const t = await getTranslations("captain");
  const format = await getFormat();
  return (
    <ContentWrapper>
      <p className="mb-2 text-sm">
        <Link href="/league/my" className="hover:underline">
          ← {t("myTitle")}
        </Link>
      </p>
      <h1 className="mb-1 text-2xl font-bold">{view.team.name}</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {view.division.name} · {view.roles.map((r) => t(`role.${r}`)).join(", ")}
      </p>
      {!view.division.leagueMode && <p className="mb-4 text-sm" data-testid="captain-not-league-mode">{t("notLeagueMode")}</p>}
      {view.participation && (
        <section className="bg-form-card mb-6" aria-labelledby="team-participation">
          <h2 id="team-participation">{t("participationTitle")}</h2>
          <ParticipationCard teamId={teamId} participation={view.participation} />
        </section>
      )}
      <section className="bg-form-card" aria-labelledby="team-matches">
        <h2 id="team-matches">{t("matchesTitle")}</h2>
        <table className="w-full text-sm" data-testid="captain-team-matches">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1">{t("round")}</th>
              <th className="py-1">{t("date")}</th>
              <th className="py-1">{t("match")}</th>
              <th className="py-1">{t("score")}</th>
              <th className="py-1">{t("reportTitle")}</th>
            </tr>
          </thead>
          <tbody>
            {view.matches.map((m) => (
              <tr key={m.teamPairingId} className="border-t">
                <td className="py-1">{m.roundNumber}</td>
                <td className="py-1">{m.facts.at ? format.dateTime(m.facts.at) : "—"}</td>
                <td className="py-1">
                  {m.away ? (
                    <Link href={`/league/my/teams/${teamId}/matches/${m.teamPairingId}`} className="hover:underline" data-testid="captain-match-link">
                      {m.home.name} – {m.away.name}
                    </Link>
                  ) : (
                    `${m.home.name} – ${t("bye")}`
                  )}
                </td>
                <td className="py-1">{m.away && m.decided ? `${m.homeScore} : ${m.awayScore}` : "–"}</td>
                <td className="py-1">
                  {m.report && m.away && (
                    <span className={`rounded border px-1.5 text-xs ${TONE_CLASS[reportTone(m.report.status)]}`}>
                      {m.report.awaitsYourAnswer ? t("awaitsYourAnswer") : t(`status.${m.report.status}`)}
                    </span>
                  )}
                  {m.openPostponements > 0 && <span className="ml-1 text-xs">{t("postponementOpen")}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="bg-form-card mt-6" aria-labelledby="team-officials">
        <h2 id="team-officials">{t("officialsTitle")}</h2>
        <OfficialsPanel target={{ kind: "team", teamId }} />
      </section>
    </ContentWrapper>
  );
}
