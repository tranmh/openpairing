// RISK-015 (fixed) — offset paging in searchRatingEntries.
//
// `offset` counts merged rows (one per human). The search used to skip
// `offset * OVERFETCH_FACTOR` RAW rows, which lost every human between
// pages in the common one-list-per-human case. Now each page reads the raw
// rows from the start (enough for offset + limit humans), merges, sorts and
// cuts its page out of the merged list: every human appears exactly once.

import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { MAX_SEARCH_OFFSET, searchRatingEntries } from "../search-query";
import type { RawSearchEntry } from "../search-merge";

const mockFindMany = vi.mocked(db.ratingListEntry.findMany);

/** 20 distinct humans, one raw row each (the common single-list case),
 *  already in name order as the DB would return them. */
const HUMANS: RawSearchEntry[] = Array.from({ length: 20 }, (_, i) => ({
  id: `row-${i}`,
  // p05, p06, ... keeps lexicographic order aligned with creation order.
  name: `P${String(i + 5).padStart(2, "0")},X`,
  title: null,
  rating: 2000,
  fideId: String(1000 + i),
  nationalId: null,
  pkz: null,
  birthDate: null,
  federation: null,
  sex: null,
  club: null,
  kFactor: null,
  dwzIndex: null,
  membershipActive: null,
  ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-06" },
}));

beforeEach(() => {
  vi.clearAllMocks();
  // Emulate the DB's skip/take against the in-memory dataset.
  mockFindMany.mockImplementation((async (args: { skip: number; take: number }) =>
    HUMANS.slice(args.skip, args.skip + args.take)) as never);
});

describe("searchRatingEntries — merged-row offset paging (RISK-015)", () => {
  it(
    "two consecutive pages cover consecutive humans (no rows lost between pages)",
    async () => {
      const page1 = await searchRatingEntries({
        q: "P0",
        club: "",
        type: null,
        limit: 2,
        offset: 0,
      });
      const page2 = await searchRatingEntries({
        q: "P0",
        club: "",
        type: null,
        limit: 2,
        offset: 2,
      });

      const seen = [...page1.entries, ...page2.entries].map((e) => e.name);
      expect(seen).toEqual(["P05,X", "P06,X", "P07,X", "P08,X"]);
    },
  );

  it("paging through every page shows every human exactly once, the last page says no more", async () => {
    const seen: string[] = [];
    let offset = 0;
    for (;;) {
      const page = await searchRatingEntries({ q: "P", club: "", type: null, limit: 3, offset });
      seen.push(...page.entries.map((e) => e.name));
      if (!page.hasMore) break;
      offset += 3;
      expect(offset).toBeLessThan(100);
    }
    expect(seen).toEqual(HUMANS.map((h) => h.name));
  });

  it("a human in several lists (four raw rows) is one row and the next page starts after them", async () => {
    const multi: RawSearchEntry[] = [
      ...["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"].map((type) => ({
        ...HUMANS[0],
        id: `a-${type}`,
        ratingList: { type, validityPeriod: "2026-06" },
      })),
      ...HUMANS.slice(1, 6),
    ];
    mockFindMany.mockImplementation((async (args: { skip: number; take: number }) =>
      multi.slice(args.skip, args.skip + args.take)) as never);
    const p1 = await searchRatingEntries({ q: "P", club: "", type: null, limit: 2, offset: 0 });
    const p2 = await searchRatingEntries({ q: "P", club: "", type: null, limit: 2, offset: 2 });
    const p3 = await searchRatingEntries({ q: "P", club: "", type: null, limit: 2, offset: 4 });
    expect([...p1.entries, ...p2.entries, ...p3.entries].map((e) => e.name)).toEqual(
      HUMANS.slice(0, 6).map((h) => h.name),
    );
    expect(Object.keys(p1.entries[0].ratings)).toHaveLength(3);
    expect(p3.hasMore).toBe(false);
  });

  it("an offset past the end gives an empty page without more", async () => {
    const page = await searchRatingEntries({ q: "P", club: "", type: null, limit: 5, offset: 40 });
    expect(page.entries).toEqual([]);
    expect(page.hasMore).toBe(false);
  });

  it("an offset beyond MAX_SEARCH_OFFSET reads nothing and says so (narrow the search)", async () => {
    const page = await searchRatingEntries({ q: "P", club: "", type: null, limit: 5, offset: MAX_SEARCH_OFFSET + 1 });
    expect(page).toEqual({ entries: [], hasMore: true, offsetTooLarge: true });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("MAX_SEARCH_OFFSET itself is still served", async () => {
    await searchRatingEntries({ q: "P", club: "", type: null, limit: 5, offset: MAX_SEARCH_OFFSET });
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });
});
