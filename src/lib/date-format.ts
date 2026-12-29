// src/lib/date-format.ts

/**
 * UTC-safe formatting for date-only values.
 *
 * Date-only fields (birthDate, dateFrom/dateTo, game date, ...) are persisted
 * at UTC midnight (see `normalizeBirthDate`, which builds `Date.UTC(...)`), so
 * they MUST be read back with UTC getters. Local-time getters (`getDate`,
 * `getMonth`, `getFullYear`, `toLocaleDateString`, ...) would shift the value
 * by a day — and the year, for a Jan-1 birthday — on any server west of UTC,
 * corrupting exported birthdates and tournament dates.
 *
 * Shared by the Excel exporter (`export/excel.ts`) and the DWZ/DSB XML
 * exporter (`export/dwz-export.ts`), which need different output formats but
 * the same underlying UTC-correct date parts.
 */

interface UTCDateParts {
  yyyy: string;
  mm: string;
  dd: string;
}

export function utcDateParts(d: Date): UTCDateParts {
  // xs:date requires a 4-digit year — year 190 must emit "0190", not "190".
  const yyyy = String(d.getUTCFullYear()).padStart(4, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return { yyyy, mm, dd };
}

/**
 * Format a Date as DD/MM/YYYY (en-GB style), UTC-safe. Used by the Excel
 * exporter's report headers and player birthdates.
 */
export function formatDateDDMMYYYY(d: Date): string {
  const { yyyy, mm, dd } = utcDateParts(d);
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Format a Date as ISO YYYY-MM-DD, UTC-safe. Used by the DWZ/DSB XML export
 * (xs:date fields: startDate, endDate, dobDate, game date).
 */
export function formatDateISO(d: Date): string {
  const { yyyy, mm, dd } = utcDateParts(d);
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Format a Date as "DD Mon YYYY" in en-GB (e.g. "15 Mar 2026"). Used by the
 * printed reports (report header, arbiter report, IT1, IT3, player cards).
 *
 * Unlike the helpers above this reads LOCAL time (`toLocaleDateString` without
 * a time zone), exactly as the five report copies it replaces did; making it
 * UTC-safe would be a behaviour change of its own.
 */
export function formatDateShortMonth(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
