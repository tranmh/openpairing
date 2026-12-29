import { z } from "zod";
import { FIDE_LIST_TYPES } from "@/lib/rating-lists/constants";

/**
 * Body for `POST /api/admin/jobs/fide-sync` (MCP `run_admin_job` with
 * `kind: "fide-sync"`): which FIDE list to download (Standard/Rapid/Blitz).
 */
export const fideSyncJobSchema = z.object({
  type: z.enum(FIDE_LIST_TYPES),
});
export type FideSyncJob = z.infer<typeof fideSyncJobSchema>;

/**
 * Optional body for `POST /api/admin/percentiles/backfill` (MCP
 * `run_admin_job` with `kind: "percentiles-backfill"`). `recompute` rebuilds
 * already-populated months; `until` processes only months strictly before
 * that instant. `{}` / no body keeps the skip-populated-months behaviour.
 */
export const percentileBackfillSchema = z.object({
  recompute: z.boolean().optional(),
  until: z.coerce.date().optional(),
});
export type PercentileBackfill = z.infer<typeof percentileBackfillSchema>;
