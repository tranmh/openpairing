/**
 * Shared RFC-4180-ish quote-aware CSV line parsing.
 *
 * Chess rating-list / player exports canonically quote names as
 * `"Lastname, Firstname"`. A naive `line.split(delimiter)` breaks those
 * fields apart (and leaves the quote characters in the data) whenever the
 * delimiter appears inside a quoted field. This module is the single
 * source of truth for splitting a CSV line and for delimiter
 * auto-detection — both must ignore delimiter characters that appear
 * inside quotes.
 */

/**
 * Parse a single CSV line respecting quoted fields and a configurable
 * delimiter (defaults to comma).
 *
 * Handles fields like `"Carlsen,Magnus"` where the comma is inside quotes,
 * and RFC 4180 escaped quotes (`""` inside a quoted field becomes `"`).
 */
export function parseQuotedCsvLine(line: string, delimiter: string = ","): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          // Escaped quote ""
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }

  fields.push(current);
  return fields;
}

/**
 * Detect the most likely delimiter among comma / semicolon / tab by
 * counting occurrences in the given line — ignoring any that fall inside
 * quoted fields, so a quoted name like `"Doe, John"` doesn't inflate the
 * comma count and cause the wrong delimiter to win (e.g. against a
 * genuinely semicolon-delimited German export).
 */
export function detectDelimiter(firstLine: string): string {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = 0;

  for (const d of candidates) {
    const count = countDelimiterOutsideQuotes(firstLine, d);
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

function countDelimiterOutsideQuotes(line: string, delimiter: string): number {
  let count = 0;
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        i++; // escaped quote, stay in quotes
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      count++;
    }
  }
  return count;
}

/**
 * Read a rating cell of a player / rating-list CSV. Ratings are whole,
 * non-negative numbers; 0 means unrated.
 *
 * - Thousands separators written by a spreadsheet in German or English
 *   locale ("1.850", "2,105", "1 850", "1'850") are dropped: a plain
 *   `parseInt` read "1.850" as 1.
 * - A decimal tail ("1850.0", "1850,0") is cut, as before.
 * - Blank, non-numeric or negative input → 0 (unrated).
 */
export function parseRatingCell(raw: string): number {
  let value = raw.trim();
  // One thousands separator throughout, then an optional decimal tail in the
  // other separator ("1.850,00" German, "1,850.00" English number format).
  const grouped = /^(\d{1,3}(?:([.,'\u00a0\u202f ])\d{3})(?:\2\d{3})*)(?:[.,]\d+)?$/.exec(value);
  if (grouped) {
    value = grouped[1].replace(/[.,'\u00a0\u202f ]/g, "");
  }
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
