import { describe, it, expect, vi, afterEach } from "vitest";
import {
  archiveMonthToDate,
  DEFAULT_FIDE_ARCHIVE_BASE_URL,
  enumerateArchiveMonths,
  FIDE_ARCHIVE_EARLIEST_MONTH,
  fideArchiveFileName,
  fideArchiveUrl,
  isValidArchiveMonth,
  previousMonth,
} from "../fide-archive";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fideArchiveFileName — FIDE's dated naming scheme", () => {
  it("builds the documented pattern for each list type", () => {
    // Pinned against real files probed on ratings.fide.com (2026-08-05).
    expect(fideArchiveFileName("FIDE_STANDARD", "2015-01")).toBe(
      "standard_jan15frl_xml.zip",
    );
    expect(fideArchiveFileName("FIDE_RAPID", "2012-08")).toBe(
      "rapid_aug12frl_xml.zip",
    );
    expect(fideArchiveFileName("FIDE_BLITZ", "2026-12")).toBe(
      "blitz_dec26frl_xml.zip",
    );
  });

  it("zero-pads the two-digit year (2103 → '03', not '3')", () => {
    expect(fideArchiveFileName("FIDE_STANDARD", "2103-06")).toBe(
      "standard_jun03frl_xml.zip",
    );
  });

  it("rejects malformed months", () => {
    expect(() => fideArchiveFileName("FIDE_STANDARD", "2015-13")).toThrow(/Invalid/);
    expect(() => fideArchiveFileName("FIDE_STANDARD", "2015-1")).toThrow(/Invalid/);
    expect(() => fideArchiveFileName("FIDE_STANDARD", "201501")).toThrow(/Invalid/);
  });
});

describe("fideArchiveUrl", () => {
  it("defaults to the FIDE download host", () => {
    expect(fideArchiveUrl("FIDE_STANDARD", "2020-01")).toBe(
      `${DEFAULT_FIDE_ARCHIVE_BASE_URL}/standard_jan20frl_xml.zip`,
    );
  });

  it("honors the FIDE_ARCHIVE_BASE_URL mirror override, tolerating a trailing slash", () => {
    vi.stubEnv("FIDE_ARCHIVE_BASE_URL", "https://mirror.example/fide/");
    expect(fideArchiveUrl("FIDE_BLITZ", "2019-11")).toBe(
      "https://mirror.example/fide/blitz_nov19frl_xml.zip",
    );
  });
});

describe("isValidArchiveMonth", () => {
  it.each(["2012-08", "2026-01", "1999-12"])("accepts %s", (m) => {
    expect(isValidArchiveMonth(m)).toBe(true);
  });

  it.each(["2012-13", "2012-00", "2012-8", "aug12", "", "2012-08-01"])(
    "rejects %s",
    (m) => {
      expect(isValidArchiveMonth(m)).toBe(false);
    },
  );
});

describe("archiveMonthToDate — must match parseValidityPeriodToDate's FIDE normalization", () => {
  it("maps to the first of the month, UTC", () => {
    // The skip check compares this value BY EQUALITY against observedAt rows
    // written by the live capture — any drift silently disables dedup.
    expect(archiveMonthToDate("2015-01").toISOString()).toBe(
      "2015-01-01T00:00:00.000Z",
    );
    expect(archiveMonthToDate("2026-12").toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
  });
});

describe("previousMonth", () => {
  it("returns the prior calendar month", () => {
    expect(previousMonth(new Date(Date.UTC(2026, 7, 5)))).toBe("2026-07");
  });

  it("crosses the year boundary", () => {
    expect(previousMonth(new Date(Date.UTC(2026, 0, 15)))).toBe("2025-12");
  });
});

describe("enumerateArchiveMonths — ascending, inclusive", () => {
  it("enumerates within a year", () => {
    expect(enumerateArchiveMonths("2020-10", "2021-02")).toEqual([
      "2020-10",
      "2020-11",
      "2020-12",
      "2021-01",
      "2021-02",
    ]);
  });

  it("a single month is its own range", () => {
    expect(enumerateArchiveMonths("2015-06", "2015-06")).toEqual(["2015-06"]);
  });

  it("an inverted range is empty", () => {
    expect(enumerateArchiveMonths("2020-02", "2020-01")).toEqual([]);
  });

  it("full archive span starts at the earliest month and stays chronological", () => {
    const months = enumerateArchiveMonths(FIDE_ARCHIVE_EARLIEST_MONTH, "2026-07");
    expect(months[0]).toBe("2012-08");
    expect(months.at(-1)).toBe("2026-07");
    expect(months).toHaveLength(168); // 14 years × 12 months
    const sorted = [...months].sort();
    expect(months).toEqual(sorted); // "YYYY-MM" sorts lexicographically = chronologically
  });
});
