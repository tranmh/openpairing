import { db } from "@/lib/db";
import { isTeamTournament } from "@/lib/tournament-types";
import type { GameResult } from "@/generated/prisma/client";
import { FideRatingReportView } from "@/components/reports/fide-rating-report";
import {
  buildFideRatingReport,
  type FideRatingReportGameInput,
} from "@/lib/export/fide-rating-report";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isOtherFormat } from "@/lib/match-format/sections";
import type { ReportTournamentInfo } from "@/lib/reports/types";

export async function FideRatingReportSection({
  tournament,
  tournamentId,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
}) {
  // Same data shape as GET /api/tournaments/[id]/export/rating-report — the
  // builder (buildFideRatingReport) is the single source of the numbers.
  const fullTournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      federation: true,
      timeControl: true,
      timeControlType: true,
      // All players (active + withdrawn) — see the export route.
      players: {
        orderBy: { startingRank: "asc" },
        select: {
          id: true,
          name: true,
          fideId: true,
          federation: true,
          ratingInternational: true,
          ratingInternationalAtStart: true,
          kFactor: true,
          active: true,
        },
      },
      roundsList: {
        // Knockout tiebreak sub-rounds (rapid / blitz / Armageddon) are not
        // rated with the tournament's games (as `buildRatingReportData`).
        where: { status: "COMPLETED", koTiebreakStage: null },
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
          teamPairings: {
            select: {
              gameFormat: true,
              boardPairings: {
                select: {
                  whitePlayerId: true,
                  blackPlayerId: true,
                  result: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!fullTournament) return null;

  // FIDE rates game-by-game: team types feed board-level games, individual
  // types their pairings — one flat game list either way.
  const isTeam = isTeamTournament(fullTournament.type);
  const games: FideRatingReportGameInput[] = [];
  for (const round of fullTournament.roundsList) {
    if (isTeam) {
      for (const teamPairing of round.teamPairings) {
        if (isOtherFormat(teamPairing, fullTournament.timeControlType)) continue;
        for (const board of teamPairing.boardPairings) {
          games.push({
            roundNumber: round.roundNumber,
            whitePlayerId: board.whitePlayerId,
            blackPlayerId: board.blackPlayerId,
            result: board.result as GameResult,
          });
        }
      }
    } else {
      for (const pairing of round.pairings.flatMap(expandEncounter)) {
        if (isOtherFormat(pairing, fullTournament.timeControlType)) continue;
        games.push({
          roundNumber: round.roundNumber,
          whitePlayerId: pairing.whitePlayerId,
          blackPlayerId: pairing.blackPlayerId,
          result: pairing.result as GameResult,
        });
      }
    }
  }

  const report = buildFideRatingReport(
    {
      name: tournament.name,
      federation: fullTournament.federation,
      location: tournament.location,
      dateFrom: tournament.dateFrom,
      dateTo: tournament.dateTo,
      timeControl: fullTournament.timeControl,
      timeControlType: fullTournament.timeControlType,
    },
    fullTournament.players.map((player) => ({
      id: player.id,
      name: player.name,
      fideId: player.fideId,
      federation: player.federation,
      // Ro is the start-of-tournament snapshot where one exists.
      rating: resolveStartRating(
        player.ratingInternationalAtStart,
        player.ratingInternational,
      ),
      kFactor: player.kFactor,
      active: player.active,
    })),
    games,
  );

  return <FideRatingReportView tournament={tournament} report={report} />;
}
