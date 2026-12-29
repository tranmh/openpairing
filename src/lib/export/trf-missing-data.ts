// src/lib/export/trf-missing-data.ts
import { selectReportedPlayers } from "@/lib/player-participation";
import { hasLatinTrfName, validFederation, type TrfPlayer, type TrfRound } from "./trf-export";

/**
 * Player fields FIDE needs to rate a TRF16 file. Without a birth date, a FIDE
 * ID and a three-letter federation code a player is not rated, so the export
 * button warns the arbiter before downloading. `name`: a name without any
 * Latin letter (written in another script only) is written blank — FIDE
 * needs the Latin spelling. Order is the display order.
 */
export const TRF_REQUIRED_PLAYER_FIELDS = ["name", "birthDate", "fideId", "federation"] as const;
export type TrfMissingField = (typeof TRF_REQUIRED_PLAYER_FIELDS)[number];

export interface TrfMissingDataPlayer {
  id: string;
  name: string;
  startingRank: number;
  missing: TrfMissingField[];
}

export interface TrfMissingDataReport {
  /**
   * The tournament is FIDE-rated (`Tournament.ratedFide`). When it is not,
   * FIDE rates nobody in it whatever the file holds, so nothing is reported
   * missing (altbach-day FINDING-40: a school tournament was warned before
   * every TRF download).
   */
  fideRated: boolean;
  /** Players written to the file (the denominator for the warning). */
  playerCount: number;
  /** Per field: how many exported players lack it. */
  counts: Record<TrfMissingField, number>;
  /** Exported players lacking at least one field, by starting rank. */
  players: TrfMissingDataPlayer[];
}

/** A FIDE ID is a positive number; blank, `0` or free text is no ID. */
function hasFideId(fideId: string | null): boolean {
  const value = fideId?.trim() ?? "";
  return /^\d+$/.test(value) && !/^0+$/.test(value);
}

function missingFields(player: TrfPlayer): TrfMissingField[] {
  const missing: TrfMissingField[] = [];
  if (!hasLatinTrfName(player.name)) missing.push("name");
  if (!player.birthDate) missing.push("birthDate");
  if (!hasFideId(player.fideId)) missing.push("fideId");
  // Same rule the writer applies: a federation it would drop is missing.
  if (!validFederation(player.federation)) missing.push("federation");
  return missing;
}

/**
 * Check the players `buildTrfExport` would write (active, or withdrawn but
 * paired in an exported round) for the fields FIDE needs — only for a
 * FIDE-rated tournament (`fideRated`); otherwise nobody is listed.
 */
export function findTrfMissingData(
  players: TrfPlayer[],
  rounds: TrfRound[],
  opts: { fideRated: boolean },
): TrfMissingDataReport {
  const reported = selectReportedPlayers(
    players,
    rounds.flatMap((round) => round.pairings),
  ).sort((a, b) => a.startingRank - b.startingRank);

  const counts: Record<TrfMissingField, number> = { name: 0, birthDate: 0, fideId: 0, federation: 0 };
  if (!opts.fideRated) {
    return { fideRated: false, playerCount: reported.length, counts, players: [] };
  }
  const incomplete: TrfMissingDataPlayer[] = [];
  for (const player of reported) {
    const missing = missingFields(player);
    if (missing.length === 0) continue;
    for (const field of missing) counts[field] += 1;
    incomplete.push({
      id: player.id,
      name: player.name,
      startingRank: player.startingRank,
      missing,
    });
  }

  return { fideRated: true, playerCount: reported.length, counts, players: incomplete };
}
