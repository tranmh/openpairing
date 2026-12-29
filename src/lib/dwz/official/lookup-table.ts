// src/lib/dwz/official/lookup-table.ts
//
// Port of portal64godwz `internal/utils/rating.go` — RatingLookupTable.
//
// ⚠️ SIMPLIFIED TABLE — NOT THE DSB REFERENCE TABLE.
// The Go original's `LoadFromDatabase(cmapID)` carries this comment:
//
//     // In a real implementation, this would load from cmapValues and cmapPE
//     // tables. For now, we'll create a simplified lookup table
//
// i.e. it does NOT read the legacy portal64 `cmapValues` / `cmapPE` rows. It
// GENERATES a logistic approximation instead:
//
//     probabilityMap[d] = round(1 / (1 + 10^(-d/400)) * 100) / 100   for d ∈ [-900, 900]
//     peRatingMap["%.2f"(p)] = trunc(400 · log10(p / (1-p)))         for p = 0.00, 0.01, … (0.00 → -677)
//
// This port replicates that generated table exactly, quirks included, so the
// two implementations agree number-for-number. The real DSB `cmapValues` table
// from the legacy dump (WP1) can be swapped in later behind the same
// `OfficialRatingLookupTable` shape — `loadOfficialLookupTable` is the single
// seam that would change, and `cmapId` is already threaded through for it.
//
// Quirks worth knowing before you trust a number out of here:
//   * The probability map is quantised to 2 decimals, so expected scores are
//     coarse (0.01 granularity per game).
//   * The PE map's generator loop (`for p := 0.0; p <= 1.0; p += 0.01`) drifts
//     in float64 and terminates at 0.99 — key "1.00" is NEVER inserted, so
//     `getOfficialPERating(table, 1.0)` falls through to the ±677 fallback
//     rather than the map. Faithfully reproduced.
//   * PE values are TRUNCATED toward zero, not rounded.

import { goFormatFixed, goRound, goTruncToInt } from "./go-numerics";
import type { OfficialRatingLookupTable } from "./types";

/** Rating difference beyond which `getOfficialProbability` clamps. */
export const OFFICIAL_RATING_DIFF_CLAMP = 900;

/** Extreme performance-rating value used for 0% / 100% scores. */
export const OFFICIAL_PE_EXTREME = 677;

/** Port of Go `NewRatingLookupTable()` — empty maps, fallbacks active. */
export function createOfficialLookupTable(): OfficialRatingLookupTable {
  return {
    probabilityMap: new Map<number, number>(),
    peRatingMap: new Map<string, number>(),
  };
}

/**
 * Port of Go `(*RatingLookupTable).LoadFromDatabase(cmapID)`.
 *
 * Mutates `table` in place and always succeeds (the Go version returns a nil
 * error unconditionally). `cmapId` is accepted and ignored, exactly as in Go —
 * it is the hook for the real cmapValues table.
 */
export function loadOfficialLookupTable(
  table: OfficialRatingLookupTable,
  cmapId = 0,
): void {
  void cmapId; // accepted for parity with the Go signature; unused (see header)

  // Standard DWZ probability table (simplified).
  for (let i = -900; i <= 900; i++) {
    const probability = 1.0 / (1.0 + Math.pow(10, -i / 400.0));
    table.probabilityMap.set(i, goRound(probability * 100) / 100);
  }

  // Performance rating lookup (simplified).
  // NOTE: literal port of `for p := 0.0; p <= 1.0; p += 0.01` including the
  // float64 accumulation drift — do not "fix" this into an integer loop.
  for (let p = 0.0; p <= 1.0; p += 0.01) {
    const key = goFormatFixed(p, 2);
    if (p === 0.0) {
      table.peRatingMap.set(key, -OFFICIAL_PE_EXTREME);
    } else if (p === 1.0) {
      table.peRatingMap.set(key, OFFICIAL_PE_EXTREME);
    } else {
      table.peRatingMap.set(key, goTruncToInt(400 * Math.log10(p / (1 - p))));
    }
  }
}

/** Convenience: `createOfficialLookupTable()` + `loadOfficialLookupTable()`. */
export function buildOfficialLookupTable(
  cmapId = 0,
): OfficialRatingLookupTable {
  const table = createOfficialLookupTable();
  loadOfficialLookupTable(table, cmapId);
  return table;
}

/**
 * Port of Go `(*RatingLookupTable).GetProbability(ratingDiff)`.
 *
 * Clamps the difference to ±900, then reads the table. Falls back to the raw
 * (unquantised) Elo logistic when the entry is missing — which is what an
 * unloaded table always does.
 */
export function getOfficialProbability(
  table: OfficialRatingLookupTable,
  ratingDiff: number,
): number {
  let diff = ratingDiff;
  if (diff > OFFICIAL_RATING_DIFF_CLAMP) diff = OFFICIAL_RATING_DIFF_CLAMP;
  if (diff < -OFFICIAL_RATING_DIFF_CLAMP) diff = -OFFICIAL_RATING_DIFF_CLAMP;

  const probability = table.probabilityMap.get(diff);
  if (probability !== undefined) return probability;

  // Fallback to ELO formula if not in table.
  return 1.0 / (1.0 + Math.pow(10, -diff / 400.0));
}

/**
 * Port of Go `(*RatingLookupTable).GetPERating(probability)`.
 *
 * The probability is quantised through Go's `%.2f` before the lookup — see
 * `goFormatFixed`. Missing key → ±677 clamp outside [0.005, 0.995], otherwise
 * the truncated logistic inverse.
 */
export function getOfficialPERating(
  table: OfficialRatingLookupTable,
  probability: number,
): number {
  const key = goFormatFixed(probability, 2);

  const rating = table.peRatingMap.get(key);
  if (rating !== undefined) return rating;

  // Fallback calculation.
  if (probability >= 0.995) return OFFICIAL_PE_EXTREME;
  if (probability <= 0.005) return -OFFICIAL_PE_EXTREME;

  return goTruncToInt(400 * Math.log10(probability / (1 - probability)));
}
