/**
 * DSB Altersklassen for the ranking directory, computed from birth YEAR only —
 * both the DWZ list (Geburtsjahr) and the FIDE list (birthday, reduced to its
 * year on import) carry no full birth date. The DSB convention keys age class
 * on the calendar year: U14 covers everyone who turns at most 13 in the
 * reference year (birthYear >= year - 13); Senioren 50/65 cover everyone who
 * turns at least 50/65 (birthYear <= year - 50/65).
 */

export const AGE_BRACKETS = [
  "U8",
  "U10",
  "U12",
  "U14",
  "U16",
  "U18",
  "U20",
  "U25",
  "S50",
  "S65",
] as const;

export type AgeBracket = (typeof AGE_BRACKETS)[number];

/** The U-brackets only (talent finder scope). Must stay a prefix of AGE_BRACKETS. */
export const YOUTH_BRACKETS = [
  "U8",
  "U10",
  "U12",
  "U14",
  "U16",
  "U18",
  "U20",
  "U25",
] as const;

export type YouthBracket = (typeof YOUTH_BRACKETS)[number];

export interface BirthYearRange {
  /** Inclusive; undefined = unbounded. */
  minBirthYear?: number;
  /** Inclusive; undefined = unbounded. */
  maxBirthYear?: number;
}

export function isAgeBracket(value: string): value is AgeBracket {
  return (AGE_BRACKETS as readonly string[]).includes(value);
}

/** Inclusive birth-year range a bracket covers in `referenceYear`. */
export function birthYearRangeFor(
  bracket: AgeBracket,
  referenceYear: number,
): BirthYearRange {
  if (bracket.startsWith("U")) {
    const limit = parseInt(bracket.slice(1), 10);
    return { minBirthYear: referenceYear - (limit - 1) };
  }
  const minAge = parseInt(bracket.slice(1), 10);
  return { maxBirthYear: referenceYear - minAge };
}
