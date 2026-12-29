/**
 * SWI-XML importer — portal64godwz's legacy tournament-import XML dialect.
 *
 * NOT Swiss-Manager's proprietary binary `.SWI` format. See `types.ts` for
 * the full caveat. Real Swiss-Manager files continue to arrive via TRF
 * (`src/lib/trf/`).
 */
export { parseSwiXml } from "./parse";
export { previewSwiXml } from "./preview";
export { mapSwiResult } from "./result-mapping";
export type { SwiResultMapping } from "./result-mapping";
export {
  swiPlayerSchema,
  swiPairingSchema,
} from "./types";
export type {
  RawSwiPlayer,
  RawSwiPairing,
  SwiErrorCode,
  SwiRecordError,
  SwiWarningCode,
  SwiWarning,
  SwiParseOptions,
  SwiImportResult,
  SwiPreview,
  SwiPreviewSample,
} from "./types";
