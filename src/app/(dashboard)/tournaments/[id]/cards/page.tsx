import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { StatusKind } from "@/components/board-grid";
import { CardsForm } from "@/components/hall/cards-form";
import { clockRound } from "@/lib/hall/clock-store";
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
  return { title: buildPageTitle({ page: (await getTranslations("cards"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** Name badges and table cards as PDF (docs/plans/tournament-day.md). */
export default async function TournamentCardsPage({ params }: Props) {
  const { id } = await params;
  const access = await requireTournamentPage(id);
  if (access.readOnly) redirect(`/tournaments/${id}`);
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, include: { _count: { select: { players: true, teams: true } } } });
  const [players, rounds, current] = await Promise.all([
    db.player.findMany({ where: { tournamentId: id, active: true }, orderBy: { name: "asc" }, select: { startingRank: true, name: true, club: true } }),
    db.round.findMany({ where: { tournamentId: id, status: { not: "PENDING" } }, orderBy: { roundNumber: "asc" }, select: { roundNumber: true } }),
    clockRound(id),
  ]);
  const numbers = rounds.map((r) => r.roundNumber);
  const t = await getTranslations("cards");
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
        <CardsForm
          tournamentId={id}
          rounds={numbers}
          current={numbers.includes(current) ? current : (numbers.at(-1) ?? null)}
          players={players.map((p) => ({ rank: p.startingRank, name: p.name, club: p.club }))}
        />
      </div>
    </div>
  );
}
