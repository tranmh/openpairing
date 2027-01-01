/**
 * Who starts in which bracket of a split double elimination before round 1,
 * as the generator will seat them (docs/plans/double-elimination.md). Reads
 * through `db`.
 */
import { db } from "@/lib/db";
import { splitOrder } from "@/lib/pairing/round-generation/knockout-split-start";
import { seedPlayers, toKoSeedingPlayers } from "./seeding";
import { firstRoundByes } from "./split-start";

export interface StartSplitEntrant {
  id: string;
  name: string;
  /** No opponent in the bracket's first round. */
  bye: boolean;
}

export interface StartSplit {
  upper: StartSplitEntrant[];
  lower: StartSplitEntrant[];
  /** The numbers of the settings; null: half and half. */
  planned: { upper: number | null; lower: number | null };
}

export async function loadStartSplit(tournamentId: string): Promise<StartSplit> {
  const [tournament, players] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: { sortingDisplay: true, unratedHandling: true, unratedDefaultRating: true, koSeedingMethod: true, koUpperStartCount: true, koLowerStartCount: true },
    }),
    db.player.findMany({ where: { tournamentId, active: true }, orderBy: { startingRank: "asc" } }),
  ]);
  const seeding = toKoSeedingPlayers(players, tournament.sortingDisplay, tournament);
  // A random draw only places the players inside their bracket: shown by rating.
  const method = tournament.koSeedingMethod === "RANDOM" ? "BY_RATING" : (tournament.koSeedingMethod ?? "BY_RATING");
  const { upper, lower } = splitOrder(players, seedPlayers(seeding, method).map((p) => p.playerId), seeding, method, tournament.koUpperStartCount);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const named = (ids: string[]) => {
    const byes = new Set(firstRoundByes(ids));
    return ids.map((id) => ({ id, name: nameOf.get(id)!, bye: byes.has(id) }));
  };
  return { upper: named(upper), lower: named(lower), planned: { upper: tournament.koUpperStartCount, lower: tournament.koLowerStartCount } };
}
