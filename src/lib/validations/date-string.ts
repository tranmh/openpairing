/**
 * Guards for the date / date-time string fields an arbiter fills in (the
 * tournament and event forms, the public registration), later passed to
 * `new Date(...)` and persisted via Prisma.
 *
 * A value must be a real calendar date in ISO 8601 form, as the browser's
 * date inputs send it: `YYYY-MM-DD` (`<input type="date">`), optionally with
 * a time `THH:MM[:SS[.fff]]` (`<input type="datetime-local">`) and, when a
 * time is given, a zone `Z` or `±HH:MM` (an API client, a stored value read
 * back with `toISOString()`). An impossible date ("2026-02-30", which
 * `new Date` silently rolls to 2 March), a bare number ("1", read as 2001)
 * and free text ("Juni 2015", "31.12.2026") are refused: the arbiter sees
 * the error instead of a different date being stored. The importers (TRF,
 * SWT) read their files' own date formats and hand ISO dates over
 * (`normalizeDate` in `src/lib/trf/transform.ts`).
 */
const ISO_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** Whether `year-month-day` names a day of the calendar (leap years included). */
export function isCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const dt = new Date(Date.UTC(2000, month - 1, day));
  dt.setUTCFullYear(year);
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/**
 * True for an ISO 8601 calendar date, with an optional time and zone, that
 * names a real day and time (see the file comment); false for anything else.
 */
export function isParseableDateString(value: string): boolean {
  const m = ISO_DATE_TIME_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, s, zone] = m;
  if (!isCalendarDate(Number(y), Number(mo), Number(d))) return false;
  if (h !== undefined && (Number(h) > 23 || Number(mi) > 59)) return false;
  if (s !== undefined && Number(s) > 59) return false;
  if (zone !== undefined && zone !== "Z") {
    const [zh, zm] = zone.slice(1).split(":").map(Number);
    if (zh > 14 || zm > 59) return false;
  }
  return !Number.isNaN(new Date(value).getTime());
}

/** Refine helper for optional date fields where "" / undefined mean "unset"
 *  (both are normalized to NULL before persistence, never reaching
 *  `new Date`). */
export function isEmptyOrParseableDateString(
  value: string | undefined,
): boolean {
  return value === undefined || value === "" || isParseableDateString(value);
}

/**
 * The calendar day (`YYYY-MM-DD`) of a value {@link isParseableDateString}
 * accepts, as written (a zone is not applied); null for "", undefined or an
 * invalid value. Compares a start and an end date by day.
 */
export function calendarDayOf(value: string | undefined | null): string | null {
  if (!value || !isParseableDateString(value)) return null;
  return value.slice(0, 10);
}

/**
 * True when both days are set and the end day lies before the start day.
 * The same day is a valid one-day event.
 */
export function isEndBeforeStart(
  dateFrom: string | undefined | null,
  dateTo: string | undefined | null,
): boolean {
  const from = calendarDayOf(dateFrom);
  const to = calendarDayOf(dateTo);
  return from !== null && to !== null && to < from;
}
