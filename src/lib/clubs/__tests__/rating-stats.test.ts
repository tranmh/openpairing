import { describe, it, expect, vi, beforeEach } from "vitest";

const mockQueryRaw = vi.fn();
const mockClubCount = vi.fn();
const mockEntryCount = vi.fn();
const mockClubFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    $queryRaw: (...a: unknown[]) => mockQueryRaw(...a),
    club: {
      count: (...a: unknown[]) => mockClubCount(...a),
      findMany: (...a: unknown[]) => mockClubFindMany(...a),
    },
    ratingListEntry: {
      count: (...a: unknown[]) => mockEntryCount(...a),
    },
  },
}));

import { Prisma } from "@/generated/prisma/client";
import { getRatingStats, normalizeHistogram } from "../rating-stats";

const OPTS = { min: 1000, max: 1800, step: 200 };

describe("normalizeHistogram", () => {
  it("produces a dense set of bins covering [min, max]", () => {
    const bins = normalizeHistogram([], OPTS);
    expect(bins.map((b) => b.from)).toEqual([1000, 1200, 1400, 1600, 1800]);
    expect(bins.every((b) => b.count === 0)).toBe(true);
  });

  it("assigns counts to the correct bin", () => {
    const bins = normalizeHistogram(
      [
        { bucket: 1200, count: 3 },
        { bucket: 1400, count: 5 },
      ],
      OPTS,
    );
    expect(bins.find((b) => b.from === 1200)!.count).toBe(3);
    expect(bins.find((b) => b.from === 1400)!.count).toBe(5);
  });

  it("folds buckets below min into the first bin", () => {
    const bins = normalizeHistogram([{ bucket: 600, count: 4 }], OPTS);
    expect(bins.find((b) => b.from === 1000)!.count).toBe(4);
  });

  it("folds buckets at/above max into the last bin", () => {
    const bins = normalizeHistogram(
      [
        { bucket: 1800, count: 2 },
        { bucket: 2400, count: 6 },
      ],
      OPTS,
    );
    expect(bins.find((b) => b.from === 1800)!.count).toBe(8);
  });

  it("snaps off-step buckets to the enclosing bin", () => {
    // step 200 display, but a 100-wide source bucket at 1300 lands in 1200.
    const bins = normalizeHistogram([{ bucket: 1300, count: 7 }], OPTS);
    expect(bins.find((b) => b.from === 1200)!.count).toBe(7);
  });

  it("labels the edge bins distinctly", () => {
    const bins = normalizeHistogram([], OPTS);
    expect(bins[0].label).toBe("<1200");
    expect(bins[bins.length - 1].label).toBe("1800+");
    expect(bins[1].label).toBe("1200–1399");
  });
});

describe("getRatingStats org filter (mock level)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQueryRaw.mockResolvedValue([]);
    mockClubCount.mockResolvedValue(0);
    mockEntryCount.mockResolvedValue(0);
    mockClubFindMany.mockResolvedValue([]);
  });

  /** Flatten a tagged-template $queryRaw call (incl. nested Prisma.sql
   *  fragments) into its final SQL text + bound values. */
  function renderedSql(call: unknown[]) {
    const [strings, ...values] = call as [TemplateStringsArray, ...never[]];
    const sql = Prisma.sql(strings, ...values);
    return { text: sql.sql, values: sql.values };
  }

  it("unfiltered: no ClubOrg join anywhere, counts stay on the Prisma client", async () => {
    await getRatingStats();

    // Only the two histogram queries hit $queryRaw.
    expect(mockQueryRaw).toHaveBeenCalledTimes(2);
    for (const call of mockQueryRaw.mock.calls) {
      const { text } = renderedSql(call);
      expect(text).not.toContain("ClubOrg");
    }
    expect(mockEntryCount).toHaveBeenCalledTimes(2);
    expect(mockClubCount).toHaveBeenCalledWith({
      where: { memberCount: { gt: 0 } },
    });
    for (const call of mockClubFindMany.mock.calls) {
      const where = (call[0] as { where: Record<string, unknown> }).where;
      expect(where).not.toHaveProperty("lvCode");
      expect(where).not.toHaveProperty("bezirkCode");
    }
  });

  it("lv filter reaches the histogram SQL via a ClubOrg EXISTS on the ZPS prefix", async () => {
    await getRatingStats({ lv: "C00" });

    // 2 histograms + 2 player counts move to raw SQL under a filter.
    expect(mockQueryRaw).toHaveBeenCalledTimes(4);
    expect(mockEntryCount).not.toHaveBeenCalled();
    for (const call of mockQueryRaw.mock.calls) {
      const { text, values } = renderedSql(call);
      expect(text).toContain('EXISTS');
      expect(text).toContain('"ClubOrg"');
      expect(text).toContain(`split_part(e."nationalId", '-', 1)`);
      expect(text).toContain('"lvCode" =');
      expect(text).not.toContain('"bezirkCode" =');
      expect(values).toContain("C00");
    }
  });

  it("bezirk filter binds the bezirkCode instead", async () => {
    await getRatingStats({ bezirk: "C03" });

    for (const call of mockQueryRaw.mock.calls) {
      const { text, values } = renderedSql(call);
      expect(text).toContain('"bezirkCode" =');
      expect(text).not.toContain('"lvCode" =');
      expect(values).toContain("C03");
    }
  });

  it("combined lv+bezirk binds both codes in one EXISTS", async () => {
    await getRatingStats({ lv: "C00", bezirk: "C03" });

    const { text, values } = renderedSql(mockQueryRaw.mock.calls[0]!);
    expect(text).toContain('"lvCode" =');
    expect(text).toContain('"bezirkCode" =');
    expect(values).toEqual(expect.arrayContaining(["C00", "C03"]));
  });

  it("club-based stats filter on the Club columns directly", async () => {
    await getRatingStats({ lv: "C00", bezirk: "C03" });

    expect(mockClubCount).toHaveBeenCalledWith({
      where: { memberCount: { gt: 0 }, lvCode: "C00", bezirkCode: "C03" },
    });
    expect(mockClubFindMany).toHaveBeenCalledTimes(2);
    for (const call of mockClubFindMany.mock.calls) {
      const where = (call[0] as { where: Record<string, unknown> }).where;
      expect(where.lvCode).toBe("C00");
      expect(where.bezirkCode).toBe("C03");
      expect(where.memberCount).toEqual({ gte: 5 });
    }
  });
});
