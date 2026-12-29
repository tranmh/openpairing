import {
  describe,
  test,
  expect,
  vi,
  beforeEach,
  afterAll,
} from "vitest";

// ─── Batch 08 audit: direct coverage for loadPercentileBadge ─────
//
// profile-chips.test.ts covered loadRankChips only; the percentile badge
// (primary-type selection, MIN_COHORT null passthrough, bracket + href
// construction including the trailing-separator strip) was untested.
// narrowestBracket resolves against the CURRENT year, so the clock is pinned.

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      findUnique: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { loadPercentileBadge } from "../profile-chips";

const mockFindUnique = vi.mocked(db.rankingEntry.findUnique);

vi.useFakeTimers();
vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));

afterAll(() => {
  vi.useRealTimers();
});

function person(overrides: Record<string, unknown> = {}) {
  return {
    id: "1",
    personKey: "fide:123",
    name: "Test,Player",
    title: null,
    fideId: "123",
    pkz: "P1",
    dwz: 1900,
    dwzIndex: 10,
    fideStd: 2000,
    fideRapid: null,
    fideBlitz: null,
    birthYear: 1990,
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
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadPercentileBadge", () => {
  test("youth player: DWZ percentile, narrowest bracket, bracket-scoped href", async () => {
    // Born 2012 → turns 14 in 2026 → U16 (not U14, not U18).
    mockFindUnique.mockResolvedValue(
      person({ birthYear: 2012, dwzPercentile: 97.3 }),
    );

    const badge = await loadPercentileBadge({ pkz: null, fideId: "123" });

    expect(badge).toEqual({
      type: "DWZ",
      percentile: 97.3,
      share: 3, // ceil(100 - 97.3)
      bracket: "U16",
      href: "/public/players/rankings?ageBracket=U16",
    });
  });

  test("adult DWZ player in the ALL cohort: href has NO dangling '?'", async () => {
    mockFindUnique.mockResolvedValue(
      person({ birthYear: 1990, dwzPercentile: 100 }),
    );

    const badge = await loadPercentileBadge({ pkz: null, fideId: "123" });

    expect(badge!.bracket).toBe("ALL");
    expect(badge!.share).toBe(1); // never "Top 0 %"
    expect(badge!.href).toBe("/public/players/rankings");
  });

  test("FIDE-only person: primary type falls through to FIDE_STANDARD and its percentile column", async () => {
    mockFindUnique.mockResolvedValue(
      person({
        dwz: null,
        dwzIndex: null,
        // A stale DWZ percentile must NOT be picked up when dwz is null.
        dwzPercentile: 55.5,
        fideStdPercentile: 88.4,
        birthYear: 1961, // turns 65 in 2026 → S65
      }),
    );

    const badge = await loadPercentileBadge({ pkz: "P1", fideId: "123" });

    expect(badge).toEqual({
      type: "FIDE_STANDARD",
      percentile: 88.4,
      share: 12,
      bracket: "S65",
      href: "/public/players/rankings?type=FIDE_STANDARD&ageBracket=S65",
    });
  });

  test("non-DWZ type + ALL cohort: single trailing separator is stripped", async () => {
    mockFindUnique.mockResolvedValue(
      person({
        dwz: null,
        fideStd: null,
        fideRapid: 2100,
        fideRapidPercentile: 90,
        birthYear: null,
      }),
    );

    const badge = await loadPercentileBadge({ pkz: null, fideId: "123" });

    expect(badge!.bracket).toBe("ALL");
    expect(badge!.href).toBe("/public/players/rankings?type=FIDE_RAPID");
  });

  test("null when the primary type has no stored percentile (small cohort / not rebuilt)", async () => {
    // dwz is rated but its percentile is null; the FIDE percentile exists but
    // the badge is strictly primary-type — documented behavior, pinned here.
    mockFindUnique.mockResolvedValue(
      person({ dwzPercentile: null, fideStdPercentile: 77 }),
    );
    expect(await loadPercentileBadge({ pkz: null, fideId: "123" })).toBeNull();
  });

  test("null for inactive, unknown, or fully unrated persons", async () => {
    mockFindUnique.mockResolvedValue(
      person({ active: false, dwzPercentile: 99 }),
    );
    expect(await loadPercentileBadge({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockResolvedValue(null);
    expect(await loadPercentileBadge({ pkz: "P9", fideId: null })).toBeNull();

    mockFindUnique.mockResolvedValue(
      person({ dwz: null, fideStd: null, fideRapid: null, fideBlitz: null }),
    );
    expect(await loadPercentileBadge({ pkz: null, fideId: "123" })).toBeNull();
  });
});
