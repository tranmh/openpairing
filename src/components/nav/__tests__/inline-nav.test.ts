import { describe, it, expect } from "vitest";
import { locales } from "@/i18n/config";
import {
  INLINE_NAV_CLASSES,
  INLINE_NAV_MIN_WIDTH,
  INLINE_NAV_LOCALE_MIN_WIDTH,
  inlineNavClasses,
  inlineNavMinWidth,
} from "../inline-nav";

/**
 * A container query compares the header's content box: viewport minus the
 * 2 x 32 px header padding minus a 16 px scrollbar (the worst case).
 */
const contentBoxAt = (viewport: number) => viewport - 64 - 16;

describe("inline nav thresholds (secondary links under \"More\")", () => {
  it("the inline row is used at a 1280 px laptop in the hand-authored locales", () => {
    for (const locale of ["de", "en"]) {
      expect(inlineNavMinWidth(locale), locale).toBeLessThanOrEqual(contentBoxAt(1280));
    }
  });

  it("every locale goes inline at 1366 px, and a 1024 px tablet keeps the hamburger", () => {
    for (const locale of locales) {
      expect(inlineNavMinWidth(locale), locale).toBeLessThanOrEqual(contentBoxAt(1366));
      expect(inlineNavMinWidth(locale), locale).toBeGreaterThan(1024 - 64);
    }
  });

  it("an override is wider than the default; other and unknown locales use the default", () => {
    for (const px of Object.values(INLINE_NAV_LOCALE_MIN_WIDTH)) expect(px).toBeGreaterThan(INLINE_NAV_MIN_WIDTH);
    expect(inlineNavMinWidth("xx")).toBe(INLINE_NAV_MIN_WIDTH);
  });
});

describe("INLINE_NAV_CLASSES", () => {
  // Tailwind only generates classes it finds as literals, so the class table
  // spells each threshold out; the inline row and the hamburger must switch at
  // the same width (never both, never neither).
  it("has a literal class pair for exactly the thresholds in use", () => {
    const used = new Set(locales.map((l) => inlineNavMinWidth(l)));
    expect(Object.keys(INLINE_NAV_CLASSES).map(Number).sort()).toEqual([...used].sort());
    for (const locale of locales) {
      const px = inlineNavMinWidth(locale);
      expect(inlineNavClasses(locale)).toEqual({
        nav: `@min-[${px}px]:flex`,
        hamburger: `@min-[${px}px]:hidden`,
      });
    }
  });
});
