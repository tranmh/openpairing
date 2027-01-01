import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { StatusKind } from "@/components/board-grid";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { db } from "@/lib/db";
import { SurveyAdmin } from "@/components/survey/survey-admin";
import { loadArbiterSurvey } from "@/lib/survey/store";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";
import { getTournamentAccess } from "@/lib/tournament-access";
import { isTeamTournament } from "@/lib/tournament-types";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("survey"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** The survey after the tournament (docs/plans/score-sheets-dwz-surveys-readability.md). */
export default async function SurveyAdminPage({ params }: Props) {
  const { id } = await params;
  await requireTournamentPage(id);
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly) redirect(`/tournaments/${id}`);
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, include: { _count: { select: { players: true, teams: true } } } });
  const t = await getTranslations("survey");
  return (
    <div>
      <TournamentHero
        id={id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={isTeamTournament(tournament.type) ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8 grid grid-cols-1 gap-4">
        <h2 className="bg-h2">{t("title")}</h2>
        <p style={{ margin: 0 }}>{t("adminIntro")}</p>
        <SurveyAdmin tournamentId={id} initial={await loadArbiterSurvey(id)} completed={tournament.status === "COMPLETED"} />
      </div>
    </div>
  );
}
