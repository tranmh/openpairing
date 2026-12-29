import { describe, test, expect, vi, beforeEach } from "vitest";

// Row mapping (rating / score / bracket-percentile column extraction) + the
// shared pagination arithmetic for queryTalentIndex. The leaderboard sorts by
// the bracket percentile; the age-adjusted score rides along for display.
// Sibling db-mock pattern to talent-query-pagination.test.ts.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { queryTalentIndex } from "../age-adjusted-query";
import { RANKINGS_MAX_PAGE } from "../ranking-query";

const mockCount = vi.mocked(db.rankingEntry.count);
const mockFindMany = vi.mocked(db.rankingEntry.findMany);

function row(overrides: Record<string, unknown> = {}) {
  return {
    personKey: "pkz:P1",
    name: "Young,Talent",
    birthYear: 2014,
    dwz: 1600,
    dwzAgeAdjusted: 400,
    dwzPercentile: 98.7,
    fideStd: null,
    fideStdAgeAdjusted: null,
    fideStdPercentile: null,
    fideRapid: null,
    fideRapidAgeAdjusted: null,
    fideRapidPercentile: null,
    fideBlitz: null,
    fideBlitzAgeAdjusted: null,
    fideBlitzPercentile: null,
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("queryTalentIndex", () => {
  test("maps the type's rating / score / bracket-percentile columns", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([row()]);

    const page = await queryTalentIndex({ type: "DWZ" });

    expect(page.rows[0]).toMatchObject({
      rank: 1,
      rating: 1600,
      score: 400,
      percentile: 98.7,
    });
  });

  test("extraction follows the requested type (FIDE Rapid)", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([
      row({
        dwz: null,
        dwzAgeAdjusted: null,
        dwzPercentile: null,
        fideRapid: 1900,
        fideRapidAgeAdjusted: 250,
        fideRapidPercentile: 95.0,
      }),
    ]);

    const page = await queryTalentIndex({ type: "FIDE_RAPID" });

    expect(page.rows[0]).toMatchObject({
      rating: 1900,
      score: 250,
      percentile: 95.0,
    });
  });

  test("a listed row may have a percentile but a null score (thin cohort)", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([row({ dwzAgeAdjusted: null })]);
    const page = await queryTalentIndex({ type: "DWZ" });
    expect(page.rows[0].score).toBeNull();
    expect(page.rows[0].percentile).toBe(98.7);
  });

  test("passes where/orderBy and pagination window to Prisma (bracket filter)", async () => {
    mockCount.mockResolvedValue(80);
    mockFindMany.mockResolvedValue([row()]);

    const page = await queryTalentIndex({
      type: "DWZ",
      ageBracket: "U14",
      referenceYear: 2026,
      page: 2,
    });

    expect(mockFindMany).toHaveBeenCalledWith({
      where: {
        active: true,
        dwzPercentile: { not: null },
        birthYear: { gte: 2013 },
      },
      orderBy: [
        { dwzPercentile: "desc" },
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

  test("no bracket → all ages (no birthYear filter)", async () => {
    mockCount.mockResolvedValue(1);
    mockFindMany.mockResolvedValue([row()]);
    await queryTalentIndex({ type: "DWZ" });
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { active: true, dwzPercentile: { not: null } },
      }),
    );
  });

  test("page clamps into [1, RANKINGS_MAX_PAGE]", async () => {
    mockCount.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);

    expect((await queryTalentIndex({ type: "DWZ", page: -1 })).page).toBe(1);
    expect(
      (await queryTalentIndex({ type: "DWZ", page: 10_000 })).page,
    ).toBe(RANKINGS_MAX_PAGE);
  });
});
