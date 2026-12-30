/**
 * Who starts in which bracket of a split double elimination before round 1,
 * as the generator will seat them (docs/plans/double-elimination.md). Reads
 * through `db`.
 */
import { db } from "@/lib/db";
import { splitOrder } from "@/lib/pairing/round-generation/knockout-split-start";
import { seedPlayers, toKoSeedingPlayers } from "./seeding";

export interface StartSplit {
  upper: { id: string; name: string }[];
  lower: { id: string; name: string }[];
}

export async function loadStartSplit(tournamentId: string): Promise<StartSplit> {
  const [tournament, players] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: { sortingDisplay: true, unratedHandling: true, unratedDefaultRating: true, koSeedingMethod: true },
    }),
    db.player.findMany({ where: { tournamentId, active: true }, orderBy: { startingRank: "asc" } }),
  ]);
  const seeding = toKoSeedingPlayers(players, tournament.sortingDisplay, tournament);
  // A random draw only places the players inside their bracket: shown by rating.
  const method = tournament.koSeedingMethod === "RANDOM" ? "BY_RATING" : (tournament.koSeedingMethod ?? "BY_RATING");
  const { upper, lower } = splitOrder(players, seedPlayers(seeding, method).map((p) => p.playerId), seeding, method);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const named = (ids: string[]) => ids.map((id) => ({ id, name: nameOf.get(id)! }));
  return { upper: named(upper), lower: named(lower) };
}
