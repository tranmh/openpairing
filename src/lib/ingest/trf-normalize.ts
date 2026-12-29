// Shared TRF16 text → TrfImportInput pipeline. Extracted from the trf-import
// route so both the file-upload route and the URL-ingest route (and later the
// cron connectors) run the identical parse/validate/transform steps.

import { parse, type ParseError, type ParseWarning } from "@echecs/trf";
import { preprocessAltFormByes } from "@/lib/trf/preprocess";
import { correctParsedBirthDates } from "@/lib/trf/correct-birthdate";
import { validateTrfStructure } from "@/lib/trf/validation";
import { trfToTournamentInput, type TrfImportInput } from "@/lib/trf/transform";
import type { TrfImportOptions } from "@/lib/validations/trf-import";

export type NormalizeTrfResult =
  | { ok: true; input: TrfImportInput }
  | { ok: false; stage: "parse"; messages: string[] }
  | { ok: false; stage: "structure"; code?: string; message?: string };

/**
 * Run raw TRF16 text through preprocess → parse → birthdate-correct → structural
 * validation → transform. Returns a discriminated result so callers can map each
 * failure stage to their own HTTP/error surface. Never throws on bad input.
 */
export function normalizeTrfText(
  text: string,
  opts: TrfImportOptions,
): NormalizeTrfResult {
  const preprocessed = preprocessAltFormByes(text);
  const parseErrors: ParseError[] = [];
  const parseWarnings: ParseWarning[] = [];
  const trf = parse(preprocessed, {
    onError: (e) => parseErrors.push(e),
    onWarning: (w) => parseWarnings.push(w),
  });

  if (!trf || parseErrors.length > 0) {
    return { ok: false, stage: "parse", messages: parseErrors.map((e) => e.message) };
  }

  // Repair birth dates that the parser mis-reads by one column (see helper).
  correctParsedBirthDates(preprocessed, trf);

  const structuralCheck = validateTrfStructure(trf);
  if (!structuralCheck.ok) {
    return {
      ok: false,
      stage: "structure",
      code: structuralCheck.error?.code,
      message: structuralCheck.error?.message,
    };
  }

  const input = trfToTournamentInput(trf, {
    ratedFide: opts.ratedFide,
    ratedNational: opts.ratedNational,
    fallbackName: opts.fallbackName,
    typeOverride: opts.typeOverride,
  });

  // The parser skips a round slot whose result or colour code it does not
  // know: the game is lost, so the arbiter is told which line it was on.
  for (const w of parseWarnings) {
    if (!/^(Unknown result code|Invalid color code)/.test(w.message)) continue;
    input.warnings.push({
      code: "UNREADABLE_RESULT",
      message: `Line ${w.line}, column ${w.column}: ${w.message}; this round's entry was not imported.`,
      context: { line: w.line, column: w.column },
    });
  }

  return { ok: true, input };
}
