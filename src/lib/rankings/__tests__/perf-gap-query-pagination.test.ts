import { describe, test, expect, vi, beforeEach } from "vitest";

// Direct coverage for queryPerfGap: the row mapping (gap / games column
// extraction) and the shared pagination arithmetic. Sibling db-mock pattern of
// talent-query-pagination.test.ts.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { queryPerfGap } from "../perf-gap-query";
import { RANKINGS_MAX_PAGE } from "../ranking-query";

const mockCount = vi.mocked(db.rankingEntry.count);
const mockFindMany = vi.mocked(db.rankingEntry.findMany);

function perfRow(overrides: Record<string, unknown> = {}) {
  return {
    personKey: "pkz:P1",
    name: "Under,Rated",
    birthYear: 2004,
    dwz: 1760,
    dwzPerfGap: 140,
    perfGameCount: 32,
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("queryPerfGap", () => {
  test("maps dwzPerfGap → gap and perfGameCount → games, with 1-based rank", async () => {
    mockCount.mockResolvedValue(2);
    mockFindMany.mockResolvedValue([
      perfRow(),
      perfRow({ personKey: "pkz:P2", dwzPerfGap: 95, perfGameCount: 11 }),
    ]);

    const page = await queryPerfGap({ referenceYear: 2026 });

    expect(page.rows[0]).toMatchObject({ rank: 1, gap: 140, games: 32 });
    expect(page.rows[1]).toMatchObject({ rank: 2, gap: 95, games: 11 });
  });

  test("passes the perf-gap where/orderBy and pagination window to Prisma", async () => {
    mockCount.mockResolvedValue(80);
    mockFindMany.mockResolvedValue([perfRow()]);

    const page = await queryPerfGap({
      ageBracket: "U20",
      referenceYear: 2026,
      page: 2,
    });

    expect(mockFindMany).toHaveBeenCalledWith({
      where: {
        active: true,
        dwzPerfGap: { not: null },
        birthYear: { gte: 2007 },
      },
      orderBy: [
        { dwzPerfGap: "desc" },
        { name: "asc" },
        { personKey: "asc" },
      ],
      skip: 50,
      take: 50,
    });
    expect(page.rows[0].rank).toBe(51);
    expect(page.totalPages).toBe(2);
    expect(page.capped).toBe(false);
  });

  test("page clamps into [1, RANKINGS_MAX_PAGE]", async () => {
    mockCount.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);

    expect((await queryPerfGap({ page: -5 })).page).toBe(1);
    expect((await queryPerfGap({ page: 10_000 })).page).toBe(RANKINGS_MAX_PAGE);
  });

  test("flags capped when total exceeds the deep-offset window", async () => {
    mockCount.mockResolvedValue(RANKINGS_MAX_PAGE * 50 + 1);
    mockFindMany.mockResolvedValue([perfRow()]);
    const page = await queryPerfGap({});
    expect(page.capped).toBe(true);
    expect(page.totalPages).toBe(RANKINGS_MAX_PAGE);
  });
});
