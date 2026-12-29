/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      findMany: vi.fn(),
    },
    // The consent post-filter's single OPT_OUT lookup.
    playerProfile: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { loadRivals } from "../rivals";

const mockFindMany = vi.mocked(db.rankingEntry.findMany);
const mockOptOut = vi.mocked(db.playerProfile.findMany);

/** A RankingEntry row shaped for the rivals RIVAL_SELECT. Only the columns
 *  the loader actually selects — cast at the mock boundary below rather than
 *  widened to the full ~40-column RankingEntry type. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    name: "Test, Player",
    club: "SC Aktiv",
    birthYear: 1990,
    fideId: null,
    pkz: "10-029",
    dwzIndex: 3,
    dwz: 1900,
    fideStd: null,
    fideRapid: null,
    fideBlitz: null,
    ...overrides,
  };
}

/** Queues one findMany response per argument (each a batch of rows), so a
 *  widen test can queue the ±50 and ±100 responses in one call. */
function queueRows(...batches: ReturnType<typeof row>[][]): void {
  for (const batch of batches) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockFindMany.mockResolvedValueOnce(batch as any);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  // Default: nobody opted out.
  mockOptOut.mockResolvedValue([] as never);
});

describe("loadRivals", () => {
  test("returns empty arrays when rating is missing", async () => {
    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-000-1",
      clubSlug: "sc-aktiv",
      birthYear: 1990,
      rating: null,
    });
    expect(result).toEqual({ clubMates: [], cohortRivals: [] });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns empty clubMates when clubSlug is missing", async () => {
    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-000-1",
      rating: 1800,
    });
    expect(result.clubMates).toEqual([]);
  });

  test("club-mates are filtered by the INDEXED clubSlug, never by the free-text club name", async () => {
    await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where.clubSlug).toBe("sc-aktiv");
    // `club` has no index on RankingEntry — filtering by it would seq-scan the
    // whole ~800k-row directory on every profile view.
    expect(where.club).toBeUndefined();
    expect(where.active).toBe(true);
  });

  test("returns empty cohortRivals when birthYear is missing", async () => {
    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });
    expect(result.cohortRivals).toEqual([]);
  });

  test("club-mates are ordered by nearest |rating diff| to the subject", async () => {
    queueRows([
      row({ dwzIndex: 1, dwz: 1600, name: "Far" }), // |diff| 200
      row({ dwzIndex: 2, dwz: 1820, name: "Near" }), // |diff| 20
      row({ dwzIndex: 3, dwz: 1950, name: "Mid" }), // |diff| 150
    ]);

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["Near", "Mid", "Far"]);
    expect(result.clubMates[0].delta).toBe(20);
    expect(result.clubMates[2].delta).toBe(-200);
  });

  test("excludes the subject from club-mates by resolved profile href", async () => {
    queueRows([
      row({ pkz: "10-029", dwzIndex: 3, dwz: 1800, name: "Self" }),
      row({ pkz: "10-029", dwzIndex: 4, dwz: 1810, name: "Other" }),
    ]);

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-10-029-3",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["Other"]);
  });

  test("excludes entries with no usable slug (no fideId, no pkz+dwzIndex, no nationalId)", async () => {
    queueRows([
      row({ pkz: null, dwzIndex: null, fideId: null, name: "NoSlug" }),
      row({ pkz: "10-029", dwzIndex: 9, name: "HasSlug" }),
    ]);

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["HasSlug"]);
  });

  test("caps club-mates at 6", async () => {
    queueRows(
      Array.from({ length: 20 }, (_, i) =>
        row({ dwzIndex: i + 1, dwz: 1800 + i, name: `P${i}` }),
      ),
    );

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates).toHaveLength(6);
  });

  test("cohort query filters on birthYear and a ±50 rating range", async () => {
    await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      birthYear: 2005,
      rating: 1500,
    });

    // The default mock resolves to [] for both calls, so 0 results at ±50
    // triggers the widen — that's expected. This test only pins the shape of
    // the FIRST (unwidened) call's where-clause.
    expect(mockFindMany).toHaveBeenCalledTimes(2);
    const where = mockFindMany.mock.calls[0][0]?.where as {
      birthYear?: number;
      dwz?: { gte?: number; lte?: number };
      active?: boolean;
    };
    expect(where.birthYear).toBe(2005);
    expect(where.dwz).toEqual({ gte: 1450, lte: 1550 });
    expect(where.active).toBe(true);
  });

  test("widens the cohort search to ±100 when fewer than 3 results come back at ±50 (single extra query)", async () => {
    queueRows(
      [row({ dwzIndex: 1, dwz: 1520, name: "Only" })], // ±50: 1 hit
      [
        row({ dwzIndex: 1, dwz: 1520, name: "Only" }),
        row({ dwzIndex: 2, dwz: 1580, name: "Second" }),
        row({ dwzIndex: 3, dwz: 1450, name: "Third" }),
      ], // ±100: 3 hits
    );

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      birthYear: 2005,
      rating: 1500,
    });

    expect(mockFindMany).toHaveBeenCalledTimes(2);
    const secondWhere = mockFindMany.mock.calls[1][0]?.where as {
      dwz?: { gte?: number; lte?: number };
    };
    expect(secondWhere.dwz).toEqual({ gte: 1400, lte: 1600 });
    // Ordered by nearest |rating diff| to 1500: Only (20), Third (50), Second (80).
    expect(result.cohortRivals.map((r) => r.name)).toEqual(["Only", "Third", "Second"]);
  });

  test("does not widen when ±50 already yields 3 or more", async () => {
    queueRows([
      row({ dwzIndex: 1, dwz: 1520, name: "A" }),
      row({ dwzIndex: 2, dwz: 1480, name: "B" }),
      row({ dwzIndex: 3, dwz: 1510, name: "C" }),
    ]);

    await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      birthYear: 2005,
      rating: 1500,
    });

    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });

  test("dedupes: a person already shown as a club-mate is excluded from cohortRivals", async () => {
    queueRows(
      [row({ pkz: "10-029", dwzIndex: 5, dwz: 1810, name: "Shared" })], // club-mates
      [
        row({ pkz: "10-029", dwzIndex: 5, dwz: 1810, name: "Shared" }),
        row({ pkz: "10-029", dwzIndex: 6, dwz: 1790, name: "CohortOnly1" }),
        row({ pkz: "10-029", dwzIndex: 7, dwz: 1805, name: "CohortOnly2" }),
        row({ pkz: "10-029", dwzIndex: 8, dwz: 1795, name: "CohortOnly3" }),
      ], // cohort (±50) — 4 raw hits including the duplicate; 3 remain after dedupe, so no widen
    );

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      birthYear: 1990,
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["Shared"]);
    expect(result.cohortRivals.map((r) => r.name).sort()).toEqual(
      ["CohortOnly1", "CohortOnly2", "CohortOnly3"].sort(),
    );
    expect(result.cohortRivals.some((r) => r.name === "Shared")).toBe(false);
    // No widen needed — the dedupe left exactly 3, which meets the minimum.
    expect(mockFindMany).toHaveBeenCalledTimes(2);
  });

  test("uses the rating column matching the requested type", async () => {
    await loadRivals({
      type: "FIDE_BLITZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      rating: 2000,
    });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where.fideBlitz).toEqual({ not: null });
    expect(where.dwz).toBeUndefined();
  });

  test("erased / opted-out people are dropped from both lists", async () => {
    mockOptOut.mockResolvedValue([
      // Recorded at DWZ index 3; the directory row has since moved to index 9.
      { profileKey: "dsb-10-029-3" },
      { profileKey: "fide-4650891" },
    ] as never);
    queueRows(
      [
        row({ pkz: "10-029", dwzIndex: 9, dwz: 1810, name: "ErasedDsb" }),
        row({ pkz: "10-050", dwzIndex: 1, dwz: 1805, name: "ClubOk" }),
      ],
      [
        row({ pkz: null, fideId: "4650891", dwz: 1795, name: "ErasedFide" }),
        row({ pkz: "10-051", dwzIndex: 2, dwz: 1790, name: "CohortOk1" }),
        row({ pkz: "10-052", dwzIndex: 3, dwz: 1785, name: "CohortOk2" }),
      ],
      [
        row({ pkz: "10-051", dwzIndex: 2, dwz: 1790, name: "CohortOk1" }),
        row({ pkz: "10-052", dwzIndex: 3, dwz: 1785, name: "CohortOk2" }),
      ],
    );

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      birthYear: 1990,
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["ClubOk"]);
    expect(result.cohortRivals.map((r) => r.name)).toEqual([
      "CohortOk1",
      "CohortOk2",
    ]);
    // ONE consent query for all three RankingEntry batches.
    expect(mockOptOut).toHaveBeenCalledTimes(1);
  });

  test("an empty OPT_OUT pool leaves the lists untouched", async () => {
    queueRows([
      row({ pkz: "10-029", dwzIndex: 9, dwz: 1810, name: "A" }),
      row({ pkz: "10-050", dwzIndex: 1, dwz: 1805, name: "B" }),
    ]);

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["B", "A"]);
    expect(mockOptOut).toHaveBeenCalledTimes(1);
  });

  test("no candidates fetched → the consent query is never run", async () => {
    await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      birthYear: 1990,
      rating: 1800,
    });
    expect(mockOptOut).not.toHaveBeenCalled();
  });

  test("entries with a null rating for the requested type are excluded", async () => {
    queueRows([
      row({ dwzIndex: 1, dwz: null, name: "Unrated" }),
      row({ dwzIndex: 2, dwz: 1800, name: "Rated" }),
    ]);

    const result = await loadRivals({
      type: "DWZ",
      subjectKey: "dsb-99-000-1",
      clubSlug: "sc-aktiv",
      rating: 1800,
    });

    expect(result.clubMates.map((r) => r.name)).toEqual(["Rated"]);
  });
});
