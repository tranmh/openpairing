// src/lib/dwz/official/load.ts
//
// Loads one tournament for the DWZ engine test report and evaluates it
// (evaluate-tournament.ts). The rounds are the DWZ XML export's
// (`DWZ_RATED_ROUNDS`): completed, every stage of a pipeline, individual
// pairings and team boards alike, no KO tiebreak sub-round. Every player
// (active and withdrawn): a withdrawn player who played is rated.
import { db } from "@/lib/db";
import { DWZ_RATED_ROUNDS, dwzRatedGames } from "@/lib/dwz/rated-games";
import {
  evaluateOfficialDwz,
  type OfficialDwzAlgorithm,
  type OfficialDwzEvaluation,
} from "./evaluate-tournament";

/**
 * The date ages are taken at: the preview's (src/lib/dwz/loader.ts) — the
 * tournament's first day, else today. A player with a birth date thus always
 * gets an age, as on the player page.
 */
export function officialDwzReferenceDate(
  tournament: { dateFrom: Date | null; dateTo: Date | null },
  now: Date = new Date(),
): Date {
  return tournament.dateFrom ?? now;
}

export async function loadOfficialDwzEvaluation(
  tournamentId: string,
  algorithm: OfficialDwzAlgorithm,
): Promise<OfficialDwzEvaluation | null> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      dateFrom: true,
      dateTo: true,
      players: {
        orderBy: { startingRank: "asc" },
        select: {
          id: true,
          name: true,
          ratingNational: true,
          ratingNationalAtStart: true,
          dwzIndex: true,
          birthDate: true,
        },
      },
      roundsList: DWZ_RATED_ROUNDS,
    },
  });
  if (!tournament) return null;

  return evaluateOfficialDwz(
    {
      referenceDate: officialDwzReferenceDate(tournament),
      players: tournament.players,
      games: dwzRatedGames(tournament.roundsList),
    },
    algorithm,
  );
}
