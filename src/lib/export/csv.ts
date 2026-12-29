/**
 * Minimal RFC 4180 CSV serializer for the public download endpoints. No
 * streaming, no parsing — the exports are bounded (≤ a few thousand rows), so
 * a pure string builder is all that's needed and keeps the dependency
 * footprint at zero (the repo carries no CSV library).
 *
 * Excel notes baked in:
 *  - rows are joined with CRLF (RFC 4180; Excel is picky about bare LF),
 *  - callers targeting Excel should prepend {@link CSV_BOM} so UTF-8 umlauts
 *    survive the default Windows import path.
 */

/** UTF-8 byte-order mark — prepend to the serialized text for Excel. */
export const CSV_BOM = "\uFEFF";

export type CsvValue = string | number | boolean | null | undefined;

/**
 * Escape a single field: null/undefined become the empty string; fields
 * containing a comma, double quote, or line break are wrapped in double
 * quotes with inner quotes doubled (RFC 4180 §2.6–2.7).
 */
export function escapeCsvField(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Serialize rows (the caller supplies the header row as the first entry) to
 * CRLF-joined CSV text with a trailing line break. No BOM — prepend
 * {@link CSV_BOM} at the HTTP layer where an Excel audience is expected.
 */
export function toCsv(rows: readonly (readonly CsvValue[])[]): string {
  if (rows.length === 0) return "";
  return rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n") + "\r\n";
}
