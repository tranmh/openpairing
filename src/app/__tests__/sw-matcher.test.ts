/// <reference types="vitest/globals" />
/**
 * Tests for the service worker's tournament page URL matcher pattern.
 * The regex is extracted here to validate caching behavior without
 * needing a full service worker environment.
 */

// Same regex used in sw.ts for tournament page caching
const tournamentPageMatcher = /\/public\/tournaments\/[^/]+(\/(?!register|portal).*)?$/;

describe("tournament page cache matcher", () => {
  describe("should match public tournament pages", () => {
    it.each([
      "/public/tournaments/abc123",
      "/public/tournaments/abc123/pairings",
      "/public/tournaments/abc123/standings",
      "/public/tournaments/abc123/players",
      "/public/tournaments/abc123/crosstable",
      "/public/tournaments/my-tournament-slug",
      "/public/tournaments/my-tournament-slug/pairings",
    ])("matches %s", (url) => {
      expect(tournamentPageMatcher.test(url)).toBe(true);
    });
  });

  describe("should NOT match non-tournament paths", () => {
    it.each([
      "/public/tournaments",
      "/public/tournaments/",
      "/tournaments/abc123",
      "/tournaments/abc123/pairings",
      "/api/tournaments/abc123",
      "/login",
      "/register",
      "/",
    ])("does not match %s", (url) => {
      expect(tournamentPageMatcher.test(url)).toBe(false);
    });
  });

  describe("should NOT match registration/portal pages (user-input forms)", () => {
    it.each([
      "/public/tournaments/abc123/register",
      "/public/tournaments/abc123/portal",
    ])("does not match %s (contains form, not useful offline)", (url) => {
      expect(tournamentPageMatcher.test(url)).toBe(false);
    });
  });

  describe("overlap with the API (why sw.ts puts its NetworkOnly rule first)", () => {
    // Serwist tests a RegExp matcher against the full href and the regex is
    // not anchored, so it also matches public API URLs. sw.ts routes those to
    // NetworkOnly in an earlier rule (src/lib/sw/network-only.ts).
    it.each([
      "/api/public/tournaments/abc/snapshot/pairings",
      "/api/public/tournaments/abc/pairings.json",
    ])("the regex alone matches %s", (url) => {
      expect(tournamentPageMatcher.test(url)).toBe(true);
    });
  });

  describe("edge cases", () => {
    it("matches URLs with query strings", () => {
      expect(
        tournamentPageMatcher.test("/public/tournaments/abc?page=1")
      ).toBe(true);
    });

    it("matches URLs with hash fragments", () => {
      expect(
        tournamentPageMatcher.test("/public/tournaments/abc#section")
      ).toBe(true);
    });

    it("matches deeply nested paths", () => {
      expect(
        tournamentPageMatcher.test("/public/tournaments/abc/foo/bar/baz")
      ).toBe(true);
    });

    it("does not match /public/tournaments/ with trailing slash only", () => {
      expect(tournamentPageMatcher.test("/public/tournaments/")).toBe(false);
    });
  });
});
