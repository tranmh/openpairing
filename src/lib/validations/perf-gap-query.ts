import { z } from "zod";
import { AGE_BRACKETS } from "@/lib/rankings/age-brackets";
import { RANKINGS_MAX_PAGE } from "@/lib/rankings/ranking-query";

/**
 * Query params for the public underrated-player detector (page +
 * perf-gap.json API). Ranks persons by how far their platform tournament
 * performance exceeds their published DWZ. DWZ-only in v1 (no `type` param);
 * unlike the talent finder, ALL age brackets are accepted (a sandbagging senior
 * is as real as a rising junior), so the full AGE_BRACKETS enum is allowed.
 * Unknown values fail closed (400 on the API, notFound on the page).
 */
export const perfGapQuerySchema = z.object({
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

export type PerfGapQueryValues = z.infer<typeof perfGapQuerySchema>;
