/**
 * The single games of an encounter, for everything that rates or counts games
 * and not encounters: DWZ, Elo, performance, games with black.
 *
 * Colours alternate: game 1 as paired, game 2 reversed, and so on. The stored
 * results are read from the row's white player's side, so a reversed game is
 * mirrored here.
 */
import type { GameResult } from "@/generated/prisma/client";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import { encounterGameFormats, parseEncounterResults } from "./games";

/** Whether the row's white player also has white in this game (1-based). */
export function isPairedColour(game: number): boolean {
  return game % 2 === 1;
}

/** The row with its players changed over (ids and, where loaded, the player rows). */
function reversed<P extends { whitePlayerId: string | null; blackPlayerId: string | null }>(pairing: P, result: GameResult): P {
  const players = pairing as { whitePlayer?: unknown; blackPlayer?: unknown };
  return {
    ...pairing,
    ...("whitePlayer" in pairing || "blackPlayer" in pairing
      ? { whitePlayer: players.blackPlayer, blackPlayer: players.whitePlayer }
      : {}),
    whitePlayerId: pairing.blackPlayerId,
    blackPlayerId: pairing.whitePlayerId,
    result: mirrorResultForColorSwap(result),
  };
}

/**
 * The games of one pairing with their actual colours, open ones left out. An
 * ordinary pairing (and a bye) is returned as it is.
 */
export function expandEncounter<
  P extends { whitePlayerId: string | null; blackPlayerId: string | null; result: string; encounterResults?: unknown },
>(pairing: P): P[] {
  const games = parseEncounterResults(pairing.encounterResults);
  if (!games || pairing.blackPlayerId === null) return [pairing];
  // With sections every game says its format, so it is rated in the right list.
  const formats = encounterGameFormats(pairing.encounterResults);
  return games.flatMap((result, i) => {
    if (result === "NOT_PLAYED") return [];
    return [{ ...(isPairedColour(i + 1) ? { ...pairing, result } : reversed(pairing, result)), ...formats[i] }];
  });
}
