import { z } from "zod";
import { MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";
import { FORCE_COMPLETE_RESULTS } from "@/lib/results/force-complete";

/**
 * Rounds PATCH `{ action: "forceComplete" }`: complete a stuck round. Every
 * game still open gets `result` (default DOUBLE_FORFEIT, 0–0); with open
 * games the request must acknowledge FORCE_COMPLETE_ROUND (`acknowledge` or
 * `?ack=`).
 */
export const forceCompleteRoundSchema = z.object({
  action: z.literal("forceComplete"),
  result: z.enum(FORCE_COMPLETE_RESULTS).optional(),
  acknowledge: z.array(z.string()).optional(),
});

export type ForceCompleteRoundValues = z.infer<typeof forceCompleteRoundSchema>;

/**
 * `game` (from 1) enters one single game of an encounter
 * (docs/plans/swiss-encounters.md); whether the round has encounters is
 * decided by its tournament (src/lib/results/encounter-entry.ts).
 */
export const updateResultsSchema = z.object({
  results: z.array(
    z.object({
      pairingId: z.string().min(1, "Pairing ID is required"),
      game: z.number().int().min(1).max(MAX_ENCOUNTER_GAMES).optional(),
      result: z.enum([
        "WHITE_WIN",
        "BLACK_WIN",
        "DRAW",
        "WHITE_WIN_FORFEIT",
        "BLACK_WIN_FORFEIT",
        "DOUBLE_FORFEIT",
        "DRAW_FORFEIT",
        "NOT_PLAYED",
      ]),
    })
  ).min(1, "At least one result is required"),
});

export type UpdateResultsValues = z.infer<typeof updateResultsSchema>;

export const updateTeamResultsSchema = z.object({
  boardResults: z.array(
    z.object({
      boardPairingId: z.string().min(1, "Board pairing ID is required"),
      result: z.enum([
        "WHITE_WIN",
        "BLACK_WIN",
        "DRAW",
        "WHITE_WIN_FORFEIT",
        "BLACK_WIN_FORFEIT",
        "DOUBLE_FORFEIT",
        "DRAW_FORFEIT",
        "NOT_PLAYED",
      ]),
    })
  ).min(1, "At least one board result is required"),
});

export type UpdateTeamResultsValues = z.infer<typeof updateTeamResultsSchema>;

export const updateBoardPlayersSchema = z.object({
  boardPlayerUpdates: z.array(
    z.object({
      boardPairingId: z.string().min(1, "Board pairing ID is required"),
      whitePlayerId: z.string().min(1, "White player ID is required"),
      blackPlayerId: z.string().min(1, "Black player ID is required"),
    })
  ).min(1, "At least one board player update is required"),
});

export type UpdateBoardPlayersValues = z.infer<typeof updateBoardPlayersSchema>;
