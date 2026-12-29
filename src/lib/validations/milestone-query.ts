import { z } from "zod";
import { RANKINGS_MAX_PAGE } from "@/lib/rankings/ranking-query";
import { isMilestoneThreshold } from "@/lib/rankings/milestones";

/**
 * Query params for the public milestone record boards (page + milestones.json
 * API). The boards surface the youngest players who ever reached a threshold,
 * so `threshold` is pinned to the six recorded milestones (unknown values fail
 * closed → 400 on the API, notFound on the page) rather than degrading into an
 * arbitrary scan. Left-censored "minimum-known-age" rows are hidden unless
 * `includeCensored` is explicitly true.
 *
 * `includeCensored` deliberately accepts only "true"/"false" (or a real
 * boolean) instead of z.coerce.boolean() — the latter treats any non-empty
 * string as true (RISK-022), which would silently flip "?includeCensored=false"
 * to the opposite of the request.
 */
const booleanParam = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((v) => v === true || v === "true");

export const milestoneQuerySchema = z.object({
  type: z
    .enum(["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"])
    .default("DWZ"),
  threshold: z.coerce
    .number()
    .refine(isMilestoneThreshold, {
      message: "threshold must be one of 1200/1400/1600/1800/2000/2200",
    })
    .default(1800),
  sex: z.enum(["M", "F"]).optional(),
  state: z.string().trim().min(1).max(64).optional(),
  // DSB organization codes (Verband tree): "C00" = Württemberg,
  // "C03" = Bezirk Neckar-Fils. Shape-guarded; unknown codes just match
  // nothing.
  lv: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  includeCensored: booleanParam.default(false),
  page: z.coerce.number().int().min(1).max(RANKINGS_MAX_PAGE).default(1),
});

export type MilestoneQueryValues = z.infer<typeof milestoneQuerySchema>;
