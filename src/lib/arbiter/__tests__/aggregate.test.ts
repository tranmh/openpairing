import { describe, it, expect } from "vitest";
import { isFuzzyAliasCandidate } from "@/lib/arbiter/aggregate";

describe("isFuzzyAliasCandidate", () => {
  it("returns true when normalised user name equals alias key", () => {
    expect(isFuzzyAliasCandidate("Müller, Martin", "mueller-martin")).toBe(true);
  });

  it("returns true when a meaningful token overlaps", () => {
    expect(isFuzzyAliasCandidate("Martin Müller", "mueller-martin")).toBe(true);
    expect(isFuzzyAliasCandidate("M. Müller", "mueller-martin")).toBe(true);
  });

  it("returns false for unrelated names", () => {
    expect(isFuzzyAliasCandidate("John Smith", "mueller-martin")).toBe(false);
  });

  it("ignores short tokens like single initials", () => {
    // "j" alone is < 3 chars, must not produce false-positive matches.
    expect(isFuzzyAliasCandidate("J. Smith", "j-bauer")).toBe(false);
  });

  it("returns false for empty inputs", () => {
    expect(isFuzzyAliasCandidate("", "mueller-martin")).toBe(false);
    expect(isFuzzyAliasCandidate("Müller", "")).toBe(false);
    expect(isFuzzyAliasCandidate("", "")).toBe(false);
  });

  it("strips diacritics consistently before comparing", () => {
    expect(isFuzzyAliasCandidate("Étienne Dupont", "etienne-dupont")).toBe(true);
  });

  it("matches IA-prefixed user names against unprefixed alias keys", () => {
    expect(isFuzzyAliasCandidate("IA Smith, John", "smith-john")).toBe(true);
  });
});
