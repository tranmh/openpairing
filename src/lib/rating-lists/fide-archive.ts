import type { FideListType } from "./constants";

/**
 * FIDE archive download helpers.
 *
 * FIDE publishes every monthly list since August 2012 as a dated file next to
 * the current-month endpoints in constants.ts:
 *
 *   https://ratings.fide.com/download/standard_jan15frl_xml.zip
 *
 * Verified 2026-08-05 by probing: aug12 → 200 for all three types,
 * jun12/jul12/jan12 → 404. The zipped XML is byte-compatible with the
 * current-month lists, so fide-parser.ts consumes it unchanged.
 */

/** First month FIDE serves as an XML archive (same for all three types). */
export const FIDE_ARCHIVE_EARLIEST_MONTH = "2012-08";

export const DEFAULT_FIDE_ARCHIVE_BASE_URL =
  "https://ratings.fide.com/download";

/** standard | rapid | blitz — the filename prefix per list type. */
const ARCHIVE_PREFIX: Record<FideListType, string> = {
  FIDE_STANDARD: "standard",
  FIDE_RAPID: "rapid",
  FIDE_BLITZ: "blitz",
};

const MONTH_ABBREV = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
] as const;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Strict "YYYY-MM" (the same shape RatingList.validityPeriod uses for FIDE). */
export function isValidArchiveMonth(month: string): boolean {
  return MONTH_RE.test(month);
}

function parseMonth(month: string): { year: number; monthIndex: number } {
  const m = MONTH_RE.exec(month);
  if (!m) {
    throw new Error(`Invalid FIDE archive month "${month}" — expected "YYYY-MM"`);
  }
  return { year: Number(m[1]), monthIndex: Number(m[2]) - 1 };
}

/** e.g. ("FIDE_STANDARD", "2015-01") → "standard_jan15frl_xml.zip" */
export function fideArchiveFileName(type: FideListType, month: string): string {
  const { year, monthIndex } = parseMonth(month);
  const yy = String(year % 100).padStart(2, "0");
  return `${ARCHIVE_PREFIX[type]}_${MONTH_ABBREV[monthIndex]}${yy}frl_xml.zip`;
}

/**
 * Full download URL for one archived month. `baseUrl` defaults to the FIDE
 * host; FIDE_ARCHIVE_BASE_URL lets operators point at a mirror when FIDE
 * blocks the server IP (see docs/plans/fide-elo-import.md).
 */
export function fideArchiveUrl(
  type: FideListType,
  month: string,
  baseUrl: string = process.env.FIDE_ARCHIVE_BASE_URL ||
    DEFAULT_FIDE_ARCHIVE_BASE_URL,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/${fideArchiveFileName(type, month)}`;
}

/** The month whose first day the given "YYYY-MM" denotes, as a UTC Date. */
export function archiveMonthToDate(month: string): Date {
  const { year, monthIndex } = parseMonth(month);
  return new Date(Date.UTC(year, monthIndex, 1));
}

/** "YYYY-MM" of the calendar month before `now` (UTC). */
export function previousMonth(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${d.getUTCFullYear()}-${mm}`;
}

/**
 * All months from `from` to `to`, inclusive, ascending. The backfill's
 * changed-only compare is only correct when months are processed
 * chronologically, so ascending order is part of the contract here.
 */
export function enumerateArchiveMonths(from: string, to: string): string[] {
  const start = parseMonth(from);
  const end = parseMonth(to);
  const months: string[] = [];
  let year = start.year;
  let monthIndex = start.monthIndex;
  while (year < end.year || (year === end.year && monthIndex <= end.monthIndex)) {
    months.push(`${year}-${String(monthIndex + 1).padStart(2, "0")}`);
    monthIndex++;
    if (monthIndex === 12) {
      monthIndex = 0;
      year++;
    }
  }
  return months;
}
