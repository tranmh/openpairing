import { describe, it, expect } from "vitest";
import {
  locales,
  defaultLocale,
  rtlLocales,
  isRtlLocale,
  localeLabels,
  localeNativeNames,
} from "../config";

/**
 * `isRtlLocale` (src/i18n/config.ts) drives `dir="rtl"` on the document root
 * in src/app/layout.tsx and the manifest — no prior test in this suite
 * exercised it at all (translations.test.ts / proxy.test.ts / locale-pipeline
 * only ever check the locale LIST, never the RTL predicate or the label maps
 * below). A mutant that inverted the `.includes` call, or a future edit that
 * added a second RTL locale without updating callers, would previously have
 * shipped silently.
 */
describe("isRtlLocale", () => {
  it("is true for 'ar' and false for every other configured locale", () => {
    for (const locale of locales) {
      expect(isRtlLocale(locale), locale).toBe(locale === "ar");
    }
  });

  it("rtlLocales is exactly ['ar'] (pins the current RTL set)", () => {
    expect([...rtlLocales]).toEqual(["ar"]);
  });

  it("rtlLocales is a subset of the configured locales", () => {
    for (const rtl of rtlLocales) {
      expect(locales, `rtlLocales contains "${rtl}" which is not configured`).toContain(rtl);
    }
  });

  it("returns false for malformed/unconfigured locale strings (not just true for known ones)", () => {
    // Guards against a mutant that always returns true, or one that matches
    // by prefix/case-insensitively instead of an exact configured-locale check.
    for (const bogus of ["AR", "ar-SA", "ar_SA", "", "xx", "arabic"]) {
      expect(isRtlLocale(bogus), bogus).toBe(false);
    }
  });
});

describe("locale config internal consistency", () => {
  it("locales has no duplicate entries", () => {
    expect(new Set(locales).size).toBe(locales.length);
  });

  it("defaultLocale is one of the configured locales", () => {
    expect(locales).toContain(defaultLocale);
  });

  it("localeLabels has exactly one entry per configured locale (no extra, no missing)", () => {
    const labelKeys = Object.keys(localeLabels).sort();
    expect(labelKeys).toEqual([...locales].sort());
  });

  it("localeNativeNames has exactly one entry per configured locale (no extra, no missing)", () => {
    const nativeKeys = Object.keys(localeNativeNames).sort();
    expect(nativeKeys).toEqual([...locales].sort());
  });

  it("every localeLabels value is a non-empty string", () => {
    for (const [locale, label] of Object.entries(localeLabels)) {
      expect(typeof label, locale).toBe("string");
      expect((label as string).trim().length, locale).toBeGreaterThan(0);
    }
  });

  it("every localeNativeNames value is a non-empty string", () => {
    for (const [locale, name] of Object.entries(localeNativeNames)) {
      expect(typeof name, locale).toBe("string");
      expect((name as string).trim().length, locale).toBeGreaterThan(0);
    }
  });
});
