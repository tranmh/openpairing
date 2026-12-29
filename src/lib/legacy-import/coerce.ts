/**
 * Value coercion for rows coming out of the legacy Portal64 MySQL dump.
 *
 * mysql2 hands back a loose mix of types depending on the column definition
 * and the driver flags in play (`tinyint(1)` → number or boolean, `DATE` →
 * Date or string, `decimal` → string, `NULL` → null). Every mapper funnels raw
 * values through these helpers so the pure transform logic only ever deals
 * with `string | number | Date | null`.
 *
 * All helpers are total: they never throw, and turn anything unparseable into
 * `null`. The ETL counts what it dropped rather than guessing (see
 * docs/plans/portal64-legacy-dwz-migration.md, WP1 "unmatchable residue").
 */

/** MySQL "zero date" and its DATETIME sibling — legacy for "unknown". */
const ZERO_DATES = new Set(["0000-00-00", "0000-00-00 00:00:00"]);

/** Plausibility window for a birth/tournament year. */
const MIN_YEAR = 1850;
const MAX_YEAR = 2100;

export function toStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  const s = String(value).trim();
  return s === "" ? null : s;
}

export function toIntOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  const s = String(value).trim();
  if (s === "") return null;
  const n = Number.parseInt(s, 10);
  return Number.isNaN(n) ? null : n;
}

export function toFloatOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const s = String(value).trim();
  if (s === "") return null;
  const n = Number.parseFloat(s);
  return Number.isNaN(n) ? null : n;
}

export function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // mysql2 parses DATE/DATETIME in the process's local TZ, so the *local*
    // components carry the legacy values. Rebuild pinned to UTC so the same
    // dump yields identical timestamps regardless of the operator's TZ (the
    // natural keys derived from these dates must be TZ-independent).
    return new Date(
      Date.UTC(
        value.getFullYear(),
        value.getMonth(),
        value.getDate(),
        value.getHours(),
        value.getMinutes(),
        value.getSeconds(),
      ),
    );
  }
  const s = String(value).trim();
  if (s === "" || ZERO_DATES.has(s)) return null;
  // "YYYY-MM-DD" / "YYYY-MM-DD HH:MM:SS" — pinned to UTC so the same dump
  // produces identical timestamps regardless of the operator's TZ.
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/.exec(s);
  if (m) {
    const [, y, mo, d, hh, mm, ss] = m;
    // MySQL keeps partial dates ("1975-00-00": year known) and impossible
    // ones ("2019-02-30"); Date.UTC would roll them into another day — and
    // another year (1975-00-00 → 1974-11-30). Not a date: null (a bare
    // year is still read by `toYearOrNull`).
    const monthIndex = Number(mo) - 1;
    const day = Number(d);
    if (monthIndex < 0 || monthIndex > 11 || day < 1) return null;
    if (day > new Date(Date.UTC(Number(y), monthIndex + 1, 0)).getUTCDate()) return null;
    const date = new Date(
      Date.UTC(
        Number(y),
        Number(mo) - 1,
        Number(d),
        Number(hh ?? "0"),
        Number(mm ?? "0"),
        Number(ss ?? "0"),
      ),
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Calendar year of a legacy date column, plausibility-checked. */
export function toYearOrNull(value: unknown): number | null {
  const date = toDateOrNull(value);
  if (date) {
    const year = date.getUTCFullYear();
    return year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
  }
  // Some columns carry a bare year ("1975").
  const n = toIntOrNull(value);
  if (n !== null && n >= MIN_YEAR && n <= MAX_YEAR) return n;
  return null;
}

/**
 * MySQL boolean-ish flags. `tinyint(1)` arrives as 0/1 (or true/false with
 * some driver flags); older rows use 'J'/'N' or 'Y'/'N' strings. Anything
 * unrecognised is FALSE — except for the Datenschutz gate, where callers pass
 * the value through {@link isFlagSet} and treat "unknown" conservatively via
 * their own defaulting.
 */
export function isFlagSet(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "bigint") return value !== BigInt(0);
  // mysql2 returns Buffer for BIT(1).
  if (typeof value === "object" && "length" in (value as { length?: number })) {
    const buf = value as unknown as { [i: number]: number; length: number };
    return buf.length > 0 && buf[0] !== 0;
  }
  const s = String(value).trim().toLowerCase();
  return s === "1" || s === "true" || s === "y" || s === "j" || s === "ja";
}
