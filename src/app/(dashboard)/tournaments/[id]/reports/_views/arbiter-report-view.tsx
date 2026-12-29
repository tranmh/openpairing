import { db } from "@/lib/db";
import { ArbiterReport } from "@/components/reports/arbiter-report";

export async function ArbiterReportView({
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
      _count: { select: { players: true } },
    },
  });

  if (!fullTournament) return null;

  const fideRatedCount = await db.player.count({
    where: { tournamentId, ratingInternational: { gt: 0 } },
  });

  const { _count, ...tournamentData } = fullTournament;

  return (
    <ArbiterReport
      tournament={tournamentData}
      playerCount={_count.players}
      fideRatedCount={fideRatedCount}
    />
  );
}
