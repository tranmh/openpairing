import { z } from "zod";

/**
 * Payload for the starting-position override endpoint
 * (PUT /api/tournaments/[id]/rounds/[roundNumber]/starting-position).
 *
 * Exactly one of `sp` | `fen` | `redraw` must be present. `pairingId` /
 * `boardPairingId` scope the override to a single game (GAME mode only)
 * and are mutually exclusive. FEN legality (a real Chess960 start) is
 * checked in the route via fenToSp, which also normalizes FEN → SP so
 * storage only ever holds SP numbers.
 */
export const startingPositionOverrideSchema = z
  .object({
    sp: z.number().int().min(0).max(959).optional(),
    fen: z.string().min(1).max(120).optional(),
    redraw: z.literal(true).optional(),
    pairingId: z.string().optional(),
    boardPairingId: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const actions = [data.sp !== undefined, data.fen !== undefined, data.redraw === true];
    if (actions.filter(Boolean).length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sp"],
        message: "Provide exactly one of sp, fen or redraw",
      });
    }
    if (data.pairingId !== undefined && data.boardPairingId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["boardPairingId"],
        message: "pairingId and boardPairingId are mutually exclusive",
      });
    }
  });

export type StartingPositionOverride = z.infer<typeof startingPositionOverrideSchema>;
