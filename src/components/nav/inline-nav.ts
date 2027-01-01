/**
 * When the site header shows its inline link row instead of the hamburger.
 *
 * The header (`navbar.tsx`) is a CSS size container; the inline `<nav>` and
 * the hamburger switch at the same container width. The row is the same for
 * every visitor; only its right end (login button or account menu) and the
 * labels' length per locale differ. The threshold is the widest single-line
 * row measured (signed in, the name at its 10rem truncation cap) plus ~3 %
 * slack for platform font differences, rounded up to 10 px, so the row never
 * wraps and never widens the page; below it the hamburger takes over. No
 * JavaScript measurement, so no layout shift.
 *
 * A container query compares the header's CONTENT box: the thresholds below
 * exclude the 2 x 32 px header padding (viewport width = threshold + 64,
 * plus a scrollbar where the platform has one). Laptops from 1280 px show
 * the row in every locale but hy, which does from 1366 px; tablets up to
 * 1024 px keep the hamburger.
 *
 * Measured 2026-12-31 in Edge on Windows, every locale, signed in with the
 * name at its cap (px): zh 912, ar 954, sk 968, it 981, hr 982, cs 986,
 * bs 991, de 997, fr 1003, ca 1004, en / fi 1009, nl 1010, pt 1013,
 * pl / uk 1017, lt 1019, id 1024, bg 1025, da 1026, ro 1031, sv 1033,
 * sr 1035, ru 1048, az / mk 1050, vi 1061, ja 1066; outliers tr 1084,
 * el 1091, hy 1204.
 * Since then the row also holds the two reading switches (64 px with their
 * gap): each threshold is wider by as much.
 * Re-measure when nav links, their group or labels change (see
 * src/components/CLAUDE.md, "Site header nav"); the e2e matrix in
 * e2e/tests/ui/layout/no-horizontal-overflow.spec.ts fails if a row wraps.
 */

/** The content width from which the row is shown, for every locale not listed below. */
export const INLINE_NAV_MIN_WIDTH = 1170;

/** Locales with a wider row. */
export const INLINE_NAV_LOCALE_MIN_WIDTH: Partial<Record<string, number>> = { tr: 1200, el: 1200, hy: 1280 };

export function inlineNavMinWidth(locale: string): number {
  return INLINE_NAV_LOCALE_MIN_WIDTH[locale] ?? INLINE_NAV_MIN_WIDTH;
}

/**
 * Container-query classes per threshold. Tailwind only generates classes it
 * finds as literals in the source, so each threshold in use is spelled out
 * here (the unit test pins the table to the thresholds).
 */
export const INLINE_NAV_CLASSES: Record<number, { nav: string; hamburger: string }> = {
  1170: { nav: "@min-[1170px]:flex", hamburger: "@min-[1170px]:hidden" },
  1200: { nav: "@min-[1200px]:flex", hamburger: "@min-[1200px]:hidden" },
  1280: { nav: "@min-[1280px]:flex", hamburger: "@min-[1280px]:hidden" },
};

export function inlineNavClasses(locale: string): { nav: string; hamburger: string } {
  return INLINE_NAV_CLASSES[inlineNavMinWidth(locale)];
}
