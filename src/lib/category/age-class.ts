/**
 * Age classes of a tournament (docs/plans/jonas-swt-overwrite-remarks-age-class.md,
 * Phase B2): a freely chosen set of "U<n>" classes (stored in
 * `Tournament.ageGroups`, e.g. "U18,U12") and a cutoff date (Stichtag,
 * `Tournament.cutoffDate`). A player is in U-n iff they were born on or after
 * the cutoff minus n years; the player table shows the youngest class they
 * fit.
 *
 * Everything here works on UTC calendar dates: date-only values (birth dates,
 * year-only birth dates stored as 1 January, the cutoff) are persisted at UTC
 * midnight (`normalizeBirthDate`), and local-time getters would move a
 * 1 January birthday into the year before on any machine west of UTC (see
 * `src/lib/date-format.ts`).
 *
 * Independent of the Categories tab (CategoryConfig AGE rows): those store a
 * birth year per category and stay as they are.
 */

const AGE_CLASS_TOKEN = /^U\s*(\d{1,2})$/i;

/** The classes the chip picker offers (free entry adds others). */
export const AGE_CLASS_PICKER_PRESETS = [8, 10, 12, 14, 16, 18, 20, 25] as const;

/** "U18, u12,Open,U18" → [12, 18]: ascending, unique, other tokens ignored. */
export function parseAgeClasses(value: string | null | undefined): number[] {
  if (!value) return [];
  const out = new Set<number>();
  for (const raw of value.split(",")) {
    const m = AGE_CLASS_TOKEN.exec(raw.trim());
    if (!m) continue;
    const n = Number(m[1]);
    if (n > 0) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** The label of a class: 18 → "U18". */
export function ageClassLabel(years: number): string {
  return `U${years}`;
}

/**
 * The tokens of the stored string, in their order, trimmed and without empty
 * ones; "U<n>" tokens are written as "U<n>" (upper case). Keeps the other
 * tokens, which existing consumers (the player table's group filter, the DWZ
 * export's `<ageClass>`) read as they are.
 */
export function ageGroupTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    const m = AGE_CLASS_TOKEN.exec(token);
    const normalized = m ? ageClassLabel(Number(m[1])) : token;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/** The stored string of a token list (the format the free-text field had). */
export function joinAgeGroupTokens(tokens: string[]): string {
  return tokens.join(",");
}

type DateInput = Date | string;

function toDate(value: DateInput): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A UTC calendar date as a comparable number (yyyymmdd). */
function utcDayKey(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

function lastUtcDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * The default cutoff: 1 January (UTC) of the year the tournament starts, or
 * of the current year when it has no start date.
 */
export function defaultAgeClassCutoff(dateFrom: DateInput | null | undefined, now: Date = new Date()): Date {
  const from = dateFrom ? toDate(dateFrom) : null;
  const year = (from ?? now).getUTCFullYear();
  return new Date(Date.UTC(year, 0, 1));
}

/** The cutoff in effect: the stored one, else the default. */
export function effectiveAgeClassCutoff(
  cutoffDate: DateInput | null | undefined,
  dateFrom: DateInput | null | undefined,
  now: Date = new Date(),
): Date {
  const stored = cutoffDate ? toDate(cutoffDate) : null;
  return stored ?? defaultAgeClassCutoff(dateFrom, now);
}

/**
 * Whether a player born on `birthDate` is in U-`years` for this cutoff:
 * born on or after the cutoff minus `years` years (a 29 February cutoff
 * moves to 28 February in a common year).
 */
export function isInAgeClass(birthDate: DateInput, years: number, cutoff: DateInput): boolean {
  const birth = toDate(birthDate);
  const cut = toDate(cutoff);
  if (!birth || !cut) return false;
  const year = cut.getUTCFullYear() - years;
  const month = cut.getUTCMonth();
  const day = Math.min(cut.getUTCDate(), lastUtcDayOfMonth(year, month));
  const threshold = utcDayKey(year, month, day);
  return utcDayKey(birth.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate()) >= threshold;
}

/**
 * The youngest class (smallest n) the player fits, or `null`: no birth date,
 * no classes, or older than every class.
 */
export function ageClassFor(
  birthDate: DateInput | null | undefined,
  classes: readonly number[],
  cutoff: DateInput,
): number | null {
  if (!birthDate) return null;
  let best: number | null = null;
  for (const years of classes) {
    if (isInAgeClass(birthDate, years, cutoff) && (best === null || years < best)) best = years;
  }
  return best;
}

/** The stored string with `token` added, or removed when it is there (the chip picker). */
export function toggleAgeGroupToken(value: string | null | undefined, token: string): string {
  const tokens = ageGroupTokens(value);
  const [normalized] = ageGroupTokens(token);
  if (!normalized) return joinAgeGroupTokens(tokens);
  return joinAgeGroupTokens(
    tokens.includes(normalized) ? tokens.filter((t) => t !== normalized) : [...tokens, normalized],
  );
}

/** The stored string with the free entry's tokens added (comma-separated allowed; duplicates dropped). */
export function addAgeGroupTokens(value: string | null | undefined, entry: string): string {
  return joinAgeGroupTokens(ageGroupTokens(`${value ?? ""},${entry}`));
}
