import { describe, test, expect } from "vitest";
import {
  ARCHIVE_DEFAULT_PAGE_SIZE,
  ARCHIVE_MAX_PAGE_SIZE,
  archiveListInput,
  archiveQueryString,
  archiveSkip,
  archiveTournamentDetailQuerySchema,
  archiveTournamentListQuerySchema,
  buildArchiveTournamentWhere,
  tournamentRefWhere,
  yearRangeFilter,
} from "../query-params";

function parse(params: Record<string, string>) {
  return archiveTournamentListQuerySchema.safeParse(
    archiveListInput(new URLSearchParams(params)),
  );
}

describe("archiveTournamentListQuerySchema", () => {
  test("defaults to the first page at the default page size", () => {
    const result = parse({});
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({
      page: 1,
      pageSize: ARCHIVE_DEFAULT_PAGE_SIZE,
    });
  });

  test("empty strings are treated as absent, not as invalid input", () => {
    const result = parse({ q: "  ", vkz: "", year: "", page: "" });
    expect(result.success).toBe(true);
    expect(result.success && result.data.q).toBeUndefined();
    expect(result.success && result.data.page).toBe(1);
  });

  test("coerces numeric params", () => {
    const result = parse({ year: "2014", page: "3", pageSize: "10" });
    expect(result.success && result.data).toMatchObject({
      year: 2014,
      page: 3,
      pageSize: 10,
    });
  });

  test("rejects a page size above the cap instead of silently clamping", () => {
    expect(parse({ pageSize: String(ARCHIVE_MAX_PAGE_SIZE + 1) }).success).toBe(
      false,
    );
  });

  test("rejects page 0, negative pages and non-numeric pages", () => {
    for (const page of ["0", "-1", "abc"]) {
      expect(parse({ page }).success).toBe(false);
    }
  });

  test("rejects a one-character search term", () => {
    expect(parse({ q: "a" }).success).toBe(false);
    expect(parse({ q: "ab" }).success).toBe(true);
  });

  test("rejects a vkz with separators or overlong codes", () => {
    expect(parse({ vkz: "C0327" }).success).toBe(true);
    expect(parse({ vkz: "C03 27" }).success).toBe(false);
    expect(parse({ vkz: "C".repeat(17) }).success).toBe(false);
  });

  test("rejects implausible years", () => {
    expect(parse({ year: "1899" }).success).toBe(false);
    expect(parse({ year: "3000" }).success).toBe(false);
  });
});

describe("archiveTournamentDetailQuerySchema", () => {
  test("games defaults to false and accepts both truthy spellings", () => {
    expect(archiveTournamentDetailQuerySchema.parse({}).games).toBe(false);
    expect(archiveTournamentDetailQuerySchema.parse({ games: "1" }).games).toBe(true);
    expect(archiveTournamentDetailQuerySchema.parse({ games: "true" }).games).toBe(
      true,
    );
    expect(archiveTournamentDetailQuerySchema.parse({ games: "0" }).games).toBe(false);
  });

  test("rejects an unknown value rather than guessing", () => {
    expect(archiveTournamentDetailQuerySchema.safeParse({ games: "yes" }).success).toBe(
      false,
    );
  });
});

describe("buildArchiveTournamentWhere", () => {
  test("no filters → match everything", () => {
    expect(buildArchiveTournamentWhere({})).toEqual({});
  });

  test("q searches name and tournament code case-insensitively", () => {
    expect(buildArchiveTournamentWhere({ q: "Open" })).toEqual({
      AND: [
        {
          OR: [
            { name: { contains: "Open", mode: "insensitive" } },
            { tcode: { contains: "Open", mode: "insensitive" } },
          ],
        },
      ],
    });
  });

  test("vkz is a prefix filter so a Bezirk code matches its clubs", () => {
    expect(buildArchiveTournamentWhere({ vkz: "C03" })).toEqual({
      AND: [{ organisationVkz: { startsWith: "C03", mode: "insensitive" } }],
    });
  });

  test("filters combine with AND", () => {
    const where = buildArchiveTournamentWhere({ q: "Open", vkz: "C0", year: 2014 });
    expect((where.AND as unknown[]).length).toBe(3);
  });
});

describe("yearRangeFilter", () => {
  test("is a half-open UTC range, so no timezone shifts a Jan 1 tournament out", () => {
    const range = yearRangeFilter(2014);
    expect(range.gte.toISOString()).toBe("2014-01-01T00:00:00.000Z");
    expect(range.lt.toISOString()).toBe("2015-01-01T00:00:00.000Z");
  });
});

describe("archiveSkip", () => {
  test("page 1 skips nothing; later pages skip whole pages", () => {
    expect(archiveSkip(1, 25)).toBe(0);
    expect(archiveSkip(3, 25)).toBe(50);
  });

  test("degenerate input never produces a negative offset", () => {
    expect(archiveSkip(0, 25)).toBe(0);
    expect(archiveSkip(-4, 25)).toBe(0);
  });
});

describe("archiveQueryString", () => {
  test("omits defaults so the clean URL stays clean", () => {
    expect(archiveQueryString({ page: 1, pageSize: ARCHIVE_DEFAULT_PAGE_SIZE })).toBe(
      "",
    );
  });

  test("keeps the active filters when paging", () => {
    const qs = archiveQueryString(
      { q: "Open", vkz: "C03", year: 2014, page: 1, pageSize: ARCHIVE_DEFAULT_PAGE_SIZE },
      { page: 2 },
    );
    expect(qs).toBe("?q=Open&vkz=C03&year=2014&page=2");
  });

  test("retains a non-default page size", () => {
    expect(archiveQueryString({ page: 1, pageSize: 10 })).toBe("?pageSize=10");
  });
});

describe("tournamentRefWhere", () => {
  test("digits resolve as the legacy numeric id", () => {
    expect(tournamentRefWhere("12345")).toEqual({ legacyId: 12345 });
  });

  test("anything else resolves as our cuid", () => {
    expect(tournamentRefWhere("clx0abc123")).toEqual({ id: "clx0abc123" });
  });

  test("an oversized digit run is treated as an id, not a 32-bit overflow", () => {
    expect(tournamentRefWhere("9999999999")).toEqual({ id: "9999999999" });
  });
});
