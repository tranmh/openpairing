import { describe, test, expect } from "vitest";
import {
  normalizeGermanName,
  expandGermanNameVariants,
  expandCommaSpacingVariants,
  countGermanDiacritics,
} from "../name-normalize";

describe("normalizeGermanName", () => {
  test("folds lower-case umlauts to ASCII bigrams", () => {
    expect(normalizeGermanName("Köhlmann,Max")).toBe("koehlmann,max");
    expect(normalizeGermanName("Müller,Hans")).toBe("mueller,hans");
    expect(normalizeGermanName("Würth,Ute")).toBe("wuerth,ute");
  });

  test("folds upper-case umlauts to capitalized bigrams (then lowercases)", () => {
    expect(normalizeGermanName("Über,Anna")).toBe("ueber,anna");
    expect(normalizeGermanName("ÄRZTE,Mark")).toBe("aerzte,mark");
  });

  test("folds ß to ss", () => {
    expect(normalizeGermanName("Weiß,Sabine")).toBe("weiss,sabine");
    expect(normalizeGermanName("Großmann,Karl")).toBe("grossmann,karl");
  });

  test("canonicalises Last,First separator (DSB vs FIDE comma-spacing)", () => {
    // DSB "Tran,Minh" and FIDE "Tran, Minh" hash to the same key.
    expect(normalizeGermanName("Tran,Minh")).toBe("tran,minh");
    expect(normalizeGermanName("Tran, Minh")).toBe("tran,minh");
    expect(normalizeGermanName("Tran , Minh")).toBe("tran,minh");
    expect(normalizeGermanName("Tran ,Minh")).toBe("tran,minh");
    expect(normalizeGermanName("  Müller ,   Hans  ")).toBe("mueller,hans");
    expect(normalizeGermanName("Müller,\t Hans")).toBe("mueller,hans");
  });

  test("Köhlmann and Koehlmann normalize to the same key", () => {
    expect(normalizeGermanName("Köhlmann,Max")).toBe(
      normalizeGermanName("Koehlmann,Max"),
    );
  });

  test("Weiß and Weiss normalize to the same key", () => {
    expect(normalizeGermanName("Weiß,Sabine")).toBe(
      normalizeGermanName("Weiss,Sabine"),
    );
  });

  test("idempotent (already-folded ASCII input passes through unchanged)", () => {
    const once = normalizeGermanName("Koehlmann,Max");
    expect(normalizeGermanName(once)).toBe(once);
  });

  test("empty / whitespace-only input collapses to empty string", () => {
    expect(normalizeGermanName("")).toBe("");
    expect(normalizeGermanName("   ")).toBe("");
  });
});

describe("expandGermanNameVariants", () => {
  test("includes the original input first", () => {
    const variants = expandGermanNameVariants("Köhlmann");
    expect(variants[0]).toBe("Köhlmann");
  });

  test("folds umlauts forward — 'Köhlmann' produces 'Koehlmann'", () => {
    expect(expandGermanNameVariants("Köhlmann")).toEqual(
      expect.arrayContaining(["Köhlmann", "Koehlmann"]),
    );
  });

  test("ASCII input unfolds to umlauts — 'Mueller' produces 'Müller'", () => {
    expect(expandGermanNameVariants("Mueller")).toEqual(
      expect.arrayContaining(["Mueller", "Müller"]),
    );
  });

  test("ß input folds to ss — 'Weiß' produces 'Weiss'", () => {
    expect(expandGermanNameVariants("Weiß")).toEqual(
      expect.arrayContaining(["Weiß", "Weiss"]),
    );
  });

  test("ss input unfolds to ß — 'Weiss' produces 'Weiß'", () => {
    expect(expandGermanNameVariants("Weiss")).toEqual(
      expect.arrayContaining(["Weiss", "Weiß"]),
    );
  });

  test("trims input before expanding", () => {
    const variants = expandGermanNameVariants("  Köhlmann  ");
    expect(variants).toContain("Köhlmann");
    expect(variants).toContain("Koehlmann");
  });

  test("empty input → empty array", () => {
    expect(expandGermanNameVariants("")).toEqual([]);
    expect(expandGermanNameVariants("   ")).toEqual([]);
  });

  test("ASCII string without any umlaut bigrams returns just itself", () => {
    expect(expandGermanNameVariants("Schmidt")).toEqual(["Schmidt"]);
  });

  test("caps at 8 variants for pathological inputs (many ambiguous bigrams)", () => {
    const variants = expandGermanNameVariants("aeoeueaeoeueaess");
    expect(variants.length).toBeLessThanOrEqual(8);
  });

  test("preserves case in the unfolded variant", () => {
    expect(expandGermanNameVariants("Mueller")).toContain("Müller");
    // "MUELLER" stays as-is for the case-distinguished bigram "UE" — we only
    // map the explicit "Ue" / "ue" pairs to keep substitutions predictable.
    const upper = expandGermanNameVariants("MUELLER");
    expect(upper).toContain("MUELLER");
  });
});

describe("expandCommaSpacingVariants", () => {
  test("DSB no-space form expands to FIDE with-space form", () => {
    const variants = expandCommaSpacingVariants("Tran,Minh");
    expect(variants).toContain("Tran,Minh");
    expect(variants).toContain("Tran, Minh");
  });

  test("FIDE with-space form expands to DSB no-space form", () => {
    const variants = expandCommaSpacingVariants("Tran, Minh");
    expect(variants).toContain("Tran, Minh");
    expect(variants).toContain("Tran,Minh");
  });

  test("oddly-spaced input expands to both canonical forms", () => {
    const variants = expandCommaSpacingVariants("Tran , Minh");
    expect(variants).toContain("Tran,Minh");
    expect(variants).toContain("Tran, Minh");
  });

  test("input without a comma returns just itself", () => {
    expect(expandCommaSpacingVariants("Tran")).toEqual(["Tran"]);
    expect(expandCommaSpacingVariants("Schmidt")).toEqual(["Schmidt"]);
  });

  test("empty input returns array containing empty string (caller handles)", () => {
    expect(expandCommaSpacingVariants("")).toEqual([""]);
  });

  test("never returns duplicates", () => {
    // Already canonical "Tran,Minh" — both replace() calls produce identical
    // strings, so the Set dedupes them.
    const variants = expandCommaSpacingVariants("Tran,Minh");
    expect(new Set(variants).size).toBe(variants.length);
  });
});

describe("countGermanDiacritics", () => {
  test("counts umlauts + ß", () => {
    expect(countGermanDiacritics("Köhlmann")).toBe(1);
    expect(countGermanDiacritics("Koehlmann")).toBe(0);
    expect(countGermanDiacritics("Müller,Häns")).toBe(2);
    expect(countGermanDiacritics("Weiß")).toBe(1);
    expect(countGermanDiacritics("ÄÖÜäöüß")).toBe(7);
  });

  test("plain ASCII → 0", () => {
    expect(countGermanDiacritics("Schmidt,Anna")).toBe(0);
  });

  test("empty → 0", () => {
    expect(countGermanDiacritics("")).toBe(0);
  });
});
