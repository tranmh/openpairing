import { z } from "zod";
import { PIPELINE_SORTS } from "@/lib/clubs/talent-pipeline-constants";

/**
 * Query params for the public club Talent-Pipeline leaderboard
 * (Nachwuchsschmiede-Index) — shared by the page and the talent-pipeline.json
 * API. Modeled on talent-query.ts: unknown values fail closed (400 on the API,
 * notFound() on the page). Pagination is unbounded page numbers over a ≤ ~3k-row
 * materialized table, so no deep-offset cap is needed.
 */
export const clubTalentPipelineQuerySchema = z.object({
  sort: z.enum(PIPELINE_SORTS).default("youthDelta_desc"),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export type ClubTalentPipelineQueryValues = z.infer<
  typeof clubTalentPipelineQuerySchema
>;
