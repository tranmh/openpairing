import { describe, it, expect } from "vitest";
import { locales } from "@/i18n/config";
import {
  INLINE_NAV_CLASSES,
  INLINE_NAV_LOCALE_MIN_WIDTH,
  INLINE_NAV_MIN_WIDTH,
  inlineNavClasses,
  inlineNavMinWidth,
  inlineNavTier,
  type InlineNavTier,
} from "../inline-nav";

const TIERS = Object.keys(INLINE_NAV_MIN_WIDTH) as InlineNavTier[];

/**
 * A container query compares the header's content box: viewport minus the
 * 2 x 32 px header padding minus a 16 px scrollbar (the worst case).
 */
const contentBoxAt = (viewport: number) => viewport - 64 - 16;

describe("inlineNavTier", () => {
  it("maps the public header by sign-in state", () => {
    expect(inlineNavTier("public", false, "")).toBe("public");
    expect(inlineNavTier("public", true, "PLAYER")).toBe("publicSignedIn");
    expect(inlineNavTier("public", true, "SUPER_ADMIN")).toBe("publicSignedIn");
  });

  it("maps the dashboard header by the role's link set", () => {
    expect(inlineNavTier("dashboard", true, "PLAYER")).toBe("dashboardPlayer");
    expect(inlineNavTier("dashboard", true, "VIEWER")).toBe("dashboardPlayer");
    expect(inlineNavTier("dashboard", true, "ARBITER")).toBe("dashboardManager");
    expect(inlineNavTier("dashboard", true, "ADMIN")).toBe("dashboardAdmin");
    expect(inlineNavTier("dashboard", true, "SUPER_ADMIN")).toBe("dashboardAdmin");
  });
});

describe("inline nav thresholds (secondary links under \"More\")", () => {
  it.each(TIERS)("%s: the inline row is used at a 1280 px laptop in every non-outlier locale", (tier) => {
    expect(INLINE_NAV_MIN_WIDTH[tier]).toBeLessThanOrEqual(contentBoxAt(1280));
  });

  it.each(TIERS)("%s: a 1024 px tablet keeps the hamburger, even without a scrollbar", (tier) => {
    for (const locale of locales) {
      expect(inlineNavMinWidth(tier, locale), locale).toBeGreaterThan(1024 - 64);
    }
  });

  it("never needs a locale override for the hand-authored bundles", () => {
    expect(INLINE_NAV_LOCALE_MIN_WIDTH.de).toBeUndefined();
    expect(INLINE_NAV_LOCALE_MIN_WIDTH.en).toBeUndefined();
  });

  it("gives an outlier locale a wider threshold that still goes inline at 1366 px", () => {
    for (const [locale, perTier] of Object.entries(INLINE_NAV_LOCALE_MIN_WIDTH)) {
      for (const [tier, px] of Object.entries(perTier ?? {})) {
        expect(px, `${locale}/${tier}`).toBeGreaterThan(INLINE_NAV_MIN_WIDTH[tier as InlineNavTier]);
        expect(px, `${locale}/${tier}`).toBeLessThanOrEqual(contentBoxAt(1366));
      }
    }
  });

  it("falls back to the tier default for locales without an override and unknown locales", () => {
    for (const tier of TIERS) {
      expect(inlineNavMinWidth(tier, "de")).toBe(INLINE_NAV_MIN_WIDTH[tier]);
      expect(inlineNavMinWidth(tier, "xx")).toBe(INLINE_NAV_MIN_WIDTH[tier]);
    }
  });
});

describe("INLINE_NAV_CLASSES", () => {
  // Tailwind only generates classes it finds as literals, so the class table
  // spells each threshold out; it must cover every threshold in use, and the
  // inline row and the hamburger must switch at the same width (never both,
  // never neither).
  it("has a literal class pair for every threshold any tier or locale uses", () => {
    for (const tier of TIERS) {
      for (const locale of locales) {
        const px = inlineNavMinWidth(tier, locale);
        expect(INLINE_NAV_CLASSES[px], `${tier}/${locale}: ${px}px`).toEqual({
          nav: `@min-[${px}px]:flex`,
          hamburger: `@min-[${px}px]:hidden`,
        });
        expect(inlineNavClasses(tier, locale)).toEqual(INLINE_NAV_CLASSES[px]);
      }
    }
  });

  it("has no unused class pair", () => {
    const used = new Set(TIERS.flatMap((tier) => locales.map((l) => inlineNavMinWidth(tier, l))));
    expect(Object.keys(INLINE_NAV_CLASSES).map(Number).sort()).toEqual([...used].sort());
  });
});
