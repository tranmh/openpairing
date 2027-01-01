import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { StatusKind } from "@/components/board-grid";
import { PageRefresher } from "@/components/public/page-refresher";
import { StagesPanel } from "@/components/follow-up/stages-panel";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { db } from "@/lib/db";
import { loadFollowUps } from "@/lib/follow-up/load";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  const t = await getTranslations("tournamentNav");
  return { title: buildPageTitle({ page: t("stages"), contexts: tournamentContexts(tournament) }) };
}

/** Further stages and who goes where (docs/plans/follow-up-stages-and-wam-groups.md). */
export default async function StagesPage({ params }: Props) {
  const { id } = await params;
  const access = await requireTournamentPage(id);
  if (!access.canAccessConfig) redirect(`/tournaments/${id}`);
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true, name: true, type: true, status: true, publicSlug: true, rounds: true, timeControlType: true, federation: true,
      registrationOpen: true, checkInEnabled: true, _count: { select: { players: true, teams: true } },
    },
  });
  const view = tournament && (await loadFollowUps(id));
  if (!tournament || !view) notFound();
  return (
    <>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={view.team ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        {/* Before the transfer every result may change who goes where. */}
        {!view.finals.some((f) => f.filledAt) && <PageRefresher />}
        <StagesPanel tournamentId={id} view={view} />
      </div>
    </>
  );
}
