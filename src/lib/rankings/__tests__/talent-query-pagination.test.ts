import { describe, test, expect, vi, beforeEach } from "vitest";

// ─── Batch 08 audit: direct coverage for queryTalents ─────
//
// talent-query.test.ts only covered the pure where/orderBy builders. This
// adds the row mapping (delta / percentile column extraction, incl. the window
// selector) and the shared pagination arithmetic. Sibling db-mock pattern.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { queryTalents } from "../talent-query";
import { RANKINGS_MAX_PAGE } from "../ranking-query";

const mockCount = vi.mocked(db.rankingEntry.count);
const mockFindMany = vi.mocked(db.rankingEntry.findMany);

function talentRow(overrides: Record<string, unknown> = {}) {
  return {
    personKey: "pkz:P1",
    name: "Young,Talent",
    birthYear: 2012,
    dwzPercentileDelta1m: 2.0,
    dwzPercentileDelta12m: 7.5,
    dwzPercentile: 88.2,
    fideStdPercentileDelta12m: null,
    fideStdPercentile: null,
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("queryTalents", () => {
  test("maps the type's delta column to delta and percentile column to percentile", async () => {
    mockCount.mockResolvedValue(2);
    mockFindMany.mockResolvedValue([
      talentRow(),
      talentRow({
        personKey: "pkz:P2",
        dwzPercentileDelta12m: 3.1,
        dwzPercentile: null, // delta materialized but current cohort < 30
      }),
    ]);

    const page = await queryTalents({ type: "DWZ", referenceYear: 2026 });

    expect(page.rows[0]).toMatchObject({
      rank: 1,
      delta: 7.5,
      percentile: 88.2,
    });
    expect(page.rows[1]).toMatchObject({
      rank: 2,
      delta: 3.1,
      percentile: null,
    });
  });

  test("the window selects which delta horizon becomes `delta`", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([talentRow()]);
    const page = await queryTalents({ type: "DWZ", window: "1m" });
    expect(page.rows[0].delta).toBe(2.0); // dwzPercentileDelta1m
  });

  test("delta/percentile extraction follows the requested rating type", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([
      talentRow({
        dwzPercentileDelta12m: null,
        dwzPercentile: null,
        fideStdPercentileDelta12m: 4.2,
        fideStdPercentile: 91.0,
      }),
    ]);

    const page = await queryTalents({
      type: "FIDE_STANDARD",
      referenceYear: 2026,
    });

    expect(page.rows[0].delta).toBe(4.2);
    expect(page.rows[0].percentile).toBe(91.0);
  });

  test("passes the talent where/orderBy and pagination window to Prisma", async () => {
    mockCount.mockResolvedValue(80);
    mockFindMany.mockResolvedValue([talentRow()]);

    const page = await queryTalents({
      type: "DWZ",
      ageBracket: "U14",
      referenceYear: 2026,
      page: 2,
    });

    expect(mockFindMany).toHaveBeenCalledWith({
      where: {
        active: true,
        dwzPercentileDelta12m: { not: null },
        birthYear: { gte: 2013 },
      },
      orderBy: [
        { dwzPercentileDelta12m: "desc" },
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

  test("page clamps into [1, RANKINGS_MAX_PAGE] like the directory query", async () => {
    mockCount.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);

    expect((await queryTalents({ type: "DWZ", page: -1 })).page).toBe(1);
    expect((await queryTalents({ type: "DWZ", page: 10_000 })).page).toBe(
      RANKINGS_MAX_PAGE,
    );
  });
});
