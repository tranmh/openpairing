import { db } from "@/lib/db";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import { NormListReport } from "@/components/reports/norm-list-report";
import {
  buildNormEligibilities,
  sortNormEligibilities,
} from "@/lib/reports/report-data";
import type { ReportTournamentInfo } from "@/lib/reports/types";

export async function NormListView({
  tournament,
  tournamentId,
  columns,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  columns?: LayoutColumn[] | null;
}) {
  // All players (active + withdrawn): games against a player who withdrew
  // later are norm games, and a withdrawn player who played keeps a row.
  const players = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      name: true,
      ratingInternational: true,
      sex: true,
      title: true,
      federation: true,
      active: true,
    },
  });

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

  // Active players plus withdrawn players who played; played games only.
  // Norm achievers first, then by performance rating, descending.
  const eligibilities = sortNormEligibilities(buildNormEligibilities(players, rounds));

  return <NormListReport tournament={tournament} eligibilities={eligibilities} columns={columns} />;
}
