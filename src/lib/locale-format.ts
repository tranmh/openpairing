/**
 * Every date and number a reader sees, in the language the reader chose.
 *
 * Two kinds of dates, never to be mixed:
 *  - `day*`: a plain calendar day (start / end of a tournament, a birth date),
 *    stored at UTC midnight. Read in UTC, so no time zone moves it by a day.
 *  - `date`, `dateTime`, `time`, `instantDayMonth`: a moment (a result, a
 *    round's start). Shown in Europe/Berlin on the server, in the browser's
 *    zone in the browser.
 *
 * Pure: the language is a parameter. Components get the bound object from
 * `useFormat()` (`@/i18n/use-format`), server pages from `getFormat()`
 * (`@/i18n/get-format`). Exports with a fixed format (Excel, DWZ, TRF) use
 * `date-format.ts`.
 */

const SERVER_TIME_ZONE = "Europe/Berlin";

type DateInput = Date | string | number | null | undefined;

/** "en" is the international bundle: day before month, as in the exports. */
const intlLocale = (locale: string) => (locale === "en" ? "en-GB" : locale);

const instantZone = () => (typeof window === "undefined" ? SERVER_TIME_ZONE : undefined);

const DAY: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };
const DAY_MONTH: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface LocaleFormat {
  /** A plain day: "14.06.2026". Empty for no value, as every date function here. */
  day(value: DateInput): string;
  /** A plain day without the year: "28.12." */
  dayMonth(value: DateInput): string;
  /** A period of plain days: one date when both are the same day or one is missing. */
  dayRange(from: DateInput, to: DateInput): string;
  /** The month of a plain day: "Juni 2026" (short month name). */
  month(value: DateInput): string;
  /** The day of a moment: "14.06.2026". */
  date(value: DateInput): string;
  /** The day of a moment without the year: "28.12." */
  instantDayMonth(value: DateInput): string;
  /** A moment: "14.06.2026, 18:30". */
  dateTime(value: DateInput): string;
  /** The clock time of a moment: "18:30". */
  time(value: DateInput): string;
  /** A number with thousands separators: "1.674". */
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** Points: "14,5", whole points without a decimal. */
  score(value: number): string;
  /** A tiebreak value: always two decimals (FIDE convention). */
  tiebreak(value: number): string;
}

function create(locale: string): LocaleFormat {
  const lang = intlLocale(locale);
  const dates = new Map<string, Intl.DateTimeFormat>();
  const render = (value: DateInput, options: Intl.DateTimeFormatOptions): string => {
    const d = toDate(value);
    if (!d) return "";
    const key = JSON.stringify(options);
    let format = dates.get(key);
    if (!format) dates.set(key, (format = new Intl.DateTimeFormat(lang, options)));
    return format.format(d);
  };
  const plain = (options: Intl.DateTimeFormatOptions) => ({ ...options, timeZone: "UTC" });
  const instant = (options: Intl.DateTimeFormatOptions) => ({ ...options, timeZone: instantZone() });
  const day = (value: DateInput) => render(value, plain(DAY));

  return {
    day,
    dayMonth: (value) => render(value, plain(DAY_MONTH)),
    dayRange: (from, to) => {
      const a = day(from);
      const b = day(to);
      return a && b && a !== b ? `${a} – ${b}` : a || b;
    },
    month: (value) => render(value, plain({ year: "numeric", month: "short" })),
    date: (value) => render(value, instant(DAY)),
    instantDayMonth: (value) => render(value, instant(DAY_MONTH)),
    dateTime: (value) => render(value, instant({ ...DAY, ...CLOCK })),
    time: (value) => render(value, instant(CLOCK)),
    number: (value, options) => new Intl.NumberFormat(lang, options).format(value),
    // One decimal, never "14.5" beside "1.674": points carry no thousands separator.
    score: (value) => new Intl.NumberFormat(lang, { maximumFractionDigits: 3, useGrouping: false }).format(value),
    tiebreak: (value) =>
      new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(value),
  };
}

const formats = new Map<string, LocaleFormat>();

export function localeFormat(locale: string): LocaleFormat {
  let format = formats.get(locale);
  if (!format) formats.set(locale, (format = create(locale)));
  return format;
}
