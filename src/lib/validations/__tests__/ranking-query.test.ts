import { describe, it, expect } from "vitest";
import { rankingQuerySchema } from "../ranking-query";

/**
 * rankingQuerySchema had no direct tests. It guards the public ranking
 * directory page and rankings.json API — both feed it raw
 * searchParams.get(...) strings.
 */
describe("rankingQuerySchema", () => {
  it("defaults: DWZ, active-only, page 1", () => {
    expect(rankingQuerySchema.parse({})).toEqual({
      type: "DWZ",
      includeInactive: false,
      page: 1,
    });
  });

  it("accepts all four list types and rejects unknown ones (fail closed)", () => {
    for (const type of ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]) {
      expect(rankingQuerySchema.parse({ type }).type).toBe(type);
    }
    expect(rankingQuerySchema.safeParse({ type: "NATIONAL" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ type: "dwz" }).success).toBe(false);
  });

  it("federation: trims, upper-cases, and pins the 3-letter shape", () => {
    expect(rankingQuerySchema.parse({ federation: " ger " }).federation).toBe("GER");
    expect(rankingQuerySchema.parse({ federation: "GER" }).federation).toBe("GER");
    expect(rankingQuerySchema.safeParse({ federation: "GERM" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ federation: "GE" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ federation: "G3R" }).success).toBe(false);
  });

  it("state/city/club: trimmed and length-bounded, empty rejected", () => {
    expect(rankingQuerySchema.parse({ state: " Bayern " }).state).toBe("Bayern");
    expect(rankingQuerySchema.safeParse({ state: "x".repeat(65) }).success).toBe(false);
    expect(rankingQuerySchema.parse({ city: "x".repeat(128) }).city).toBe("x".repeat(128));
    expect(rankingQuerySchema.safeParse({ city: "x".repeat(129) }).success).toBe(false);
    expect(rankingQuerySchema.parse({ club: "x".repeat(128) }).club).toBe("x".repeat(128));
    expect(rankingQuerySchema.safeParse({ club: "x".repeat(129) }).success).toBe(false);
    // whitespace-only trims to "" → below min(1)
    expect(rankingQuerySchema.safeParse({ state: "   " }).success).toBe(false);
  });

  it("page: coerced from string, bounded 1..200", () => {
    expect(rankingQuerySchema.parse({ page: "3" }).page).toBe(3);
    expect(rankingQuerySchema.parse({ page: "200" }).page).toBe(200);
    expect(rankingQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ page: "201" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ page: "2.5" }).success).toBe(false);
    expect(rankingQuerySchema.safeParse({ page: "abc" }).success).toBe(false);
  });

  it("sex: only M/F, rejects unknown", () => {
    expect(rankingQuerySchema.parse({ sex: "F" }).sex).toBe("F");
    expect(rankingQuerySchema.safeParse({ sex: "X" }).success).toBe(false);
  });

  it("includeInactive: query-string 'true' and '1' mean true; omitted means false", () => {
    expect(rankingQuerySchema.parse({ includeInactive: "true" }).includeInactive).toBe(true);
    expect(rankingQuerySchema.parse({ includeInactive: "1" }).includeInactive).toBe(true);
    expect(rankingQuerySchema.parse({}).includeInactive).toBe(false);
  });

  /**
   * RISK-022: includeInactive uses z.coerce.boolean(), i.e. Boolean(v) — and
   * both the rankings.json route and the [[...preset]] page feed it RAW query
   * strings. Any non-empty string is truthy, so an external caller (the
   * shipped filter bar only ever emits "true" or omits the key) requesting
   * `?includeInactive=false` or `=0` gets includeInactive=TRUE: inactive
   * players silently included, the opposite of the request. A strict fix
   * (accepting "true"/"1"/"false"/"0" and rejecting the rest) changes live
   * behavior of previously-accepted URLs → triage needed. Flip these on fix.
   */
  it.fails("RISK-022: query-string 'false' should mean false", () => {
    expect(rankingQuerySchema.parse({ includeInactive: "false" }).includeInactive).toBe(false);
  });

  it.fails("RISK-022: query-string '0' should mean false", () => {
    expect(rankingQuerySchema.parse({ includeInactive: "0" }).includeInactive).toBe(false);
  });

  // Marked current-behavior pin — DELETE together with the RISK-022 fix.
  it("current behavior (RISK-022): any non-empty string coerces to true", () => {
    expect(rankingQuerySchema.parse({ includeInactive: "false" }).includeInactive).toBe(true);
    expect(rankingQuerySchema.parse({ includeInactive: "0" }).includeInactive).toBe(true);
  });
});
