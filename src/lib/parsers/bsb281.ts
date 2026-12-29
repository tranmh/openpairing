import type { ParsedRatingEntry } from "@/lib/rating-lists/fide-parser";

/**
 * BSB281 — a fixed-width German chess-federation player-data format,
 * ported 1:1 from `importBSB281`/`previewBSB281`
 * (`portal64godwz/internal/services/import_service.go` ~line 776/984).
 *
 * Fixed columns per line:
 *   - `[0:8]`  membership number
 *   - `[8:39]` name, padded (31 chars) — first whitespace-separated token is
 *     the first name, the remainder is the last name
 *   - `[39:43]` rating (DWZ), 4 chars
 *   - `[43:46]` country code, 3 chars
 *
 * Lines shorter than 46 characters, or whose name field is empty after
 * trimming, are SKIPPED and counted — never fatal, mirroring the Go
 * source's `result.RecordsSkipped++; continue`. A non-positive or
 * non-integer rating is left unset (Go: `rating > 0` gate on
 * `strconv.Atoi`), not an error.
 *
 * Emits `ParsedRatingEntry` rows (see `src/lib/rating-lists/fide-parser.ts`)
 * so BSB281 uploads flow through the existing batch-insert/search-merge/
 * update-ratings machinery unchanged, beside the NATIONAL CSV path
 * (`national-parser.ts`). `nationalId` is the membership number; `rating` is
 * the DWZ value; `federation` is the country code.
 */

const MIN_LINE_LENGTH = 46;

/**
 * Split file content the way Go's `bufio.NewScanner` (default `ScanLines`
 * split function) does: CRLF/LF terminated, and a single trailing line
 * terminator does NOT produce a phantom final empty line (unlike plain
 * `content.split(/\r?\n/)`, which always adds one trailing `""` when the
 * content ends in a newline). Interior blank lines are preserved either way.
 */
function splitScannerLines(content: string): string[] {
  if (content === "") return [];
  return content.replace(/\r?\n$/, "").split(/\r?\n/);
}

export interface Bsb281ParseResult {
  entries: ParsedRatingEntry[];
  /** Lines shorter than 46 chars or with an empty name field. */
  recordsSkipped: number;
  recordsProcessed: number;
}

export function parseBsb281(content: string): Bsb281ParseResult {
  const lines = splitScannerLines(content);
  const entries: ParsedRatingEntry[] = [];
  let recordsSkipped = 0;

  for (const rawLine of lines) {
    // The Go source scans with bufio.Scanner (which strips the line
    // terminator but not other whitespace) and skips on `len(line) < 46`
    // *before* trimming anything else — so a line here is skipped purely by
    // its raw (untrimmed) length, exactly matching that gate.
    if (rawLine.length < MIN_LINE_LENGTH) {
      recordsSkipped++;
      continue;
    }

    const membershipNum = rawLine.slice(0, 8).trim();
    const name = rawLine.slice(8, 39).trim();
    const ratingStr = rawLine.slice(39, 43).trim();
    const country = rawLine.slice(43, 46).trim();

    if (name === "") {
      recordsSkipped++;
      continue;
    }

    const rating = parseBsb281Rating(ratingStr);

    entries.push({
      name,
      title: null,
      rating: rating ?? 0,
      fideId: null,
      nationalId: membershipNum || null,
      birthDate: null,
      federation: country || null,
      sex: null,
      club: null,
      kFactor: null,
    });
  }

  return {
    entries,
    recordsSkipped,
    recordsProcessed: entries.length + recordsSkipped,
  };
}

/** Only a positive integer counts as a rating (Go: `strconv.Atoi` success
 *  AND `rating > 0`) — "0000", blank, or non-numeric all resolve to `null`
 *  here (surfaced as `rating: 0` on the entry, same as the Go source
 *  leaving `DWZRating` nil). */
function parseBsb281Rating(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = parseInt(raw, 10);
  return n > 0 ? n : null;
}

export interface Bsb281PreviewRow {
  lineNumber: number;
  membershipNum: string;
  name: string;
  rating: string;
}

export interface Bsb281Preview {
  headers: string[];
  sampleData: Bsb281PreviewRow[];
  totalRecords: number;
  metadata: { format: "BSB281"; description: string };
  errors: string[];
}

/**
 * Preview a BSB281 file: first rows + total line count, without validating
 * or committing anything — ported from `previewBSB281` (~line 984).
 *
 * Note the Go preview function's own quirk, kept 1:1: its length gate is
 * `< 50` (not 46) and its column slices are `[8:40]`/`[40:44]` (one
 * character wider than the import path's `[8:39]`/`[39:43]`) — an
 * inconsistency in the legacy source between preview and import. Real
 * BSB281 lines (46 chars, no trailing padding) fail the preview's `< 50`
 * check and so never populate its `sampleData`; `totalRecords` still counts
 * every line. Reproduced faithfully rather than "fixed" — the wiring
 * work package can decide whether to special-case the discrepancy.
 */
export function previewBsb281(content: string): Bsb281Preview {
  const lines = splitScannerLines(content);
  const sampleData: Bsb281PreviewRow[] = [];
  let totalLines = 0;

  for (const line of lines) {
    totalLines++;

    if (sampleData.length >= 5) continue;
    if (line.length < 50) continue;

    sampleData.push({
      lineNumber: totalLines,
      membershipNum: line.slice(0, 8).trim(),
      name: line.slice(8, 40).trim(),
      rating: line.slice(40, 44).trim(),
    });
  }

  return {
    headers: ["membership_num", "name", "rating"],
    sampleData,
    totalRecords: totalLines,
    metadata: {
      format: "BSB281",
      description: "German chess federation player data format",
    },
    errors: [],
  };
}
