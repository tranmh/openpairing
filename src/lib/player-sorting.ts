import type { SortingDisplay } from "@/generated/prisma/enums";

/**
 * The tournament default for `Tournament.sortingDisplay` — mirrors the Prisma
 * column default (`@default(NAT_THEN_INT_RATING)`) and the Zod form default.
 * Every place that needs a fallback for a missing/unknown value uses this one
 * constant so the seeding sort, the engine's rating pick and the UI agree.
 */
export const DEFAULT_SORTING_DISPLAY: SortingDisplay = "NAT_THEN_INT_RATING";

/**
 * FIDE title precedence for the initial order (FIDE C.04.2, "Initial order":
 * strength → FIDE title → alphabetical). Index = rank; lower sorts first.
 * Anything not listed (no title, arbiter titles, national titles) is untitled.
 */
export const FIDE_TITLE_ORDER = [
  "GM",
  "IM",
  "WGM",
  "FM",
  "WIM",
  "CM",
  "WFM",
  "WCM",
] as const;

const UNTITLED_RANK = FIDE_TITLE_ORDER.length;

/** Sort rank of a FIDE title (0 = GM … 7 = WCM, 8 = untitled). */
export function fideTitleRank(title: string | null | undefined): number {
  if (!title) return UNTITLED_RANK;
  const idx = (FIDE_TITLE_ORDER as readonly string[]).indexOf(
    title.trim().toUpperCase()
  );
  return idx === -1 ? UNTITLED_RANK : idx;
}

export type PlayerSortInput = {
  ratingNational: number;
  ratingInternational: number;
  name: string;
  /** FIDE title; missing/null/unknown = untitled. */
  title?: string | null;
};

export type RankedPlayerSortInput = PlayerSortInput & {
  startingRank: number;
};

export type SortKey = (number | string)[];

/**
 * Sort key for the initial (starting-rank) order, per FIDE C.04.2: rating
 * (picked per `sortingDisplay`) desc → FIDE title → name asc.
 *
 * An unknown `sortingDisplay` falls back to {@link DEFAULT_SORTING_DISPLAY}.
 */
export function getSortKey(sortingDisplay: string): (p: PlayerSortInput) => SortKey {
  switch (sortingDisplay) {
    case "INTERNATIONAL_RATING":
    case "INTERNATIONAL_RATING_ONLY":
      return (p) => [-p.ratingInternational, fideTitleRank(p.title), p.name];
    // The "THEN" modes coalesce per player (primary rating if > 0, else the
    // other) — matching getPlayerRating in src/lib/pairing/converter.ts,
    // which feeds the pairing engine. FIDE precedence for Rapid/Blitz
    // events (flavour-Elo → Standard-Elo → DWZ) relies on this: a strong
    // DWZ-only player must not seed below every Elo holder. The FIDE title
    // follows the effective rating (C.04.2); the other rating only breaks
    // the remaining ties deterministically before the name does.
    case "INT_THEN_NAT_RATING":
      return (p) => [
        -(p.ratingInternational > 0 ? p.ratingInternational : p.ratingNational),
        fideTitleRank(p.title),
        -p.ratingNational,
        p.name,
      ];
    case "RATING_MAX":
      return (p) => [
        -Math.max(p.ratingNational, p.ratingInternational),
        fideTitleRank(p.title),
        p.name,
      ];
    case "NATIONAL_RATING":
    case "NATIONAL_RATING_ONLY":
      return (p) => [-p.ratingNational, fideTitleRank(p.title), p.name];
    case "NAT_THEN_INT_RATING":
    default:
      return (p) => [
        -(p.ratingNational > 0 ? p.ratingNational : p.ratingInternational),
        fideTitleRank(p.title),
        -p.ratingInternational,
        p.name,
      ];
  }
}

/**
 * Names compare as in a German telephone book (DIN 5007-1, the order of the
 * DWZ and FIDE lists an arbiter reads): letters with diacritics next to their
 * base letter ("Müller" between "Muller" and "Mustermann", not after "Zug"),
 * upper / lower case alike ("de Vries" among the D, "von Platen" among the V).
 * Particles stay part of the name as typed. Locale fixed to "de" so the
 * order is the same on every server and browser.
 */
const NAME_COLLATOR = new Intl.Collator("de", { usage: "sort", sensitivity: "variant", numeric: false });

/**
 * Two names in the starting order: {@link NAME_COLLATOR}, then — for names
 * the collator ranks equal — the code points, so the order stays total and
 * the same on every run.
 */
export function compareNames(a: string, b: string): number {
  const byLocale = NAME_COLLATOR.compare(a, b);
  if (byLocale !== 0) return byLocale;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareSortKeys(a: SortKey, b: SortKey): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (typeof x === "string" && typeof y === "string") {
      const byName = compareNames(x, y);
      if (byName !== 0) return byName;
      continue;
    }
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return a.length - b.length;
}

/**
 * Returns true iff the list ordered by `startingRank` ascending also sorts correctly
 * by rating (per `sortingDisplay`), FIDE title and name.
 */
export function isSortedByRating(
  players: RankedPlayerSortInput[],
  sortingDisplay: string
): boolean {
  if (players.length <= 1) return true;
  const byRank = [...players].sort((a, b) => a.startingRank - b.startingRank);
  const keyFn = getSortKey(sortingDisplay);
  for (let i = 1; i < byRank.length; i++) {
    if (compareSortKeys(keyFn(byRank[i - 1]), keyFn(byRank[i])) > 0) return false;
  }
  return true;
}
