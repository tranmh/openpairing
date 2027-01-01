/**
 * Random results for a round of encounters (docs/plans/swiss-encounters.md) on
 * a test copy: every single game still to be played is drawn as an ordinary
 * game (`random-results.ts`) with its own colours, a best-of stops once it is
 * decided. Games already entered stay unless `overwrite`. Pure.
 */
import type { GameResult } from "@/generated/prisma/client";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterState, storeEncounterGames } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import type { ResultWrite } from "@/lib/results/encounter-entry";
import { fillRandomResults, isFillable, type RandomFillOptions, type RandomGame } from "./random-results";

export function fillRandomEncounters(
  /** The round's rows as `individualRandomGames` orders them; `result` is the outcome. */
  rows: readonly (RandomGame & { encounterResults?: unknown })[],
  options: RandomFillOptions,
  config: EncounterConfig,
): ResultWrite[] {
  const open = rows
    .filter((row) => isFillable(row, options.overwrite))
    .map((row) => ({ row, games: encounterState(options.overwrite ? null : row.encounterResults, config).games }));
  for (let i = 0; i < config.games; i++) {
    const asPaired = isPairedColour(i + 1);
    const due = open.filter(({ games }) => games[i] === "NOT_PLAYED" && !encounterState(games, config).finished);
    const drawn = fillRandomResults(
      due.map(({ row }) => ({
        id: row.id,
        whiteRating: asPaired ? row.whiteRating : row.blackRating,
        blackRating: asPaired ? row.blackRating : row.whiteRating,
        result: "NOT_PLAYED" as GameResult,
        hasBlack: true,
      })),
      { seed: options.seed + i, drawRate: config.drawsAllowed ? options.drawRate : 0, forfeitRate: options.forfeitRate },
    );
    due.forEach(({ games }, k) => {
      const result = drawn[k].result;
      games[i] = asPaired ? result : mirrorResultForColorSwap(result);
    });
  }
  return open.map(({ row, games }) => ({
    pairingId: row.id,
    result: encounterState(games, config).result,
    encounterResults: storeEncounterGames(games, config.sections),
  }));
}
