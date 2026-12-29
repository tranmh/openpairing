import { describe, it, expect } from "vitest";
import { buildPageTitle } from "../page-title";

describe("buildPageTitle", () => {
  it("returns just the page label when nothing else is supplied", () => {
    expect(buildPageTitle({ page: "Pairings" })).toBe("Pairings");
  });

  it("joins qualifiers with ' · ' after the page label", () => {
    expect(
      buildPageTitle({ page: "Standings", qualifiers: ["Round 5", "U18"] }),
    ).toBe("Standings · Round 5 · U18");
  });

  it("joins contexts with ' — ' after the page block", () => {
    expect(
      buildPageTitle({
        page: "Pairings",
        qualifiers: ["Round 5"],
        contexts: ["GP Blitz Open 2026"],
      }),
    ).toBe("Pairings · Round 5 — GP Blitz Open 2026");
  });

  it("supports multiple contexts (tournament then event)", () => {
    expect(
      buildPageTitle({
        page: "Standings",
        qualifiers: ["Round 7", "U18"],
        contexts: ["DWZ Sommerturnier", "Sommer-Cup 2026"],
      }),
    ).toBe("Standings · Round 7 · U18 — DWZ Sommerturnier — Sommer-Cup 2026");
  });

  it("renders context-only titles (event hub style)", () => {
    expect(buildPageTitle({ contexts: ["Sommer-Cup 2026"] })).toBe(
      "Sommer-Cup 2026",
    );
  });

  it("renders page + contexts with no qualifiers", () => {
    expect(
      buildPageTitle({ page: "Players", contexts: ["GP Blitz Open 2026"] }),
    ).toBe("Players — GP Blitz Open 2026");
  });

  it("returns the empty string when nothing is provided", () => {
    expect(buildPageTitle({})).toBe("");
  });

  it("filters out empty / whitespace-only segments in all buckets", () => {
    expect(
      buildPageTitle({
        page: "  ",
        qualifiers: ["Round 5", "", "  "],
        contexts: ["GP Blitz Open 2026", ""],
      }),
    ).toBe("Round 5 — GP Blitz Open 2026");
  });

  it("does not collapse spacing inside names", () => {
    expect(
      buildPageTitle({ contexts: ["DWZ  Sommer  Turnier"] }),
    ).toBe("DWZ  Sommer  Turnier");
  });

  it("does not inject any Unicode bidi control marks", () => {
    const result = buildPageTitle({
      page: "Pairings",
      qualifiers: ["Round 5"],
      contexts: ["GP Blitz Open 2026"],
    });
    // U+200E LRM, U+200F RLM, U+202A..U+202E embedding/overrides, U+2066..U+2069 isolates
    expect(result).not.toMatch(/[‎‏‪-‮⁦-⁩]/);
  });

  it("does not truncate long names", () => {
    const longName = "A".repeat(500);
    expect(buildPageTitle({ contexts: [longName] })).toBe(longName);
  });

  it("trims surrounding whitespace on individual segments but preserves them as separate parts", () => {
    expect(
      buildPageTitle({
        page: "  Standings  ",
        qualifiers: ["  Round 5  "],
        contexts: ["  GP Blitz Open 2026  "],
      }),
    ).toBe("Standings · Round 5 — GP Blitz Open 2026");
  });
});
