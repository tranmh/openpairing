import { describe, test, expect, vi, beforeEach, afterAll } from "vitest";

// Coverage for loadTalentIndexBadge (primary age-adjusted type DWZ →
// FIDE Std/Rapid/Blitz, score-only badge, all-ages href incl. the ALL/adult
// no-bracket case) and loadAgeRankChip (exact birth-year rank via a count).
// narrowestBracket / clocks resolve against the CURRENT year, so time is pinned.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      findUnique: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { loadTalentIndexBadge, loadAgeRankChip } from "../profile-chips";

const mockFindUnique = vi.mocked(db.rankingEntry.findUnique);
const mockCount = vi.mocked(db.rankingEntry.count);

vi.useFakeTimers();
vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));

afterAll(() => {
  vi.useRealTimers();
});

function person(overrides: Record<string, unknown> = {}) {
  return {
    id: "1",
    personKey: "fide:123",
    name: "Young,Talent",
    title: null,
    fideId: "123",
    pkz: "P1",
    dwz: 1600,
    dwzIndex: 10,
    fideStd: null,
    fideRapid: null,
    fideBlitz: null,
    birthYear: 2014, // turns 12 in 2026 → U14
    sex: "M",
    federation: "GER",
    club: "SC Aktiv",
    clubSlug: "sc-aktiv",
    city: "Musterstadt",
    state: "Bayern",
    active: true,
    computedAt: new Date(),
    dwzPercentile: null,
    fideStdPercentile: null,
    fideRapidPercentile: null,
    fideBlitzPercentile: null,
    dwzPercentileDelta12m: null,
    fideStdPercentileDelta12m: null,
    fideRapidPercentileDelta12m: null,
    fideBlitzPercentileDelta12m: null,
    dwzAgeAdjusted: 400,
    fideStdAgeAdjusted: null,
    fideRapidAgeAdjusted: null,
    fideBlitzAgeAdjusted: null,
    dwzAgeAdjustedPercentile: null,
    fideStdAgeAdjustedPercentile: null,
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadTalentIndexBadge", () => {
  test("DWZ player: signed score + narrowest-bracket href", async () => {
    mockFindUnique.mockResolvedValue(person());
    const badge = await loadTalentIndexBadge({ pkz: null, fideId: "123" });
    expect(badge).toEqual({
      type: "DWZ",
      score: 400,
      href: "/public/players/talent-index?ageBracket=U14",
    });
  });

  test("FIDE Rapid player: type + score + type/bracket href", async () => {
    mockFindUnique.mockResolvedValue(
      person({
        dwz: null,
        dwzAgeAdjusted: null,
        fideRapid: 1900,
        fideRapidAgeAdjusted: 250,
        birthYear: 2010, // turns 16 → narrowest bracket U18
      }),
    );
    const badge = await loadTalentIndexBadge({ pkz: null, fideId: "123" });
    expect(badge).toEqual({
      type: "FIDE_RAPID",
      score: 250,
      href: "/public/players/talent-index?type=FIDE_RAPID&ageBracket=U18",
    });
  });

  test("adult (ALL bracket): no bracket param — all-ages link", async () => {
    mockFindUnique.mockResolvedValue(
      person({ birthYear: 1990, dwzAgeAdjusted: 120 }),
    );
    const badge = await loadTalentIndexBadge({ pkz: null, fideId: "123" });
    expect(badge).toEqual({
      type: "DWZ",
      score: 120,
      href: "/public/players/talent-index",
    });
  });

  test("a negative score is still a badge (age-adjusted is relative)", async () => {
    mockFindUnique.mockResolvedValue(person({ dwzAgeAdjusted: -200 }));
    const badge = await loadTalentIndexBadge({ pkz: null, fideId: "123" });
    expect(badge!.score).toBe(-200);
  });

  test("null when no score materialized, inactive, or unknown", async () => {
    mockFindUnique.mockResolvedValue(person({ dwzAgeAdjusted: null }));
    expect(await loadTalentIndexBadge({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(person({ active: false }));
    expect(await loadTalentIndexBadge({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(null);
    expect(await loadTalentIndexBadge({ pkz: "P9", fideId: null })).toBeNull();
  });
});

describe("loadAgeRankChip", () => {
  test("rank = 1 + players of the same birth year rated strictly higher", async () => {
    mockFindUnique.mockResolvedValue(person({ dwz: 1600, birthYear: 2014 }));
    mockCount.mockResolvedValue(11);
    const chip = await loadAgeRankChip({ pkz: null, fideId: "123" });
    expect(chip).toEqual({ birthYear: 2014, rank: 12 });
    // Counts within the exact birth-year cohort by the primary rating.
    expect(mockCount).toHaveBeenCalledWith({
      where: { active: true, birthYear: 2014, dwz: { gt: 1600 } },
    });
  });

  test("#1 when nobody in the cohort is rated higher", async () => {
    mockFindUnique.mockResolvedValue(person());
    mockCount.mockResolvedValue(0);
    const chip = await loadAgeRankChip({ pkz: null, fideId: "123" });
    expect(chip!.rank).toBe(1);
  });

  test("null when inactive, birth-year-less, unrated, or unknown", async () => {
    mockFindUnique.mockResolvedValue(person({ active: false }));
    expect(await loadAgeRankChip({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(person({ birthYear: null }));
    expect(await loadAgeRankChip({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(
      person({ dwz: null, fideStd: null, fideRapid: null, fideBlitz: null }),
    );
    expect(await loadAgeRankChip({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(null);
    expect(await loadAgeRankChip({ pkz: "P9", fideId: null })).toBeNull();
  });
});
