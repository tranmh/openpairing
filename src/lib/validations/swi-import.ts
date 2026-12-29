import { z } from "zod";

/**
 * Options accepted by POST /api/tournaments/swi-import. Mirrors
 * `trf-import.ts` 1:1 — same fields, same defaults — so the SWI-XML upload
 * route (see `src/lib/parsers/swi/`) can reuse the exact same options gate
 * and downstream persistence path as the TRF importer.
 */
export const swiImportSchema = z.object({
  ratedFide: z.boolean().default(false),
  ratedNational: z.boolean().default(false),
  fallbackName: z.string().optional(),
  typeOverride: z.enum(["SWISS", "ROUND_ROBIN"]).optional(),
});

export type SwiImportOptions = z.infer<typeof swiImportSchema>;

export const SWI_MAX_FILE_BYTES = 1_048_576; // 1 MB, mirrors TRF_MAX_FILE_BYTES
