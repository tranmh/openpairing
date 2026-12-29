import { z } from "zod";
import { RANKING_TYPES } from "@/lib/rankings/ranking-types";

/**
 * Query params for the public "Percentile map" page + percentile-map.json API.
 * The chart plots, per age (birth-year cohort), the rating value at each of
 * p5/p10/p25/p50/p75/p90/p95 over the active rated pool. No pagination or age
 * bracket — the whole age axis is the chart. Unknown values fail closed (400 on
 * the API, notFound on the page). State + sex narrow the cohort (and can push
 * cohorts below MIN_COHORT_SIZE, which the page surfaces explicitly).
 */
export const percentileMapQuerySchema = z.object({
  type: z.enum(RANKING_TYPES).default("DWZ"),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  sex: z.enum(["M", "F"]).optional(),
});

export type PercentileMapQueryValues = z.infer<typeof percentileMapQuerySchema>;
