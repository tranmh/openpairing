import { describe, it, expect } from "vitest";
import { normalizeArbiterName } from "@/lib/arbiter/normalize";

describe("normalizeArbiterName", () => {
  it("returns empty string for empty / whitespace input", () => {
    expect(normalizeArbiterName("")).toBe("");
    expect(normalizeArbiterName("   ")).toBe("");
    expect(normalizeArbiterName("\t\n")).toBe("");
  });

  it("returns empty string for null/undefined-like via empty string", () => {
    expect(normalizeArbiterName("")).toBe("");
  });

  it("spells German umlauts out and strips other accents (D5.8)", () => {
    expect(normalizeArbiterName("Müller, Martin")).toBe("mueller-martin");
    expect(normalizeArbiterName("François Étienne")).toBe("francois-etienne");
    expect(normalizeArbiterName("Jürgen Söder")).toBe("juergen-soeder");
  });

  it("strips arbiter title prefixes (IA, FA, NA, FI, FT)", () => {
    expect(normalizeArbiterName("IA Smith, John")).toBe("smith-john");
    expect(normalizeArbiterName("FA Müller, M.")).toBe("mueller-m");
    expect(normalizeArbiterName("NA Bauer")).toBe("bauer");
    expect(normalizeArbiterName("FI Schmidt, Hans")).toBe("schmidt-hans");
    expect(normalizeArbiterName("FT Weber")).toBe("weber");
  });

  it("strips player title prefixes (GM, IM, FM, WGM, WIM)", () => {
    expect(normalizeArbiterName("GM Carlsen, Magnus")).toBe("carlsen-magnus");
    expect(normalizeArbiterName("IM Polgar, Judit")).toBe("polgar-judit");
    expect(normalizeArbiterName("WGM Hou, Yifan")).toBe("hou-yifan");
    expect(normalizeArbiterName("WIM Doe, Jane")).toBe("doe-jane");
  });

  it("strips academic prefix Dr.", () => {
    expect(normalizeArbiterName("Dr. F. Bauer")).toBe("f-bauer");
    expect(normalizeArbiterName("Dr Bauer")).toBe("bauer");
  });

  it("strips multiple stacked prefixes", () => {
    expect(normalizeArbiterName("IA GM Smith, John")).toBe("smith-john");
    expect(normalizeArbiterName("Dr. IA Müller, Martin")).toBe("mueller-martin");
  });

  it("does not strip non-prefix occurrences of letters that look like prefixes", () => {
    // "ia" inside a name must not be removed
    expect(normalizeArbiterName("Diana Smith")).toBe("diana-smith");
    expect(normalizeArbiterName("Iago Lopez")).toBe("iago-lopez");
    // "fa" inside a name must not be removed
    expect(normalizeArbiterName("Fabio Rossi")).toBe("fabio-rossi");
  });

  it("collapses multiple spaces and punctuation", () => {
    expect(normalizeArbiterName("Smith,    John")).toBe("smith-john");
    expect(normalizeArbiterName("  Smith ,  John  ")).toBe("smith-john");
    expect(normalizeArbiterName("Smith - John")).toBe("smith-john");
  });

  it("handles single-token names", () => {
    expect(normalizeArbiterName("Müller")).toBe("mueller");
    expect(normalizeArbiterName("Smith")).toBe("smith");
  });

  it("keeps the letters of other scripts (D5.8: never an empty key for a real name)", () => {
    expect(normalizeArbiterName("Иванов, Иван")).toBe("иванов-иван");
    expect(normalizeArbiterName("田中 太郎")).toBe("田中-太郎");
  });

  it("preserves digits", () => {
    expect(normalizeArbiterName("Smith2 John")).toBe("smith2-john");
  });

  it("strips prefix only when followed by space (not when fused)", () => {
    // "GMS" should not lose its "GM " — it's a different word
    expect(normalizeArbiterName("GMS Foo")).toBe("gms-foo");
    expect(normalizeArbiterName("IAB Bar")).toBe("iab-bar");
  });

  it("idempotent: normalizing twice gives the same result", () => {
    const input = "IA Müller, Martin";
    const once = normalizeArbiterName(input);
    const twice = normalizeArbiterName(once);
    // Once normalized, the slug is a slug; running through again should be stable
    // (slugify of "muller-martin" stays "muller-martin").
    expect(twice).toBe(once);
  });
});
