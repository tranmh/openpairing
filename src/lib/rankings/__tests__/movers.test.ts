import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    $queryRawUnsafe: vi.fn(),
    // The consent post-filter's single OPT_OUT lookup.
    playerProfile: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import {
  buildMoversSql,
  clampMoverLimit,
  loadMovers,
  mapMoverRows,
  moverWindowStart,
  resolveBaselineRating,
  MOVERS_DEFAULT_LIMIT,
  MOVERS_MAX_LIMIT,
  MOVER_WINDOWS,
  type MoverSqlRow,
} from "../movers";

const mockQuery = vi.mocked(db.$queryRawUnsafe);
const mockOptOut = vi.mocked(db.playerProfile.findMany);

beforeEach(() => {
  vi.resetAllMocks();
  // Default: nobody opted out.
  mockOptOut.mockResolvedValue([] as never);
});

function sqlRow(overrides: Partial<MoverSqlRow> = {}): MoverSqlRow {
  return {
    subjectKey: "P1",
    name: "Muster,Max",
    title: null,
    club: "SC Musterstadt",
    club_slug: "sc-musterstadt",
    birth_year: 2010,
    pkz: "P1",
    fide_id: null,
    dwz_index: 12,
    current_rating: 1500,
    previous_rating: 1413,
    observed_at: new Date("2026-07-20T00:00:00Z"),
    ...overrides,
  };
}

describe("clampMoverLimit", () => {
  test("defaults when unset or not finite", () => {
    expect(clampMoverLimit()).toBe(MOVERS_DEFAULT_LIMIT);
    expect(clampMoverLimit(Number.NaN)).toBe(MOVERS_DEFAULT_LIMIT);
    expect(clampMoverLimit(Number.POSITIVE_INFINITY)).toBe(MOVERS_DEFAULT_LIMIT);
  });

  test("clamps to [1, MOVERS_MAX_LIMIT] and truncates", () => {
    expect(clampMoverLimit(0)).toBe(1);
    expect(clampMoverLimit(-40)).toBe(1);
    expect(clampMoverLimit(10.9)).toBe(10);
    expect(clampMoverLimit(MOVERS_MAX_LIMIT)).toBe(MOVERS_MAX_LIMIT);
    expect(clampMoverLimit(MOVERS_MAX_LIMIT + 1)).toBe(MOVERS_MAX_LIMIT);
    expect(clampMoverLimit(100_000)).toBe(MOVERS_MAX_LIMIT);
  });
});

describe("moverWindowStart", () => {
  const now = new Date("2026-07-27T12:00:00Z");

  test("subtracts the window in days", () => {
    expect(moverWindowStart(30, now).toISOString()).toBe(
      "2026-06-27T12:00:00.000Z",
    );
    expect(moverWindowStart(90, now).toISOString()).toBe(
      "2026-04-28T12:00:00.000Z",
    );
    expect(moverWindowStart(365, now).toISOString()).toBe(
      "2025-07-27T12:00:00.000Z",
    );
  });

  test("the offered windows are exactly 30 / 90 / 365", () => {
    expect(MOVER_WINDOWS).toEqual([30, 90, 365]);
  });
});

describe("resolveBaselineRating (the documented baseline rule)", () => {
  test("rule 1: the snapshot at-or-before the window start wins", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: 1400,
        inWindowCount: 3,
        firstInWindowRating: 1450,
      }),
    ).toBe(1400);
  });

  test("rule 1 wins even when the in-window baseline would look better", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: 1600,
        inWindowCount: 2,
        firstInWindowRating: 1000,
      }),
    ).toBe(1600);
  });

  test("rule 2: no pre-window snapshot → earliest in-window with >= 2 snapshots", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: null,
        inWindowCount: 2,
        firstInWindowRating: 1200,
      }),
    ).toBe(1200);
  });

  test("rule 3: a single in-window snapshot and nothing before → excluded", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: null,
        inWindowCount: 1,
        firstInWindowRating: 1200,
      }),
    ).toBeNull();
  });

  test("rule 3: >= 2 in-window but no first rating → excluded", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: null,
        inWindowCount: 5,
        firstInWindowRating: null,
      }),
    ).toBeNull();
  });

  test("a zero baseline before the window is still returned (SQL filters 0 separately)", () => {
    expect(
      resolveBaselineRating({
        ratingBeforeWindow: 0,
        inWindowCount: 2,
        firstInWindowRating: 1200,
      }),
    ).toBe(0);
  });
});

describe("buildMoversSql", () => {
  const windowStart = new Date("2026-06-27T00:00:00Z");

  test("DWZ up: joins RankingEntry on pkz, gainers first", () => {
    const { sql, values } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "up",
      limit: 50,
    });
    expect(sql).toContain(`JOIN "RankingEntry" re ON re."pkz" = m."subjectKey"`);
    expect(sql).toContain(`(r.current_rating - r.previous_rating) > 0`);
    expect(sql).toContain(
      `ORDER BY m.delta DESC, re."name" ASC, m."subjectKey" ASC`,
    );
    expect(values).toEqual(["DWZ", windowStart, 50]);
  });

  test("down flips both the sign predicate and the ordering", () => {
    const { sql } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "down",
      limit: 10,
    });
    expect(sql).toContain(`(r.current_rating - r.previous_rating) < 0`);
    expect(sql).toContain(
      `ORDER BY m.delta ASC, re."name" ASC, m."subjectKey" ASC`,
    );
    expect(sql).not.toContain(`- r.previous_rating) > 0`);
  });

  test("FIDE types join on fideId", () => {
    for (const type of ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const) {
      const { sql, values } = buildMoversSql({
        type,
        windowStart,
        direction: "up",
        limit: 5,
      });
      expect(sql).toContain(
        `JOIN "RankingEntry" re ON re."fideId" = m."subjectKey"`,
      );
      expect(values[0]).toBe(type);
    }
  });

  test("window filter, baseline probe and limit all travel as positional params", () => {
    const { sql, values } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "up",
      limit: 7,
    });
    // Window start is $2 in both the candidate scan and the baseline probe.
    expect(sql).toContain(`AND "observedAt" >= $2`);
    expect(sql).toContain(`AND s."observedAt" < $2`);
    expect(sql).toContain(`LIMIT $3`);
    expect(values).toEqual(["DWZ", windowStart, 7]);
  });

  test("no user-controlled value is interpolated into the SQL text", () => {
    const { sql } = buildMoversSql({
      type: "FIDE_BLITZ",
      windowStart,
      direction: "down",
      limit: 99,
    });
    // The type travels as $1 — the literal enum name must not appear inline,
    // and neither may the window start nor the limit.
    expect(sql).not.toContain("FIDE_BLITZ");
    expect(sql).not.toContain(windowStart.toISOString());
    expect(sql).not.toContain("99");
    // Only the whitelisted join column is interpolated.
    expect(sql).toContain(`re."fideId"`);
  });

  test("implements the baseline rule in SQL: probe first, in-window fallback needs n >= 2", () => {
    const { sql } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "up",
      limit: 50,
    });
    expect(sql).toContain(`ORDER BY s."observedAt" DESC`);
    expect(sql).toContain(`CASE WHEN w.n >= 2 THEN w.first_rating END`);
    expect(sql).toContain(`r.previous_rating IS NOT NULL`);
  });

  test("excludes inactive directory entries and zero ratings", () => {
    const { sql } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "up",
      limit: 50,
    });
    expect(sql).toContain(`re."active" = true`);
    expect(sql).toContain(`w.current_rating > 0`);
    expect(sql).toContain(`r.previous_rating > 0`);
  });

  test("every CTE is MATERIALIZED (keeps the baseline probe to one pass)", () => {
    const { sql } = buildMoversSql({
      type: "DWZ",
      windowStart,
      direction: "up",
      limit: 50,
    });
    expect(sql.match(/AS MATERIALIZED/g)).toHaveLength(3);
  });
});

describe("mapMoverRows", () => {
  test("computes the signed delta and ranks in result order", () => {
    const rows = mapMoverRows([
      sqlRow({ current_rating: 1500, previous_rating: 1413 }),
      sqlRow({ subjectKey: "P2", current_rating: 1200, previous_rating: 1180 }),
    ]);
    expect(rows.map((r) => [r.rank, r.delta])).toEqual([
      [1, 87],
      [2, 20],
    ]);
  });

  test("negative deltas (Absteiger) keep their sign", () => {
    const [row] = mapMoverRows([
      sqlRow({ current_rating: 1300, previous_rating: 1420 }),
    ]);
    expect(row.delta).toBe(-120);
    expect(row.currentRating).toBe(1300);
    expect(row.previousRating).toBe(1420);
  });

  test("profileHref prefers the FIDE id, then the dsb pkz+index pair", () => {
    const [fide] = mapMoverRows([sqlRow({ fide_id: "4650891", pkz: "P1" })]);
    expect(fide.profileHref).toBe("/public/players/fide-4650891");

    const [dsb] = mapMoverRows([sqlRow({ fide_id: null, pkz: "P1", dwz_index: 12 })]);
    expect(dsb.profileHref).toBe("/public/players/dsb-P1-12");
  });

  test("profileHref is null when no usable key is present", () => {
    const [row] = mapMoverRows([
      sqlRow({ fide_id: null, pkz: "P1", dwz_index: null }),
    ]);
    expect(row.profileHref).toBeNull();
  });

  test("numeric columns arriving as strings are coerced", () => {
    const [row] = mapMoverRows([
      // Raw-SQL drivers can hand back numerics as strings.
      sqlRow({
        current_rating: "1500" as unknown as number,
        previous_rating: "1413" as unknown as number,
        birth_year: "2010" as unknown as number,
      }),
    ]);
    expect(row.delta).toBe(87);
    expect(row.birthYear).toBe(2010);
  });

  test("empty input → empty rows", () => {
    expect(mapMoverRows([])).toEqual([]);
  });
});

describe("loadMovers", () => {
  const now = new Date("2026-07-27T12:00:00Z");

  test("defaults: 30-day window, up, default limit; params are positional", async () => {
    mockQuery.mockResolvedValueOnce([sqlRow()]);
    const result = await loadMovers({ type: "DWZ", now });

    expect(result.windowDays).toBe(30);
    expect(result.direction).toBe("up");
    expect(result.limit).toBe(MOVERS_DEFAULT_LIMIT);
    expect(result.windowStart.toISOString()).toBe("2026-06-27T12:00:00.000Z");
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ rank: 1, delta: 87 });

    const [sql, ...values] = mockQuery.mock.calls[0];
    expect(typeof sql).toBe("string");
    expect(values).toEqual(["DWZ", result.windowStart, MOVERS_DEFAULT_LIMIT]);
  });

  test("honours the window and passes its start to the query", async () => {
    mockQuery.mockResolvedValueOnce([]);
    const result = await loadMovers({ type: "DWZ", windowDays: 365, now });
    expect(result.windowStart.toISOString()).toBe("2025-07-27T12:00:00.000Z");
    expect(mockQuery.mock.calls[0][2]).toEqual(result.windowStart);
  });

  test("clamps an over-large limit before it reaches SQL", async () => {
    mockQuery.mockResolvedValueOnce([]);
    const result = await loadMovers({ type: "DWZ", limit: 5000, now });
    expect(result.limit).toBe(MOVERS_MAX_LIMIT);
    expect(mockQuery.mock.calls[0][3]).toBe(MOVERS_MAX_LIMIT);
  });

  test("direction down builds the losers query", async () => {
    mockQuery.mockResolvedValueOnce([
      sqlRow({ current_rating: 1300, previous_rating: 1420 }),
    ]);
    const result = await loadMovers({ type: "DWZ", direction: "down", now });
    expect(result.direction).toBe("down");
    expect(result.rows[0].delta).toBe(-120);
    expect(String(mockQuery.mock.calls[0][0])).toContain("ORDER BY m.delta ASC");
  });

  test("erased / opted-out people are dropped from the board", async () => {
    mockQuery.mockResolvedValueOnce([
      sqlRow({ subjectKey: "10-028", pkz: "10-028", name: "Visible A" }),
      sqlRow({ subjectKey: "10-029", pkz: "10-029", name: "Erased DSB" }),
      sqlRow({
        subjectKey: "4650891",
        pkz: null,
        fide_id: "4650891",
        name: "Erased FIDE",
      }),
      sqlRow({ subjectKey: "10-030", pkz: "10-030", name: "Visible B" }),
    ]);
    // The erasure was recorded at DWZ index 3; the directory has since moved on.
    mockOptOut.mockResolvedValue([
      { profileKey: "dsb-10-029-3" },
      { profileKey: "fide-4650891" },
    ] as never);

    const result = await loadMovers({ type: "DWZ", now });

    expect(result.rows.map((r) => r.name)).toEqual(["Visible A", "Visible B"]);
    // Ranks stay contiguous after the removal…
    expect(result.rows.map((r) => r.rank)).toEqual([1, 2]);
    // …and the board is NOT backfilled: exactly one movers query was run.
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockOptOut).toHaveBeenCalledTimes(1);
  });

  test("an empty OPT_OUT pool leaves the board untouched", async () => {
    mockQuery.mockResolvedValueOnce([sqlRow(), sqlRow({ subjectKey: "P2" })]);
    const result = await loadMovers({ type: "DWZ", now });
    expect(result.rows).toHaveLength(2);
  });

  test("an empty board skips the consent query entirely", async () => {
    mockQuery.mockResolvedValueOnce([]);
    await loadMovers({ type: "DWZ", now });
    expect(mockOptOut).not.toHaveBeenCalled();
  });

  test("empty result set → no rows, metadata still echoed", async () => {
    mockQuery.mockResolvedValueOnce([]);
    const result = await loadMovers({
      type: "FIDE_RAPID",
      windowDays: 90,
      direction: "down",
      limit: 10,
      now,
    });
    expect(result.rows).toEqual([]);
    expect(result).toMatchObject({
      type: "FIDE_RAPID",
      windowDays: 90,
      direction: "down",
      limit: 10,
    });
  });
});
