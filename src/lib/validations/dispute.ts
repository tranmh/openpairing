import { z } from "zod";

/**
 * The subset of `GameResult` a player may claim in a dispute — exactly the
 * seven options the dispute UI (`src/components/public/portal-result-dispute.tsx`)
 * offers. Bye/unplayed states (BYE, HALF_POINT_BYE, ZERO_POINT_BYE,
 * NOT_PLAYED) are arbiter-assigned, not disputable game outcomes, and are
 * deliberately excluded. Arbiter result entry keeps the full enum elsewhere.
 */
const DISPUTABLE_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
] as const;

/**
 * Body schema for `POST /api/public/tournaments/[slugOrId]/disputes` —
 * post-confirmation result dispute (Phase 2 player journey bundle).
 *
 * Distinct from `/results/dispute` which rejects an in-flight ResultSubmission
 * during BOTH_CONFIRM ping-pong. This one operates on already-CONFIRMED
 * results within the tournament's configurable dispute window.
 *
 * Exactly one of `pairingId` or `boardPairingId` must be set — the route
 * additionally enforces this with a 400 when neither is provided.
 */
export const resultDisputeRequestSchema = z
  .object({
    pairingId: z.string().min(1).optional(),
    boardPairingId: z.string().min(1).optional(),
    raisedByPlayerId: z.string().min(1),
    claimedResult: z.enum(DISPUTABLE_RESULTS),
    reason: z.string().min(1).max(2000),
  })
  .refine((v) => Boolean(v.pairingId) !== Boolean(v.boardPairingId), {
    message: "Exactly one of pairingId or boardPairingId is required",
    path: ["pairingId"],
  });

export type ResultDisputeRequest = z.infer<typeof resultDisputeRequestSchema>;

/**
 * Body schema for `PATCH /api/tournaments/[id]/disputes/[disputeId]` —
 * arbiter resolves or rejects a result dispute (MCP `resolve_dispute`).
 * `finalResult` (full GameResult enum, arbiter-side) is written to the
 * pairing / board pairing only when status=RESOLVED.
 */
export const disputeResolutionSchema = z.object({
  status: z.enum(["RESOLVED", "REJECTED"]),
  resolution: z.string().min(1).max(2000),
  /** Required when status=RESOLVED — the final result to write */
  finalResult: z
    .enum([
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "DRAW_FORFEIT",
      "BYE",
      "HALF_POINT_BYE",
      "ZERO_POINT_BYE",
      "NOT_PLAYED",
    ])
    .optional(),
});

export type DisputeResolution = z.infer<typeof disputeResolutionSchema>;

/**
 * Query schema for `GET /api/tournaments/[id]/disputes` (MCP
 * `list_disputes`). Optional `status` filter; omitted = all statuses.
 */
export const disputeListQuerySchema = z.object({
  status: z.enum(["PENDING", "RESOLVED", "REJECTED"]).optional(),
});

export type DisputeListQuery = z.infer<typeof disputeListQuerySchema>;
