import { describe, it, expect, vi, afterEach } from "vitest";
import {
  SUBJECT_COLUMN,
  captureRatingHistory,
  parseValidityPeriodToDate,
} from "../capture-rating-history";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SUBJECT_COLUMN — lifetime person id per list type", () => {
  it("uses pkz for DWZ, fideId for all FIDE types, and none for NATIONAL", () => {
    // Pinned exactly: these strings are interpolated into raw SQL by both
    // capture modules; changing one silently re-keys the whole history table.
    expect(SUBJECT_COLUMN).toEqual({
      DWZ: "pkz",
      FIDE_STANDARD: "fideId",
      FIDE_RAPID: "fideId",
      FIDE_BLITZ: "fideId",
      NATIONAL: null,
    });
  });
});

describe("captureRatingHistory — NATIONAL no-op guard", () => {
  it("returns {inserted: 0} for NATIONAL before ever touching DATABASE_URL", async () => {
    // Order matters: the subject-column check must precede the env check,
    // otherwise a NATIONAL import on a worker without DATABASE_URL would
    // throw instead of no-opping.
    vi.stubEnv("DATABASE_URL", "");
    await expect(
      captureRatingHistory({
        ratingListId: "list-1",
        type: "NATIONAL",
        validityPeriod: null,
      }),
    ).resolves.toEqual({ inserted: 0, corrected: 0 });
  });

  it("throws the DATABASE_URL error shape for a capture-eligible type without env", async () => {
    vi.stubEnv("DATABASE_URL", "");
    await expect(
      captureRatingHistory({
        ratingListId: "list-1",
        type: "FIDE_STANDARD",
        validityPeriod: "2026-06",
      }),
    ).rejects.toThrow(/DATABASE_URL is not set/);
  });
});

describe("parseValidityPeriodToDate", () => {
  describe("DWZ YYYYWW → Monday of ISO week (UTC)", () => {
    it("parses a mid-year week to its ISO-week Monday", () => {
      // 2026 week 26 → Monday 2026-06-22
      const d = parseValidityPeriodToDate("DWZ", "202626");
      expect(d.toISOString().slice(0, 10)).toBe("2026-06-22");
    });

    it("parses week 1 (contains Jan 4th)", () => {
      // ISO week 1 of 2026 starts Monday 2025-12-29
      const d = parseValidityPeriodToDate("DWZ", "202601");
      expect(d.toISOString().slice(0, 10)).toBe("2025-12-29");
    });

    it("parses week 53 where it exists (2020 has 53 ISO weeks)", () => {
      const d = parseValidityPeriodToDate("DWZ", "202053");
      // Monday of ISO week 53 2020 is 2020-12-28
      expect(d.toISOString().slice(0, 10)).toBe("2020-12-28");
    });

    it("later week sorts after earlier week", () => {
      const a = parseValidityPeriodToDate("DWZ", "202610");
      const b = parseValidityPeriodToDate("DWZ", "202611");
      expect(b.getTime()).toBeGreaterThan(a.getTime());
    });
  });

  describe("FIDE YYYY-MM → first of month (UTC)", () => {
    it.each(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const)(
      "parses %s period to the 1st of the month",
      (type) => {
        const d = parseValidityPeriodToDate(type, "2026-07");
        expect(d.toISOString().slice(0, 10)).toBe("2026-07-01");
      },
    );

    it("later month sorts after earlier month", () => {
      const a = parseValidityPeriodToDate("FIDE_STANDARD", "2026-01");
      const b = parseValidityPeriodToDate("FIDE_STANDARD", "2026-02");
      expect(b.getTime()).toBeGreaterThan(a.getTime());
    });
  });

  describe("fallback to now for null / malformed", () => {
    const near = (d: Date) => Math.abs(d.getTime() - Date.now()) < 5_000;

    it("null → now", () => {
      expect(near(parseValidityPeriodToDate("DWZ", null))).toBe(true);
    });

    it("empty string → now", () => {
      expect(near(parseValidityPeriodToDate("DWZ", ""))).toBe(true);
    });

    it("DWZ with a FIDE-shaped period → now", () => {
      expect(near(parseValidityPeriodToDate("DWZ", "2026-07"))).toBe(true);
    });

    it("FIDE with a DWZ-shaped period → now", () => {
      expect(near(parseValidityPeriodToDate("FIDE_STANDARD", "202626"))).toBe(true);
    });

    it("out-of-range week → now", () => {
      expect(near(parseValidityPeriodToDate("DWZ", "202600"))).toBe(true);
      expect(near(parseValidityPeriodToDate("DWZ", "202654"))).toBe(true);
    });

    it("out-of-range month → now", () => {
      expect(near(parseValidityPeriodToDate("FIDE_STANDARD", "2026-13"))).toBe(true);
      expect(near(parseValidityPeriodToDate("FIDE_STANDARD", "2026-00"))).toBe(true);
    });

    it("garbage → now", () => {
      expect(near(parseValidityPeriodToDate("DWZ", "not-a-period"))).toBe(true);
    });
  });
});
