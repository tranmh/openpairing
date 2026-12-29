import { describe, test, expect, vi, beforeEach } from "vitest";

// ─── Batch 08 audit: direct coverage for queryRankings + personRank ─────
//
// ranking-query.test.ts only covered the pure where/orderBy builders; the
// pagination arithmetic (skip/rank numbering, page clamping, deep-offset cap,
// capped flag) and personRank had no tests. The db is mocked following the
// profile-chips.test.ts / ko-calculator.test.ts sibling pattern.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import {
  queryRankings,
  personRank,
  RANKINGS_PAGE_SIZE,
  RANKINGS_MAX_PAGE,
} from "../ranking-query";

const mockCount = vi.mocked(db.rankingEntry.count);
const mockFindMany = vi.mocked(db.rankingEntry.findMany);
const mockFindUnique = vi.mocked(db.rankingEntry.findUnique);

function rows(n: number, offset = 0) {
  return Array.from({ length: n }, (_, i) => ({
    personKey: `pkz:P${offset + i + 1}`,
    name: `Player ${offset + i + 1}`,
    dwz: 2400 - (offset + i),
  })) as never[];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("queryRankings pagination", () => {
  test("default page 1: skip 0, take 50, ranks 1..n", async () => {
    mockCount.mockResolvedValue(120);
    mockFindMany.mockResolvedValue(rows(50));

    const page = await queryRankings({ type: "DWZ" });

    expect(mockFindMany).toHaveBeenCalledWith({
      where: { dwz: { not: null }, active: true },
      orderBy: [{ dwz: "desc" }, { name: "asc" }, { personKey: "asc" }],
      skip: 0,
      take: RANKINGS_PAGE_SIZE,
    });
    expect(page.page).toBe(1);
    expect(page.rows[0].rank).toBe(1);
    expect(page.rows[49].rank).toBe(50);
    expect(page.total).toBe(120);
    expect(page.totalPages).toBe(3); // ceil(120 / 50)
    expect(page.pageSize).toBe(50);
    expect(page.capped).toBe(false);
  });

  test("page 3 of 120: skip 100, ranks continue at 101 (offset arithmetic)", async () => {
    mockCount.mockResolvedValue(120);
    mockFindMany.mockResolvedValue(rows(20, 100));

    const page = await queryRankings({ type: "DWZ", page: 3 });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 100, take: 50 }),
    );
    expect(page.rows).toHaveLength(20);
    expect(page.rows[0].rank).toBe(101);
    expect(page.rows[19].rank).toBe(120);
    // Row payload survives the rank merge.
    expect(page.rows[0].personKey).toBe("pkz:P101");
  });

  test("page 0, negative, and fractional pages clamp to page 1", async () => {
    mockCount.mockResolvedValue(10);
    mockFindMany.mockResolvedValue(rows(10));

    for (const bad of [0, -3, 0.9]) {
      mockFindMany.mockClear();
      const page = await queryRankings({ type: "DWZ", page: bad });
      expect(page.page).toBe(1);
      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0 }),
      );
    }
  });

  test("fractional page 2.7 truncates to 2, not rounds to 3", async () => {
    mockCount.mockResolvedValue(200);
    mockFindMany.mockResolvedValue(rows(50, 50));

    const page = await queryRankings({ type: "DWZ", page: 2.7 });

    expect(page.page).toBe(2);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 50 }),
    );
  });

  test("deep-offset guard: page beyond RANKINGS_MAX_PAGE clamps to page 200", async () => {
    mockCount.mockResolvedValue(50_000);
    mockFindMany.mockResolvedValue(rows(50, 9950));

    const page = await queryRankings({ type: "DWZ", page: 999 });

    expect(page.page).toBe(RANKINGS_MAX_PAGE);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: (RANKINGS_MAX_PAGE - 1) * 50 }),
    );
    // Rank numbering stays consistent with the clamped page.
    expect(page.rows[0].rank).toBe(9951);
  });

  test("capped flag boundary: exactly 10000 reachable rows is NOT capped, 10001 is", async () => {
    const limit = RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE; // 10 000

    mockCount.mockResolvedValue(limit);
    mockFindMany.mockResolvedValue(rows(50));
    let page = await queryRankings({ type: "DWZ" });
    expect(page.capped).toBe(false);
    expect(page.totalPages).toBe(RANKINGS_MAX_PAGE);

    mockCount.mockResolvedValue(limit + 1);
    page = await queryRankings({ type: "DWZ" });
    expect(page.capped).toBe(true);
    // totalPages is the REACHABLE page count, capped at 200 (ceil would be 201).
    expect(page.totalPages).toBe(RANKINGS_MAX_PAGE);
  });

  test("empty result set: no rows, zero pages, not capped", async () => {
    mockCount.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);

    const page = await queryRankings({ type: "DWZ", page: 1 });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.totalPages).toBe(0);
    expect(page.capped).toBe(false);
  });

  test("filters flow into BOTH the count and the findMany where", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue(rows(1));

    await queryRankings({
      type: "FIDE_BLITZ",
      state: "Bayern",
      referenceYear: 2026,
      ageBracket: "U14",
    });

    const expectedWhere = {
      fideBlitz: { not: null },
      active: true,
      state: "Bayern",
      birthYear: { gte: 2013 },
    };
    expect(mockCount).toHaveBeenCalledWith({ where: expectedWhere });
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
  });
});

describe("personRank", () => {
  function person(overrides: Record<string, unknown> = {}) {
    return {
      personKey: "fide:123",
      dwz: 1900,
      fideStd: 2000,
      fideRapid: null,
      fideBlitz: null,
      clubSlug: "sc-aktiv",
      state: "Bayern",
      federation: "GER",
      active: true,
      ...overrides,
    } as never;
  }

  test("standard competition ranking: 1 + strictly-better actives in scope", async () => {
    mockFindUnique.mockResolvedValue(person());
    mockCount.mockResolvedValue(41);

    const rank = await personRank("fide:123", {
      type: "DWZ",
      clubSlug: "sc-aktiv",
    });

    expect(rank).toBe(42);
    expect(mockCount).toHaveBeenCalledWith({
      where: { active: true, dwz: { gt: 1900 }, clubSlug: "sc-aktiv" },
    });
  });

  test("scope-less rank counts globally; all scope filters combine", async () => {
    mockFindUnique.mockResolvedValue(person());
    mockCount.mockResolvedValue(0);

    expect(await personRank("fide:123", { type: "FIDE_STANDARD" })).toBe(1);
    expect(mockCount).toHaveBeenCalledWith({
      where: { active: true, fideStd: { gt: 2000 } },
    });

    await personRank("fide:123", {
      type: "DWZ",
      clubSlug: "sc-aktiv",
      state: "Bayern",
      federation: "GER",
    });
    expect(mockCount).toHaveBeenLastCalledWith({
      where: {
        active: true,
        dwz: { gt: 1900 },
        clubSlug: "sc-aktiv",
        state: "Bayern",
        federation: "GER",
      },
    });
  });

  test("null for unknown, inactive, unrated-in-type, or out-of-scope persons", async () => {
    mockFindUnique.mockResolvedValue(null);
    expect(await personRank("pkz:P9", { type: "DWZ" })).toBeNull();

    mockFindUnique.mockResolvedValue(person({ active: false }));
    expect(await personRank("fide:123", { type: "DWZ" })).toBeNull();

    mockFindUnique.mockResolvedValue(person());
    expect(await personRank("fide:123", { type: "FIDE_RAPID" })).toBeNull();

    // Person exists but is not in the requested club/state/federation.
    expect(
      await personRank("fide:123", { type: "DWZ", clubSlug: "other-club" }),
    ).toBeNull();
    expect(
      await personRank("fide:123", { type: "DWZ", state: "Hessen" }),
    ).toBeNull();
    expect(
      await personRank("fide:123", { type: "DWZ", federation: "AUT" }),
    ).toBeNull();

    expect(mockCount).not.toHaveBeenCalled();
  });
});
