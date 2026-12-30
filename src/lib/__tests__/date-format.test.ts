// src/lib/__tests__/date-format.test.ts
import { describe, it, expect } from "vitest";
import { formatDateDDMMYYYY, formatDateISO, formatDateShortMonth } from "../date-format";

describe("formatDateDDMMYYYY", () => {
  it("formats a plain date as DD/MM/YYYY", () => {
    expect(formatDateDDMMYYYY(new Date("2026-03-15T00:00:00Z"))).toBe(
      "15/03/2026",
    );
  });

  it("does not shift a UTC-midnight birthdate by a day (tz-independent)", () => {
    // Regression: local-timezone getters (toLocaleDateString) shift a
    // UTC-midnight date backward by a day on any server west of UTC.
    const birthDate = new Date("1990-05-15T00:00:00Z");
    expect(formatDateDDMMYYYY(birthDate)).toBe("15/05/1990");
  });

  it("pads single-digit day and month", () => {
    expect(formatDateDDMMYYYY(new Date("2026-01-05T00:00:00Z"))).toBe(
      "05/01/2026",
    );
  });

  it("does not shift the year for a Jan-1 UTC-midnight date", () => {
    expect(formatDateDDMMYYYY(new Date("1990-01-01T00:00:00Z"))).toBe(
      "01/01/1990",
    );
  });

  it("pads a pre-1000 year to 4 digits", () => {
    const d = new Date(0);
    d.setUTCFullYear(190, 0, 1);
    expect(formatDateDDMMYYYY(d)).toBe("01/01/0190");
  });
});

describe("formatDateISO", () => {
  it("formats a plain date as YYYY-MM-DD", () => {
    expect(formatDateISO(new Date("2026-03-15T00:00:00Z"))).toBe(
      "2026-03-15",
    );
  });

  it("does not shift a UTC-midnight birthdate by a day (tz-independent)", () => {
    const birthDate = new Date("1990-05-15T00:00:00Z");
    expect(formatDateISO(birthDate)).toBe("1990-05-15");
  });

  it("pads single-digit day and month", () => {
    expect(formatDateISO(new Date("2026-01-05T00:00:00Z"))).toBe(
      "2026-01-05",
    );
  });

  it("does not shift the year for a Jan-1 UTC-midnight date", () => {
    expect(formatDateISO(new Date("1990-01-01T00:00:00Z"))).toBe(
      "1990-01-01",
    );
  });

  it("pads a pre-1000 year to 4 digits", () => {
    const d = new Date(0);
    d.setUTCFullYear(190, 0, 1);
    expect(formatDateISO(d)).toBe("0190-01-01");
  });
});

describe("formatDateShortMonth", () => {
  it("formats as DD Mon YYYY in en-GB", () => {
    expect(formatDateShortMonth(new Date(2026, 2, 15, 12))).toBe("15 Mar 2026");
  });

  it("pads the day and uses en-GB's short month name (ICU-independent)", () => {
    // The en-GB abbreviation of September depends on the ICU version ("Sep" /
    // "Sept"), so pin the structure, not the spelling: 2-digit day, the
    // runtime's en-GB short month, numeric year, in that order.
    const d = new Date(2026, 8, 5, 12);
    const parts = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).formatToParts(d);
    expect(parts.map((p) => p.type)).toEqual(["day", "literal", "month", "literal", "year"]);
    const month = parts.find((p) => p.type === "month")!.value;
    expect(month).toMatch(/^Sept?$/);
    expect(formatDateShortMonth(d)).toBe(`05 ${month} 2026`);
  });

  it("keeps a plain day stored at UTC midnight, whatever the server's time zone", () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      expect(formatDateShortMonth(new Date("2026-01-01T00:00:00.000Z"))).toBe("01 Jan 2026");
    } finally {
      process.env.TZ = zone;
    }
  });
});
