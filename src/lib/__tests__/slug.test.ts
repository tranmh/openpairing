import { describe, it, expect, vi, afterEach } from "vitest";
import { slugify, generateSlug, deriveSlug } from "../slug";

describe("slugify", () => {
  // Also the export filenames' slugify (export/excel.ts had a byte-identical
  // copy until it was merged here); pins the cases that copy's callers hit.
  it("spells out letters without a decomposition (ß, ø, ł) instead of a hyphen", () => {
    expect(slugify("Straße")).toBe("strasse");
    expect(slugify("Øresund Åbo Łódź")).toBe("oresund-abo-lodz");
  });

  it("collapses slashes and brackets of group / stage names", () => {
    expect(slugify("U-10/U-12 (Gruppe A)")).toBe("u-10-u-12-gruppe-a");
  });

  it("does not truncate", () => {
    expect(slugify("x".repeat(200))).toBe("x".repeat(200));
  });

  it("converts to lowercase", () => {
    expect(slugify("Hello World")).toBe("hello-world");
  });

  it("replaces spaces and special chars with hyphens", () => {
    expect(slugify("foo & bar @ baz")).toBe("foo-bar-baz");
  });

  it("strips leading and trailing hyphens", () => {
    expect(slugify("--foo--")).toBe("foo");
  });

  it("normalizes accented characters", () => {
    // German letters written out (ä → ae, ß → ss), as German URLs do
    expect(slugify("Ärger über Größe")).toBe("aerger-ueber-groesse");
  });

  it("handles umlauts and diacritics", () => {
    expect(slugify("café résumé naïve")).toBe("cafe-resume-naive");
  });

  it("handles Cyrillic/non-Latin by stripping entirely", () => {
    expect(slugify("Турнир")).toBe("");
  });

  it("handles empty string", () => {
    expect(slugify("")).toBe("");
  });

  it("collapses consecutive special chars into single hyphen", () => {
    expect(slugify("foo---bar___baz")).toBe("foo-bar-baz");
  });

  it("handles numbers", () => {
    expect(slugify("Round 3 of 2026")).toBe("round-3-of-2026");
  });
});

describe("generateSlug", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("generates a slug from a name with a suffix", () => {
    const slug = generateSlug("Test Tournament");
    expect(slug).toMatch(/^test-tournament-[a-z0-9]+$/);
  });

  it("generates a fallback slug for very short names", () => {
    const slug = generateSlug("Hi");
    expect(slug).toMatch(/^tournament-[a-z0-9]+$/);
  });

  it("generates a fallback slug for non-Latin names", () => {
    const slug = generateSlug("Турнир");
    expect(slug).toMatch(/^tournament-[a-z0-9]+$/);
  });

  it("generates a fallback slug for empty name", () => {
    const slug = generateSlug("");
    expect(slug).toMatch(/^tournament-[a-z0-9]+$/);
  });

  it("truncates to 80 chars max", () => {
    const longName = "a".repeat(100);
    const slug = generateSlug(longName);
    expect(slug.length).toBeLessThanOrEqual(80);
  });

  it("always produces at least 3 chars", () => {
    const slug = generateSlug("x");
    expect(slug.length).toBeGreaterThanOrEqual(3);
  });

  it("only contains valid slug characters", () => {
    const slug = generateSlug("Ärger über Größe!");
    expect(slug).toMatch(/^[a-z0-9-]+$/);
  });
});

describe("deriveSlug", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("derives slug from source without label", () => {
    const slug = deriveSlug("my-tournament");
    expect(slug).toMatch(/^my-tournament-[a-z0-9]+$/);
  });

  it("derives slug from source with label", () => {
    const slug = deriveSlug("my-tournament", "copy");
    expect(slug).toMatch(/^my-tournament-copy-[a-z0-9]+$/);
  });

  it("slugifies the label (accents, spaces)", () => {
    const slug = deriveSlug("original", "Café Group");
    expect(slug).toMatch(/^original-cafe-group-[a-z0-9]+$/);
  });

  it("truncates to 80 chars max", () => {
    const longSource = "a".repeat(70);
    const slug = deriveSlug(longSource, "extra-label");
    expect(slug.length).toBeLessThanOrEqual(80);
  });

  it("handles empty label gracefully", () => {
    const slug = deriveSlug("source", "");
    // Empty label slugifies to "", which should be skipped or produce valid result
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    expect(slug.length).toBeGreaterThan(0);
  });

  it("only contains valid slug characters", () => {
    const slug = deriveSlug("source-slug", "Group Ä & B");
    expect(slug).toMatch(/^[a-z0-9-]+$/);
  });
});
