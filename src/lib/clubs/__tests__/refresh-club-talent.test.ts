import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    $executeRawUnsafe: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import {
  updateClubTalentAggregates,
  U25_BIRTH_YEAR_OFFSET,
  TOP_PERCENTILE_THRESHOLD,
} from "../refresh-club-talent";
import { birthYearRangeFor } from "@/lib/rankings/age-brackets";

const exec = vi.mocked(db.$executeRawUnsafe);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("U25_BIRTH_YEAR_OFFSET", () => {
  it("is pinned to birthYearRangeFor('U25') for any reference year", () => {
    for (const yr of [2000, 2024, 2026, 2050]) {
      expect(yr - U25_BIRTH_YEAR_OFFSET).toBe(
        birthYearRangeFor("U25", yr).minBirthYear,
      );
    }
    expect(U25_BIRTH_YEAR_OFFSET).toBe(24);
  });
});

describe("updateClubTalentAggregates", () => {
  it("issues exactly two statements: aggregate-then-reset", async () => {
    exec.mockResolvedValueOnce(7 as never).mockResolvedValueOnce(2 as never);

    await updateClubTalentAggregates();

    expect(exec).toHaveBeenCalledTimes(2);
    const [aggSql] = exec.mock.calls[0] as [string];
    const [resetSql] = exec.mock.calls[1] as [string];
    // Statement 1 upserts aggregates onto matching clubs.
    expect(aggSql).toMatch(/UPDATE "Club"/);
    expect(aggSql).toMatch(/FROM agg a/);
    expect(aggSql).toMatch(/"talentComputedAt"\s*=\s*now\(\)/);
    // Statement 2 is the anti-join reset.
    expect(resetSql).toMatch(/UPDATE "Club"/);
    expect(resetSql).toMatch(/NOT EXISTS/);
    expect(resetSql).toMatch(/"youthDeltaMedian12m" = NULL/);
  });

  it("maps affected-row counts to updatedCount / resetCount in order", async () => {
    exec.mockResolvedValueOnce(11 as never).mockResolvedValueOnce(4 as never);

    const result = await updateClubTalentAggregates();

    expect(result).toEqual({ updatedCount: 11, resetCount: 4 });
  });

  it("uses the U25 cut expression pinned to the bracket helper", async () => {
    exec.mockResolvedValue(0 as never);

    await updateClubTalentAggregates();

    const [aggSql] = exec.mock.calls[0] as [string];
    // The "yr - 24" birth-year cut and the 90th-percentile top-talent gate are
    // both derived from the exported constants, not free-typed literals.
    expect(aggSql).toContain(`f.yr - ${U25_BIRTH_YEAR_OFFSET}`);
    expect(aggSql).toContain(`>= ${TOP_PERCENTILE_THRESHOLD}`);
    // Medians ride percentile_cont with a FILTER that ignores NULL inputs.
    expect(aggSql).toMatch(/percentile_cont\(0\.5\) WITHIN GROUP/);
    expect(aggSql).toMatch(/FILTER \(WHERE/);
    // Only active, clubbed members are scanned.
    expect(aggSql).toMatch(/WHERE r\.active AND r\."clubSlug" IS NOT NULL/);
  });
});
