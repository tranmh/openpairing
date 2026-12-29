import { z } from "zod";
import { AGE_BRACKETS } from "@/lib/rankings/age-brackets";
import { RANKINGS_MAX_PAGE } from "@/lib/rankings/ranking-query";

/**
 * Query params for the public ranking directory (page + rankings.json API).
 * Everything is optional — the default view is the active-only DWZ top list.
 * Unknown values fail closed (400 on the API, notFound on the page) rather
 * than degrading into an unfiltered full-table scan.
 */
export const rankingQuerySchema = z.object({
  type: z
    .enum(["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"])
    .default("DWZ"),
  federation: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  city: z.string().trim().min(1).max(128).optional(),
  club: z.string().trim().min(1).max(128).optional(),
  // Free-text club-name filter (the advertised "Verein" control); `club`
  // above stays the slug used by deep links from club pages.
  verein: z.string().trim().min(1).max(128).optional(),
  ageBracket: z.enum(AGE_BRACKETS).optional(),
  sex: z.enum(["M", "F"]).optional(),
  includeInactive: z.coerce.boolean().default(false),
  page: z.coerce.number().int().min(1).max(RANKINGS_MAX_PAGE).default(1),
});

export type RankingQueryValues = z.infer<typeof rankingQuerySchema>;
