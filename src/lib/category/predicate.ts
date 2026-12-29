/** The category types (Prisma enum `CategoryType`). */
export const CATEGORY_TYPES = ["AGE", "AGE_MIN", "RATING", "GRADE"] as const;
export type CategoryKind = (typeof CATEGORY_TYPES)[number];

/** Highest school grade a GRADE category accepts (German Abitur: grade 13). */
export const MAX_GRADE = 13;

/** RATING bands and GRADE ranges carry an inclusive lower bound (`minValue`);
 *  AGE / AGE_MIN do not. */
export function categoryHasLowerBound(type: CategoryKind): boolean {
  return type === "RATING" || type === "GRADE";
}

export interface CategoryDef {
  type: CategoryKind;
  maxValue: number;
  /** Optional lower bound (inclusive) for RATING and GRADE ranges.
   *  NULL/undefined = open-ended below (today's "under maxValue" behavior).
   *  Ignored for AGE / AGE_MIN. */
  minValue?: number | null;
  /** Optional gender modifier composed onto the type filter. NULL/undefined
   *  preserves today's behavior (no gender filter). "F"/"M" matches
   *  Player.sex exactly; null-sex players are excluded under any non-null
   *  filter (cannot honestly classify unknown sex). */
  genderFilter?: "F" | "M" | null;
}

export interface PlayerCategoryInfo {
  birthDate: Date | null;
  rating: number;
  /** DSB/FIDE code, "F" or "M". NULL = unknown sex. Backward-compatible:
   *  callers that don't set this leave it undefined; the predicate treats
   *  undefined and null the same way. */
  sex?: string | null;
  /** School grade as entered (Player.klassenstufe, e.g. "5", "5a", "Kl 3/4").
   *  Only GRADE categories read it; NULL/undefined = no grade. */
  klassenstufe?: string | null;
}

const GRADE_WORD = String.raw`(?:kl(?:asse)?|klassenstufe|jg(?:st)?|jahrgang(?:sstufe)?|stufe|grade|class)`;
/** A grade number, its ordinal mark ("5.", "5th") and its class letter ("5a"). */
const GRADE_NUMBER = String.raw`(\d{1,2})\s*(?:\.|st|nd|rd|th)?\s*[a-z]?`;
const GRADE_LEVEL_RE = new RegExp(
  String.raw`^\s*(?:${GRADE_WORD}\.?\s*)?${GRADE_NUMBER}\s*(?:[/\-–]\s*${GRADE_NUMBER}\s*)?(?:${GRADE_WORD}\.?)?\s*$`,
  "i",
);

/**
 * The grade range a `klassenstufe` text names, or null when it names none.
 *
 * Accepts a grade number with an optional ordinal mark ("5.", "5th") and
 * class letter ("5", "5a", "10 b"), a word in front ("Kl 5", "Kl. 5",
 * "Klasse 5", "Jg 7", "Stufe 8", "Grade 4") or behind ("5. Klasse",
 * "5 Kl.", "5th grade" — the usual German and English spellings), and a
 * range of grades ("3/4", "Kl 5/7", "5-7", "5–7", "3./4. Klasse"):
 * `{ min, max }`. Anything else — "Q1", "EF", free text, a grade outside
 * 1..MAX_GRADE — is no grade (the player is in no GRADE category, like a
 * missing birth year in an AGE category): guessing would put a child in the
 * wrong prize group.
 */
export function parseGradeLevel(klassenstufe: string | null | undefined): { min: number; max: number } | null {
  if (!klassenstufe) return null;
  const m = GRADE_LEVEL_RE.exec(klassenstufe);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] === undefined ? a : Number(m[2]);
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  if (min < 1 || max > MAX_GRADE) return null;
  return { min, max };
}

function matchesTypeFilter(
  player: PlayerCategoryInfo,
  category: CategoryDef,
): boolean {
  // Birth dates are stored at UTC midnight (a year-only birth date as
  // 1 January): read the UTC year, as `age-class.ts` does — the local year
  // moves a 1 January birthday into the year before on any machine west of
  // UTC (a browser in the Americas), which drops the child from its youth
  // category.
  if (category.type === "AGE") {
    if (!player.birthDate) return false;
    return player.birthDate.getUTCFullYear() >= category.maxValue;
  }

  if (category.type === "AGE_MIN") {
    if (!player.birthDate) return false;
    return player.birthDate.getUTCFullYear() <= category.maxValue;
  }

  if (category.type === "GRADE") {
    // The player's grade (or grade range, "Kl 3/4") must lie inside
    // minValue..maxValue, both inclusive; no lower bound = from grade 1.
    const grade = parseGradeLevel(player.klassenstufe);
    if (!grade) return false;
    return grade.min >= (category.minValue ?? 1) && grade.max <= category.maxValue;
  }

  // RATING: rating < maxValue, plus an optional inclusive lower bound so
  // arbiters can define a prize band like 1850–1999 (minValue=1850,
  // maxValue=2000).
  if (category.minValue != null && player.rating < category.minValue) {
    return false;
  }
  return player.rating < category.maxValue;
}

export function playerMatchesCategory(
  player: PlayerCategoryInfo,
  category: CategoryDef,
): boolean {
  if (!matchesTypeFilter(player, category)) return false;

  // Compose the gender modifier (when set). NULL filter = pass-through.
  if (category.genderFilter == null) return true;
  return player.sex === category.genderFilter;
}
