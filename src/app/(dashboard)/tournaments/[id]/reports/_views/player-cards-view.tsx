import { db } from "@/lib/db";
import { PlayerCardsReport } from "@/components/reports/player-cards-report";
import { buildPlayerCards } from "@/lib/reports/report-data";
import type { ReportTournamentInfo } from "@/lib/reports/types";

export async function PlayerCardsView({
  tournament,
  tournamentId,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
}) {
  const fullTournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { ratedFide: true },
  });

  const ratedFide = fullTournament?.ratedFide ?? false;

  // All players (active + withdrawn): games against a player who withdrew
  // later are norm games, and a withdrawn player who played keeps a card.
  const allPlayers = await db.player.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingInternational: true,
      ratingNational: true,
      dwzIndex: true,
      fideId: true,
      nationalId: true,
      federation: true,
      club: true,
      birthDate: true,
      sex: true,
      startingRank: true,
      active: true,
    },
  });

  const rounds = await db.round.findMany({
    where: { tournamentId },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        include: {
          whitePlayer: {
            select: { id: true, name: true, ratingInternational: true },
          },
          blackPlayer: {
            select: { id: true, name: true, ratingInternational: true },
          },
        },
      },
    },
  });

  const cards = buildPlayerCards(allPlayers, rounds, ratedFide);

  return <PlayerCardsReport tournament={tournament} cards={cards} />;
}
