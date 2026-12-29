import { z } from "zod";
import { AGE_BRACKETS } from "@/lib/rankings/age-brackets";
import {
  AGE_ADJUSTED_TYPES,
  RANKINGS_MAX_PAGE,
} from "@/lib/rankings/ranking-query";

/**
 * Query params for the public "Age-adjusted rating" page + talent-index.json
 * API. Age-adjusted now covers every rating type (DWZ + FIDE Std/Rapid/Blitz)
 * and every age. The bracket filter is OPTIONAL — omitted lists all ages; note
 * AGE_BRACKETS has no 25–49 band, so a filter can only pick a youth (U*) or
 * senior (S*) window. Unknown values fail closed (400 on the API, notFound on
 * the page).
 */
export const ageAdjustedQuerySchema = z.object({
  type: z.enum(AGE_ADJUSTED_TYPES).default("DWZ"),
  ageBracket: z.enum(AGE_BRACKETS).optional(),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  sex: z.enum(["M", "F"]).optional(),
  page: z.coerce.number().int().min(1).max(RANKINGS_MAX_PAGE).default(1),
});

export type AgeAdjustedQueryValues = z.infer<typeof ageAdjustedQuerySchema>;
