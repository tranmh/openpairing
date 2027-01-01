/**
 * A club's tournament without any national or FIDE rating is seeded by the
 * club rating (`createClubTournament` writes the starting rank): there is no
 * rating order its list could be out of.
 */
import { db } from "@/lib/db";

export async function isSeededByClubRating(tournamentId: string, players: readonly { ratingNational: number; ratingInternational: number }[]): Promise<boolean> {
  if (players.some((p) => p.ratingNational > 0 || p.ratingInternational > 0)) return false;
  return (await db.clubTournament.count({ where: { tournamentId } })) > 0;
}
