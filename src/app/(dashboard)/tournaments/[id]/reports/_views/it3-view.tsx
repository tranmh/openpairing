import { db } from "@/lib/db";
import { IT3Report } from "@/components/reports/it3-report";
import { buildStatistics } from "@/lib/reports/statistics";
import { buildNormEligibilities, normAchievers as achievers } from "@/lib/reports/report-data";

export async function IT3View({
  tournamentId,
}: {
  tournamentId: string;
}) {
  const fullTournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      name: true,
      type: true,
      dateFrom: true,
      dateTo: true,
      location: true,
      federation: true,
      timeControl: true,
      timeControlType: true,
      rounds: true,
      chiefArbiter: true,
      chiefArbiterFideId: true,
      deputyChiefArbiter: true,
      arbiters: true,
      ratedFide: true,
    },
  });

  if (!fullTournament) return null;

  const allPlayers = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      name: true,
      title: true,
      ratingInternational: true,
      ratingNational: true,
      federation: true,
      sex: true,
      active: true,
    },
  });

  const stats = buildStatistics(allPlayers);

  const rounds = await db.round.findMany({
    where: { tournamentId, status: "COMPLETED" },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
        },
      },
    },
  });

  // Opponents from the whole roster: games against a player who withdrew
  // later are norm games.
  const normAchievers = achievers(buildNormEligibilities(allPlayers, rounds));

  return (
    <IT3Report
      tournament={fullTournament}
      stats={stats}
      normAchievers={normAchievers}
    />
  );
}
