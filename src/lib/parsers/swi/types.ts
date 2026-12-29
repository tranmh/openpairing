import { z } from "zod";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TrfImportPlayer, TrfImportRound } from "@/lib/trf/transform";

/**
 * SWI-XML importer types.
 *
 * IMPORTANT — naming caveat: "SWI" here is portal64godwz's own simple XML
 * dialect: `<tournament name= date= location= chief_arbiter= time_control=>`
 * containing `<player id= name= rating= title= country= club=/>` and
 * `<pairing round= white= black= result=/>` children. It has NOTHING to do
 * with Swiss-Manager's proprietary binary `.SWI` format. Real Swiss-Manager
 * tournaments are imported via TRF (see `src/lib/trf/`). This importer
 * exists only for continuity with files produced by/for the legacy
 * portal64godwz system.
 *
 * Ported 1:1 from `portal64godwz/internal/services/import_service.go`
 * (`importSWI`/`previewSWI` ~line 433/508; the `SWITournamentData`/
 * `SWIPlayer`/`SWIPairing` structs ~line 154-188).
 */

// --- Per-record shapes, validated after XML attributes have been flattened
// to plain keys (see `attrsOf` in `xml.ts`). Each `<player>`/`<pairing>` is
// validated independently so one bad record is skipped, never aborting the
// whole file — mirroring the Go `ImportResult` semantics where record-level
// errors accumulate in `Errors`/`RecordsErrors` but the import continues.

export const swiPlayerSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().trim().min(1),
  rating: z.coerce.number().optional(),
  title: z.string().trim().optional(),
  country: z.string().trim().optional(),
  club: z.string().trim().optional(),
});
export type RawSwiPlayer = z.infer<typeof swiPlayerSchema>;

export const swiPairingSchema = z.object({
  round: z.coerce.number().int().min(1),
  white: z.coerce.number().int(),
  black: z.coerce.number().int(),
  result: z.string().trim().min(1),
});
export type RawSwiPairing = z.infer<typeof swiPairingSchema>;

export type SwiErrorCode =
  | "INVALID_PLAYER"
  | "INVALID_PAIRING"
  | "DUPLICATE_PLAYER_ID"
  | "UNKNOWN_PLAYER_REF";

export interface SwiRecordError {
  code: SwiErrorCode;
  message: string;
  context?: Record<string, unknown>;
}

export type SwiWarningCode = "MISSING_RATING" | "UNRECOGNIZED_RESULT";

export interface SwiWarning {
  code: SwiWarningCode;
  message: string;
  context?: Record<string, unknown>;
}

export interface SwiParseOptions {
  /** Used when the file's `tournament name=` attribute is missing/empty —
   *  mirrors `TrfTransformOptions.fallbackName` in `trf/transform.ts`. */
  fallbackName?: string;
  typeOverride?: "SWISS" | "ROUND_ROBIN";
  ratedFide?: boolean;
  ratedNational?: boolean;
}

export interface SwiImportResult {
  tournament: TournamentFormValues;
  players: TrfImportPlayer[];
  rounds: TrfImportRound[];
  errors: SwiRecordError[];
  warnings: SwiWarning[];
  /** Tournament (1) + valid players + valid pairings — mirrors Go's
   *  `RecordsProcessed`. */
  recordsProcessed: number;
  /** Invalid/duplicate/unresolvable records dropped along the way — mirrors
   *  Go's `RecordsErrors` (BSB281 also has a true `RecordsSkipped` bucket;
   *  SWI's Go source only ever increments `RecordsErrors`, so both concepts
   *  collapse into this one counter here). */
  recordsSkipped: number;
}

export interface SwiPreviewSample {
  type: "tournament" | "player" | "pairing";
  [key: string]: unknown;
}

export interface SwiPreview {
  totalRecords: number;
  headers: string[];
  sampleData: SwiPreviewSample[];
  metadata: {
    tournamentCount: number;
    playerCount: number;
    pairingCount: number;
  };
  errors: string[];
}
