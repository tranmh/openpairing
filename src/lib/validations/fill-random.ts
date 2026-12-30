import { z } from "zod";

/**
 * `POST /api/tournaments/[id]/rounds/[n]/fill-random` (test copies only,
 * docs/plans/arbiter-flexibility.md, Phase 6). Every field is optional; no
 * body fills the open games with a fresh seed.
 */
export const fillRandomSchema = z.object({
  /** 32-bit seed; the answer returns the one used, so a fill can be repeated. */
  seed: z.number().int().min(0).max(4294967295).optional(),
  /** Share of drawn games (default 0.3). */
  drawRate: z.number().min(0).max(1).optional(),
  /** Share of games won by forfeit (default 0). */
  forfeitRate: z.number().min(0).max(1).optional(),
  /** Knockout rounds: no match ends level (default true there; ignored elsewhere). */
  avoidTies: z.boolean().optional(),
  /** Also replace entered results (never byes). */
  overwrite: z.boolean().optional(),
  /** An administrator confirms: the tournament is real, the results will count. */
  realTournament: z.boolean().optional(),
});

export type FillRandomOptions = z.infer<typeof fillRandomSchema>;
