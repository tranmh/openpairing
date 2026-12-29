// Unit coverage for the shared rating-list search core (search-query.ts) —
// previously the only untested module in this directory. The db is mocked;
// merge/sort behavior itself is pinned in search-merge.test.ts, so here we
// pin the QUERY ASSEMBLY (where clause, variants, wildcard), the
// clamp/validation helpers, and the over-fetch / hasMore arithmetic.

import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  MIN_SEARCH_TERM,
  VALID_RATING_TYPES,
  isTermLongEnough,
  isValidType,
  parseSearchParams,
  searchRatingEntries,
} from "../search-query";
import { OVERFETCH_FACTOR, type RawSearchEntry } from "../search-merge";

const mockFindMany = vi.mocked(db.ratingListEntry.findMany);

function rawEntry(overrides: Partial<RawSearchEntry> = {}): RawSearchEntry {
  return {
    id: `id-${Math.random().toString(36).slice(2)}`,
    name: "Test,Player",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    dwzIndex: null,
    membershipActive: null,
    ratingList: { type: "DWZ", validityPeriod: "202617" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
});

function params(over: Partial<ReturnType<typeof parseSearchParams>> = {}) {
  return { q: "", club: "", type: null, limit: 50, offset: 0, ...over };
}

describe("parseSearchParams", () => {
  const parse = (qs: string) => parseSearchParams(new URLSearchParams(qs));

  test("defaults: empty q/club, null type, limit 50, offset 0", () => {
    expect(parse("")).toEqual({
      q: "",
      club: "",
      type: null,
      limit: DEFAULT_SEARCH_LIMIT,
      offset: 0,
    });
  });

  test("trims q and club", () => {
    const p = parse("q=%20Tran%20&club=%20SC%20Alt%20");
    expect(p.q).toBe("Tran");
    expect(p.club).toBe("SC Alt");
  });

  test.each([
    ["limit=0", 1],
    ["limit=-5", 1],
    ["limit=1", 1],
    ["limit=400", MAX_SEARCH_LIMIT],
    ["limit=401", MAX_SEARCH_LIMIT],
    ["limit=abc", DEFAULT_SEARCH_LIMIT],
    ["limit=", DEFAULT_SEARCH_LIMIT],
    ["limit=25", 25],
  ])("%s → limit %i", (qs, expected) => {
    expect(parse(qs).limit).toBe(expected);
  });

  test.each([
    ["offset=-1", 0],
    ["offset=abc", 0],
    ["offset=", 0],
    ["offset=100", 100],
  ])("%s → offset %i", (qs, expected) => {
    expect(parse(qs).offset).toBe(expected);
  });

  test("type is passed through verbatim (validation is isValidType's job)", () => {
    expect(parse("type=FIDE_BLITZ").type).toBe("FIDE_BLITZ");
    expect(parse("type=GARBAGE").type).toBe("GARBAGE");
  });
});

describe("isValidType", () => {
  test.each(VALID_RATING_TYPES)("accepts %s", (t) => {
    expect(isValidType(t)).toBe(true);
  });

  test("accepts null and empty string as 'no filter'", () => {
    expect(isValidType(null)).toBe(true);
    // "" is falsy → no filter is applied downstream either, so this is
    // consistent, not a hole.
    expect(isValidType("")).toBe(true);
  });

  test("rejects unknown types", () => {
    expect(isValidType("ELO")).toBe(false);
    expect(isValidType("fide_standard")).toBe(false);
  });
});

describe("isTermLongEnough", () => {
  test("MIN_SEARCH_TERM chars in q suffice", () => {
    expect(isTermLongEnough(params({ q: "ab" }))).toBe(true);
    expect(isTermLongEnough(params({ q: "a" }))).toBe(false);
  });

  test("club alone can satisfy the minimum", () => {
    expect(isTermLongEnough(params({ club: "SC" }))).toBe(true);
    expect(isTermLongEnough(params({ q: "a", club: "b" }))).toBe(false);
  });

  test("MIN_SEARCH_TERM is 2 (public API contract)", () => {
    expect(MIN_SEARCH_TERM).toBe(2);
  });
});

describe("searchRatingEntries — where clause assembly", () => {
  test("always excludes in-progress lists via playerCount > 0", async () => {
    await searchRatingEntries(params({ q: "Tran" }));

    const arg = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where.ratingList).toEqual({ playerCount: { gt: 0 } });
  });

  test("type filter lands inside the ratingList relation filter", async () => {
    await searchRatingEntries(params({ q: "Tran", type: "FIDE_RAPID" }));

    const arg = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where.ratingList).toEqual({
      playerCount: { gt: 0 },
      type: "FIDE_RAPID",
    });
  });

  test("club filter is a case-insensitive contains", async () => {
    await searchRatingEntries(params({ club: "Altbach" }));

    const arg = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where.club).toEqual({ contains: "Altbach", mode: "insensitive" });
    expect(arg.where.OR).toBeUndefined();
  });

  test("plain q → startsWith name clauses plus exact fideId/nationalId", async () => {
    await searchRatingEntries(params({ q: "Tran" }));

    const arg = mockFindMany.mock.calls[0][0] as {
      where: { OR: Record<string, unknown>[] };
    };
    expect(arg.where.OR).toEqual([
      { name: { startsWith: "Tran", mode: "insensitive" } },
      { fideId: "Tran" },
      { nationalId: "Tran" },
    ]);
  });

  test("leading '*' switches name matching to contains and is stripped from the term", async () => {
    await searchRatingEntries(params({ q: "*ran" }));

    const arg = mockFindMany.mock.calls[0][0] as {
      where: { OR: Record<string, unknown>[] };
    };
    expect(arg.where.OR).toEqual([
      { name: { contains: "ran", mode: "insensitive" } },
      { fideId: "ran" },
      { nationalId: "ran" },
    ]);
  });

  test("umlaut query expands to the ASCII fold (Müller also finds Mueller)", async () => {
    await searchRatingEntries(params({ q: "Müller" }));

    const arg = mockFindMany.mock.calls[0][0] as {
      where: { OR: { name?: { startsWith: string } }[] };
    };
    const nameTerms = arg.where.OR.filter((c) => c.name).map(
      (c) => c.name!.startsWith,
    );
    expect(nameTerms).toContain("Müller");
    expect(nameTerms).toContain("Mueller");
  });

  test("comma-spacing variants are OR-expanded (Tran,Minh also finds 'Tran, Minh')", async () => {
    await searchRatingEntries(params({ q: "Tran,Minh" }));

    const arg = mockFindMany.mock.calls[0][0] as {
      where: { OR: { name?: { startsWith: string } }[] };
    };
    const nameTerms = arg.where.OR.filter((c) => c.name).map(
      (c) => c.name!.startsWith,
    );
    expect(nameTerms).toContain("Tran,Minh");
    expect(nameTerms).toContain("Tran, Minh");
  });

  test("q and club combine (AND) in one query", async () => {
    await searchRatingEntries(params({ q: "Tran", club: "SC" }));

    const arg = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where.club).toEqual({ contains: "SC", mode: "insensitive" });
    expect(arg.where.OR).toBeDefined();
  });

  test("orders raw rows by name ascending (pre-merge)", async () => {
    await searchRatingEntries(params({ q: "Tran" }));
    const arg = mockFindMany.mock.calls[0][0] as { orderBy: unknown };
    expect(arg.orderBy).toEqual({ name: "asc" });
  });
});

describe("searchRatingEntries — over-fetch and pagination arithmetic", () => {
  test("fetches limit * OVERFETCH_FACTOR raw rows", async () => {
    await searchRatingEntries(params({ q: "Tran", limit: 50 }));

    const arg = mockFindMany.mock.calls[0][0] as { take: number; skip: number };
    expect(arg.take).toBe(50 * OVERFETCH_FACTOR);
    expect(arg.skip).toBe(0);
  });

  test("a later page reads from the first raw row, enough for offset + limit humans (RISK-015)", async () => {
    await searchRatingEntries(params({ q: "Tran", limit: 50, offset: 50 }));

    const arg = mockFindMany.mock.calls[0][0] as { skip: number; take: number };
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(100 * OVERFETCH_FACTOR);
  });

  test("fetch cap: MAX limit still respects MAX_SEARCH_LIMIT * OVERFETCH_FACTOR", async () => {
    await searchRatingEntries(params({ q: "Tran", limit: MAX_SEARCH_LIMIT }));

    const arg = mockFindMany.mock.calls[0][0] as { take: number };
    expect(arg.take).toBe(MAX_SEARCH_LIMIT * OVERFETCH_FACTOR);
  });

  test("slices merged rows to limit and merges duplicates of one human", async () => {
    // Three raw rows for the SAME human (fideId) + one distinct human.
    mockFindMany.mockResolvedValue([
      rawEntry({ name: "Alpha,A", fideId: "111", ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-06" } }),
      rawEntry({ name: "Alpha,A", fideId: "111", ratingList: { type: "FIDE_RAPID", validityPeriod: "2026-06" } }),
      rawEntry({ name: "Alpha,A", fideId: "111", ratingList: { type: "FIDE_BLITZ", validityPeriod: "2026-06" } }),
      rawEntry({ name: "Beta,B", fideId: "222", ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-06" } }),
    ] as never);

    const result = await searchRatingEntries(params({ q: "Al", limit: 50 }));

    expect(result.entries).toHaveLength(2);
    expect(result.entries[0].name).toBe("Alpha,A");
    expect(Object.keys(result.entries[0].ratings)).toHaveLength(3);
    expect(result.hasMore).toBe(false);
  });

  test("hasMore is true when more merged rows exist than limit", async () => {
    mockFindMany.mockResolvedValue(
      Array.from({ length: 3 }, (_, i) =>
        rawEntry({ name: `P${i},X`, fideId: String(100 + i) }),
      ) as never,
    );

    const result = await searchRatingEntries(params({ q: "P", limit: 2 }));

    expect(result.entries).toHaveLength(2);
    expect(result.hasMore).toBe(true);
  });

  test("hasMore is true when the raw window filled up exactly (page may continue)", async () => {
    const fetchLimit = 2 * OVERFETCH_FACTOR;
    // All raw rows merge into ONE human — fewer merged rows than limit, but
    // the raw window was full, so more raw rows may exist behind it.
    mockFindMany.mockResolvedValue(
      Array.from({ length: fetchLimit }, () =>
        rawEntry({ name: "Same,Human", fideId: "999" }),
      ) as never,
    );

    const result = await searchRatingEntries(params({ q: "Sa", limit: 2 }));

    expect(result.entries).toHaveLength(1);
    expect(result.hasMore).toBe(true);
  });

  test("hasMore is false when the raw window came back short and merges fit the limit", async () => {
    mockFindMany.mockResolvedValue([rawEntry({ name: "Only,One" })] as never);

    const result = await searchRatingEntries(params({ q: "On", limit: 50 }));

    expect(result.entries).toHaveLength(1);
    expect(result.hasMore).toBe(false);
  });

  test("returns merged rows sorted by normalized name (DSB/FIDE spellings interleave)", async () => {
    mockFindMany.mockResolvedValue([
      rawEntry({ name: "Zzz,Aaa", fideId: "1" }),
      rawEntry({ name: "Müller,Hans", fideId: "2" }),
      rawEntry({ name: "Mueller,Anna", fideId: "3" }),
    ] as never);

    const result = await searchRatingEntries(params({ q: "M", limit: 50 }));

    expect(result.entries.map((e) => e.name)).toEqual([
      "Mueller,Anna",
      "Müller,Hans",
      "Zzz,Aaa",
    ]);
  });
});
