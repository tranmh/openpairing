import { z } from "zod";

/** Dashboard grid page size; also the API default. */
export const TOURNAMENTS_PAGE_SIZE = 24;
/** Hard cap on rows per page for the tournament list (dashboard + API). */
export const TOURNAMENTS_PAGE_SIZE_MAX = 60;

/**
 * Query schema for `GET /api/tournaments` (MCP `list_tournaments`).
 *
 * - `scope` defaults to `mine`; `all` widens to every tournament only for
 *   roles the loader allows (ARBITER read-only, admin tier) and silently
 *   falls back to `mine` otherwise — same rule as the dashboard tabs.
 * - `pageSize` is capped at TOURNAMENTS_PAGE_SIZE_MAX (paginate, never raise
 *   the cap).
 * - `q` is a case-insensitive substring match on the tournament name.
 */
export const tournamentListQuerySchema = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(TOURNAMENTS_PAGE_SIZE_MAX)
    .default(TOURNAMENTS_PAGE_SIZE),
  q: z.string().trim().max(200).optional(),
});

export type TournamentListQuery = z.infer<typeof tournamentListQuerySchema>;
