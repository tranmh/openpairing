import { db } from "@/lib/db";
import { IT1Report } from "@/components/reports/it1-report";
import { buildTitleCertificates } from "@/lib/fide/title-certificate";

export async function IT1View({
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
    },
  });

  if (!fullTournament) return null;

  // All players: games against a withdrawn opponent are norm games.
  const players = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      name: true,
      fideId: true,
      federation: true,
      title: true,
      ratingInternational: true,
      birthDate: true,
      sex: true,
      active: true,
    },
  });

  const rounds = await db.round.findMany({
    where: { tournamentId, status: "COMPLETED" },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
          gameFormat: true,
        },
      },
    },
  });

  const certificates = buildTitleCertificates(
    players,
    rounds.map((r) => ({ roundNumber: r.roundNumber, pairings: r.pairings })),
  );

  return <IT1Report tournament={fullTournament} certificates={certificates} />;
}
