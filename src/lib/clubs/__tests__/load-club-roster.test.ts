import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the Prisma client the same way the sibling club-lib suites do (see
// geocode-clubs.test.ts / refresh-clubs.test.ts): replace "@/lib/db" with an
// object whose model methods are vi.fn()s.
vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { loadClubRoster } from "../load-club-roster";
import type { RawSearchEntry } from "@/lib/rating-lists/search-merge";

const findMany = vi.mocked(db.ratingListEntry.findMany);

/** Builds a RAW_SELECT-shaped row (matches the `select` in load-club-roster.ts). */
function row(over: Partial<RawSearchEntry>): RawSearchEntry {
  return {
    id: Math.random().toString(36).slice(2),
    name: "Player",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    dwzIndex: null,
    membershipActive: null,
    ratingList: { type: "DWZ", validityPeriod: null },
    ...over,
  };
}

/** Resolve the next findMany with RAW_SELECT-shaped rows. Prisma's findMany
 *  return type wants the full model (incl. `ratingListId`, which is absent from
 *  both RAW_SELECT and RawSearchEntry) — the `as never` mirrors the `as
 *  RawSearchEntry[]` cast in load-club-roster.ts and the sibling
 *  geocode/refresh suites. */
const resolveOnce = (entries: RawSearchEntry[]) =>
  findMany.mockResolvedValueOnce(entries as never);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadClubRoster", () => {
  it("returns an empty roster for a club with zero matching rows", async () => {
    resolveOnce([]);

    const result = await loadClubRoster({ clubKey: "vkz:12345", name: "SC Empty" });

    expect(result).toEqual([]);
    // No fideIds collected → the second (FIDE-Elo) query never runs.
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("returns a single merged member for a club with exactly one row", async () => {
    resolveOnce([
      row({ id: "a", pkz: "1", nationalId: "12345-1", club: "SC Solo", name: "Alice" }),
    ] as never);

    const result = await loadClubRoster({ clubKey: "vkz:12345", name: "SC Solo" });

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Alice");
    // No fideId on the only row → no second query.
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("returns every distinct human for a club with many rows, sorted by name", async () => {
    resolveOnce([
      row({ id: "a", pkz: "1", nationalId: "12345-1", club: "SC Many", name: "Zeta" }),
      row({ id: "b", pkz: "2", nationalId: "12345-2", club: "SC Many", name: "Anna" }),
      row({ id: "c", pkz: "3", nationalId: "12345-3", club: "SC Many", name: "Mona" }),
    ] as never);

    const result = await loadClubRoster({ clubKey: "vkz:12345", name: "SC Many" });

    expect(result).toHaveLength(3);
    expect(result.map((r) => r.name)).toEqual(["Anna", "Mona", "Zeta"]);
  });

  it("tolerates malformed rows (null name/rating list oddities) without throwing", async () => {
    resolveOnce([
      row({ id: "a", pkz: "1", nationalId: "12345-1", club: "SC Odd", name: "" }),
    ] as never);

    await expect(
      loadClubRoster({ clubKey: "vkz:12345", name: "SC Odd" }),
    ).resolves.not.toThrow();
  });

  it("builds the OR clause from the club's vkz plus every German name variant", async () => {
    resolveOnce([]);

    await loadClubRoster({ clubKey: "vkz:12345", name: "SC Göppingen" });

    const arg = findMany.mock.calls[0][0] as {
      where: { OR: Record<string, unknown>[] };
    };
    // First clause: DSB vkz prefix match.
    expect(arg.where.OR[0]).toEqual({
      pkz: { not: null },
      nationalId: { startsWith: "12345-" },
    });
    // Remaining clauses: one per expanded name variant (umlaut fold at least).
    const nameClauses = arg.where.OR.slice(1);
    expect(nameClauses.length).toBeGreaterThanOrEqual(2);
    expect(nameClauses).toContainEqual({
      club: { equals: "SC Göppingen", mode: "insensitive" },
    });
    expect(nameClauses).toContainEqual({
      club: { equals: "SC Goeppingen", mode: "insensitive" },
    });
  });

  it("omits the vkz clause entirely for a name-keyed club (no vkz)", async () => {
    resolveOnce([]);

    await loadClubRoster({ clubKey: "name:foreign club", name: "Foreign Club" });

    const arg = findMany.mock.calls[0][0] as {
      where: { OR: Record<string, unknown>[] };
    };
    for (const clause of arg.where.OR) {
      expect(clause).not.toHaveProperty("pkz");
    }
    expect(arg.where.OR).toContainEqual({
      club: { equals: "Foreign Club", mode: "insensitive" },
    });
  });

  it("scopes both queries to rating lists with playerCount > 0", async () => {
    resolveOnce([
      row({ id: "a", pkz: "1", nationalId: "1-1", club: "C", fideId: "F1" }),
    ]);
    resolveOnce([]);

    await loadClubRoster({ clubKey: "vkz:1", name: "C" });

    const firstArg = findMany.mock.calls[0][0] as {
      where: { ratingList: { playerCount: { gt: number } } };
    };
    const secondArg = findMany.mock.calls[1][0] as {
      where: { ratingList: { playerCount: { gt: number } } };
    };
    expect(firstArg.where.ratingList).toEqual({ playerCount: { gt: 0 } });
    expect(secondArg.where.ratingList).toEqual({ playerCount: { gt: 0 } });
  });

  it("fetches FIDE rows for every distinct fideId found in the primary batch", async () => {
    resolveOnce([
      row({ id: "a", pkz: "1", nationalId: "1-1", club: "C", fideId: "F1" }),
      row({ id: "b", pkz: "2", nationalId: "1-2", club: "C", fideId: "F2" }),
      row({ id: "c", pkz: "3", nationalId: "1-3", club: "C", fideId: "F1" }), // duplicate
      row({ id: "d", pkz: "4", nationalId: "1-4", club: "C", fideId: null }), // no fideId
    ]);
    resolveOnce([]);

    await loadClubRoster({ clubKey: "vkz:1", name: "C" });

    expect(findMany).toHaveBeenCalledTimes(2);
    const secondArg = findMany.mock.calls[1][0] as { where: { fideId: { in: string[] } } };
    // Deduplicated (no repeat of F1) and nulls excluded.
    expect(secondArg.where.fideId.in.sort()).toEqual(["F1", "F2"]);
  });

  it("merges a member's FIDE row (found via fideId) with their DSB row into one entry", async () => {
    resolveOnce([
      row({
        id: "a",
        pkz: "1",
        nationalId: "1-1",
        club: "C",
        fideId: "F1",
        name: "Bob",
        rating: 1800,
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
    ]);
    resolveOnce([
      row({
        id: "extra-1",
        fideId: "F1",
        club: "", // FIDE row often has no matching club string
        name: "Bob",
        rating: 2000,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ] as never);

    const result = await loadClubRoster({ clubKey: "vkz:1", name: "C" });

    // Same human (fideId F1) merges to a single roster row carrying both ratings.
    expect(result).toHaveLength(1);
    expect(result[0].ratings.DWZ).toBe(1800);
    expect(result[0].ratings.FIDE_STANDARD).toBe(2000);
  });

  it("de-duplicates a row that is present in both the primary and FIDE-lookup batches", async () => {
    const shared = row({
      id: "shared-1",
      pkz: "1",
      nationalId: "1-1",
      club: "C",
      fideId: "F1",
      name: "Carol",
    });
    resolveOnce([shared]);
    // The FIDE-ID lookup can legitimately return the very same row again
    // (it already had a fideId and matched `fideId: { in: [...] }` too).
    resolveOnce([shared]);

    const result = await loadClubRoster({ clubKey: "vkz:1", name: "C" });

    expect(result).toHaveLength(1);
  });

  it("caps each raw query at MAX_RAW_ROWS", async () => {
    resolveOnce([]);

    await loadClubRoster({ clubKey: "vkz:1", name: "C" });

    const arg = findMany.mock.calls[0][0] as { take: number };
    expect(arg.take).toBe(4000);
  });
});
