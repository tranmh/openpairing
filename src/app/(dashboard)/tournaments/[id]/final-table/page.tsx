import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { StatusKind } from "@/components/board-grid";
import { FinalTable } from "@/components/follow-up/final-table";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { db } from "@/lib/db";
import { loadFinalTable } from "@/lib/follow-up/final-table";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tournament = await getTournamentMeta((await params).id);
  if (!tournament) return {};
  const t = await getTranslations("followUp");
  return { title: buildPageTitle({ page: t("finalTable"), contexts: tournamentContexts(tournament) }) };
}

/** The final table over all stages of the tournament. */
export default async function FinalTablePage({ params }: Props) {
  const { id } = await params;
  await requireTournamentPage(id);
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { id: true, name: true, type: true, status: true, publicSlug: true, rounds: true, timeControlType: true, federation: true, registrationOpen: true, checkInEnabled: true, _count: { select: { players: true } } },
  });
  if (!tournament || !(await loadFinalTable(id, false))) notFound();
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
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <FinalTable tournamentId={id} surface="dashboard" />
      </div>
    </>
  );
}
