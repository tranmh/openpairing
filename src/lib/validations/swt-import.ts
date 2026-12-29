import { z } from "zod";

/**
 * Options accepted by POST /api/tournaments/swt-import (SwissChess `.SWT`
 * binary, see `src/lib/parsers/swt/`). Same fields and defaults as
 * `trf-import.ts` / `swi-import.ts`, so all file importers share one options
 * gate and the same persistence sink.
 */
export const swtImportSchema = z.object({
  ratedFide: z.boolean().default(false),
  ratedNational: z.boolean().default(false),
  fallbackName: z.string().optional(),
  // Must stay on the file's side of the individual / team line: the parser
  // refuses SWISS_TEAM / RR_TEAM for an individual file and SWISS /
  // ROUND_ROBIN for a team file (TYPE_OVERRIDE_MISMATCH).
  typeOverride: z.enum(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"]).optional(),
});

export type SwtImportOptions = z.infer<typeof swtImportSchema>;

/**
 * 2 MiB. By the layout's size formula (`expectedSize` in
 * `src/lib/parsers/swt/decode.ts`: 13 384 + (entries + teams) × (655 +
 * rounds × 19) bytes) a file at the parser's player cap (`MAX_PLAYERS` = 2000) with 15
 * rounds is about 1.9 MB; 1 MB (the TRF / SWI cap) would refuse real open
 * tournaments. 2000 entries fit up to 20 rounds.
 */
export const SWT_MAX_FILE_BYTES = 2 * 1024 * 1024;
