import { z } from "zod";
import { YOUTH_BRACKETS } from "@/lib/rankings/age-brackets";
import { RANKINGS_MAX_PAGE, TALENT_WINDOWS } from "@/lib/rankings/ranking-query";

/**
 * Query params for the public talent finder (page + talents.json API). The
 * finder surfaces youth players whose birth-year percentile rose the most over
 * a selectable window (1m/3m/6m/12m — the shorter ones make it useful before a
 * full year of history), so senior brackets are rejected rather than silently
 * ignored. Unknown values fail closed (400 on the API, notFound on the page).
 */
export const talentQuerySchema = z.object({
  type: z
    .enum(["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"])
    .default("DWZ"),
  window: z.enum(TALENT_WINDOWS).default("12m"),
  ageBracket: z.enum(YOUTH_BRACKETS).default("U25"),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  sex: z.enum(["M", "F"]).optional(),
  page: z.coerce.number().int().min(1).max(RANKINGS_MAX_PAGE).default(1),
});

export type TalentQueryValues = z.infer<typeof talentQuerySchema>;
