import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { StatusKind } from "@/components/board-grid";
import { HallPage } from "@/components/hall/hall-page";
import { readLayout } from "@/lib/hall/plan";
import { loadHallView, neededBoards } from "@/lib/hall/public-hall";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { db } from "@/lib/db";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";
import { isTeamTournament } from "@/lib/tournament-types";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("hallPlan"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** Where the tables stand, and what the players report (docs/plans/tournament-day.md). */
export default async function TournamentHallPage({ params }: Props) {
  const { id } = await params;
  const access = await requireTournamentPage(id);
  if (access.readOnly) redirect(`/tournaments/${id}`);
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, include: { _count: { select: { players: true, teams: true } } } });
  const view = await loadHallView(id, false);
  const templates = await db.hallPlanTemplate.findMany({ where: { userId: access.userId }, orderBy: { name: "asc" }, select: { id: true, name: true, layout: true } });
  const t = await getTranslations("hallPlan");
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
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <h2 className="bg-h2">{t("title")}</h2>
        <HallPage tournamentId={id} initial={view} needed={await neededBoards(id, view)} templates={templates.map((x) => ({ ...x, layout: readLayout(x.layout) }))} />
      </div>
    </div>
  );
}
