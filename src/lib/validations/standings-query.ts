import { z } from "zod";

/**
 * Query schemas for the tournament read routes the MCP catalogue wraps. All
 * operate on raw `searchParams` strings (absent params are passed as
 * `undefined`, never `null`).
 */

/**
 * Query for `GET /api/tournaments/[id]/standings` (MCP `get_standings`).
 * `round` is a positive integer string (transformed to number); `stageId`
 * scopes to one pipeline stage; `view=final` returns the combined Endstand.
 */
export const standingsQuerySchema = z.object({
  round: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .refine((n) => n >= 1)
    .optional(),
  stageId: z.string().trim().min(1).max(64).optional(),
  view: z.literal("final").optional(),
});
export type StandingsQuery = z.infer<typeof standingsQuerySchema>;

/**
 * Query for `GET /api/tournaments/[id]/export/trf` (MCP `export_trf`).
 * `stageId` is required by the route for multi-stage pipelines.
 */
export const trfExportQuerySchema = z.object({
  stageId: z.string().trim().min(1).max(64).optional(),
});
export type TrfExportQuery = z.infer<typeof trfExportQuerySchema>;

/**
 * Query for `GET /api/tournaments/[id]/export/swt` (MCP `export_swt`).
 * `stageId` as for TRF (required for multi-stage pipelines); `group` = a WAM
 * group name (`Player.group`) → that group's single file instead of the zip
 * of all groups; `check=1` → JSON notes instead of the file (any other value:
 * the file).
 */
export const swtExportQuerySchema = z.object({
  stageId: z.string().trim().min(1).max(64).optional(),
  group: z.string().trim().min(1).max(64).optional(),
  check: z
    .string()
    .optional()
    .transform((v) => v === "1"),
});
export type SwtExportQuery = z.infer<typeof swtExportQuerySchema>;

/**
 * Query for `GET /api/tournaments/[id]/opponent-history` (MCP
 * `get_opponent_history`). `excludeRound` omits that round's pairings (the
 * one being edited).
 */
export const opponentHistoryQuerySchema = z.object({
  excludeRound: z.coerce.number().int().positive().optional(),
});
export type OpponentHistoryQuery = z.infer<typeof opponentHistoryQuerySchema>;
