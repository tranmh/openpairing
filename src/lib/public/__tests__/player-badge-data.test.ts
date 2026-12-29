/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockProfileFindFirst = vi.fn();
const mockEntryFindMany = vi.fn();
const mockSnapshotFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findFirst: (...a: unknown[]) => mockProfileFindFirst(...a) },
    ratingListEntry: { findMany: (...a: unknown[]) => mockEntryFindMany(...a) },
    ratingHistorySnapshot: {
      findFirst: (...a: unknown[]) => mockSnapshotFindFirst(...a),
    },
  },
}));

import { loadPlayerBadgeData } from "../player-badge-data";

const NOW = new Date("2026-07-27T12:00:00Z");

/** A RatingListEntry row in the shape the loader selects. */
function entry(over: Partial<{
  name: string;
  rating: number;
  pkz: string | null;
  fideId: string | null;
  type: string;
}> = {}) {
  const { type, ...rest } = over;
  return {
    name: "Mustermann, Max",
    rating: 1874,
    pkz: "10-029",
    fideId: null,
    ratingList: { type: type ?? "DWZ" },
    ...rest,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockProfileFindFirst.mockResolvedValue(null);
  mockEntryFindMany.mockResolvedValue([]);
  mockSnapshotFindFirst.mockResolvedValue(null);
});

describe("loadPlayerBadgeData — resolution & privacy", () => {
  it("returns null for an empty slug without touching the DB", async () => {
    expect(
      await loadPlayerBadgeData({ slugOrId: "", ratingParam: "dwz", trend: true }),
    ).toBeNull();
    expect(mockProfileFindFirst).not.toHaveBeenCalled();
  });

  it("returns null (→ 404) for an explicitly opted-out profile", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "dsb-10-029-1",
      displayName: "Max Mustermann",
      consent: "OPT_OUT",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    expect(
      await loadPlayerBadgeData({
        slugOrId: "dsb-10-029-1",
        ratingParam: "dwz",
        trend: true,
      }),
    ).toBeNull();
    // Short-circuits before any rating lookup.
    expect(mockEntryFindMany).not.toHaveBeenCalled();
  });

  it("returns null for a profile key with no rating-list rows and no profile", async () => {
    expect(
      await loadPlayerBadgeData({
        slugOrId: "dsb-99-999-9",
        ratingParam: "dwz",
        trend: true,
      }),
    ).toBeNull();
  });

  it("returns null for an email-keyed profile that never opted in", async () => {
    expect(
      await loadPlayerBadgeData({
        slugOrId: "email-abc123",
        ratingParam: "dwz",
        trend: true,
      }),
    ).toBeNull();
    expect(mockEntryFindMany).not.toHaveBeenCalled();
  });

  it("serves a rating-less badge for an opted-in profile with no rating-list backing", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "email-abc123",
      displayName: "Max M.",
      consent: "OPT_IN",
      claimedByUser: null,
    });

    expect(
      await loadPlayerBadgeData({
        slugOrId: "max-m",
        ratingParam: "dwz",
        trend: true,
      }),
    ).toEqual({
      name: "Max M.",
      rating: null,
      delta: null,
      ratingParam: "dwz",
    });
  });

  it("resolves publicSlug (OPT_IN only) FIRST, then the exact profileKey", async () => {
    await loadPlayerBadgeData({
      slugOrId: "magnus",
      ratingParam: "dwz",
      trend: true,
    });
    // A publicSlug is a *published* handle: it may only resolve for a profile
    // that opted in, exactly like the public profile page.
    expect(mockProfileFindFirst.mock.calls[0][0]).toMatchObject({
      where: { publicSlug: "magnus", consent: "OPT_IN" },
    });
    // The key lookup carries no consent filter — that is what lets the OPT_OUT
    // short-circuit below fire.
    expect(mockProfileFindFirst.mock.calls[1][0]).toMatchObject({
      where: { profileKey: "magnus" },
    });
  });

  it("does not run the profileKey lookup once the slug resolved", async () => {
    mockProfileFindFirst.mockResolvedValueOnce({
      profileKey: "dsb-10-029-1",
      displayName: "Max M.",
      consent: "OPT_IN",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    const data = await loadPlayerBadgeData({
      slugOrId: "max-m",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.name).toBe("Max M.");
    expect(mockProfileFindFirst).toHaveBeenCalledTimes(1);
  });

  it("does NOT honour the publicSlug of a profile that has not opted in", async () => {
    // The row exists but is consent = NONE, so the OPT_IN slug lookup misses;
    // the vanity slug is not a profile key either, so nothing resolves.
    mockProfileFindFirst.mockResolvedValue(null);
    mockEntryFindMany.mockResolvedValue([entry()]);

    expect(
      await loadPlayerBadgeData({
        slugOrId: "private-nickname",
        ratingParam: "dwz",
        trend: false,
      }),
    ).toBeNull();
    expect(mockEntryFindMany).not.toHaveBeenCalled();
  });

  it("still 404s an opted-out profile reached by its exact profileKey", async () => {
    mockProfileFindFirst
      .mockResolvedValueOnce(null) // no OPT_IN slug
      .mockResolvedValueOnce({
        profileKey: "fide-1503014",
        displayName: null,
        consent: "OPT_OUT",
        claimedByUser: null,
      });

    expect(
      await loadPlayerBadgeData({
        slugOrId: "fide-1503014",
        ratingParam: "dwz",
        trend: false,
      }),
    ).toBeNull();
  });

  it("resolves the rating identity from the profile's key when given a slug", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "dsb-10-029-1",
      displayName: null,
      consent: "OPT_IN",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    const data = await loadPlayerBadgeData({
      slugOrId: "max-mustermann",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data).toEqual({
      name: "Mustermann, Max",
      rating: 1874,
      delta: null,
      ratingParam: "dwz",
    });
    expect(mockEntryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ pkz: "10-029", dwzIndex: 1 }),
      }),
    );
  });

  it("excludes entries from lists that are still importing", async () => {
    mockEntryFindMany.mockResolvedValue([entry()]);
    await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    expect(mockEntryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          ratingList: { playerCount: { gt: 0 } },
        }),
      }),
    );
  });
});

describe("loadPlayerBadgeData — name choice", () => {
  it("prefers an opted-in profile's displayName", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "dsb-10-029-1",
      displayName: "Max the Great",
      consent: "OPT_IN",
      claimedByUser: { name: "Account Name" },
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.name).toBe("Max the Great");
  });

  it("falls back to the claiming account's name", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "dsb-10-029-1",
      displayName: null,
      consent: "OPT_IN",
      claimedByUser: { name: "Account Name" },
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.name).toBe("Account Name");
  });

  it("ignores the displayName of a profile that has NOT opted in", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: "dsb-10-029-1",
      displayName: "Private Nickname",
      consent: "NONE",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([entry()]);

    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    // Only the already-public rating-list name is used.
    expect(data?.name).toBe("Mustermann, Max");
  });
});

describe("loadPlayerBadgeData — rating selection", () => {
  it("picks the rating of the requested type", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "DWZ", rating: 1874 }),
      entry({ type: "FIDE_STANDARD", rating: 1950, fideId: "1503014" }),
      entry({ type: "FIDE_RAPID", rating: 1900, fideId: "1503014" }),
      entry({ type: "FIDE_BLITZ", rating: 1820, fideId: "1503014" }),
    ]);

    const byType = async (ratingParam: "dwz" | "elo" | "rapid" | "blitz") =>
      (
        await loadPlayerBadgeData({
          slugOrId: "dsb-10-029-1",
          ratingParam,
          trend: false,
        })
      )?.rating;

    expect(await byType("dwz")).toBe(1874);
    expect(await byType("elo")).toBe(1950);
    expect(await byType("rapid")).toBe(1900);
    expect(await byType("blitz")).toBe(1820);
  });

  it("returns rating null when the player has no list of that type", async () => {
    mockEntryFindMany.mockResolvedValue([entry({ type: "DWZ" })]);
    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "blitz",
      trend: true,
    });
    expect(data).toEqual({
      name: "Mustermann, Max",
      rating: null,
      delta: null,
      ratingParam: "blitz",
    });
    // No point querying history without a current rating.
    expect(mockSnapshotFindFirst).not.toHaveBeenCalled();
  });

  it("keeps the larger rating on duplicate rows of one type", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "DWZ", rating: 1800 }),
      entry({ type: "DWZ", rating: 1874 }),
    ]);
    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.rating).toBe(1874);
  });

  it("treats a rating of 0 as missing", async () => {
    mockEntryFindMany.mockResolvedValue([entry({ type: "DWZ", rating: 0 })]);
    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.rating).toBeNull();
  });
});

describe("loadPlayerBadgeData — default rating type", () => {
  /** Canonical FIDE-only profile published under a vanity slug. */
  function fideProfileUnderVanitySlug() {
    mockProfileFindFirst.mockResolvedValueOnce({
      profileKey: "fide-1503014",
      displayName: "Magnus C.",
      consent: "OPT_IN",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "FIDE_STANDARD", rating: 2830, fideId: "1503014", pkz: null }),
    ]);
  }

  it("derives the default from the RESOLVED profileKey when the URL segment is a vanity slug", async () => {
    fideProfileUnderVanitySlug();
    const data = await loadPlayerBadgeData({ slugOrId: "magnus", trend: false });
    // "magnus" parses as no profile key at all; the old URL-only derivation
    // fell back to dwz and rendered "DWZ –" for a FIDE-only player.
    expect(data?.ratingParam).toBe("elo");
    expect(data?.rating).toBe(2830);
  });

  it("treats a null ratingParam the same as an omitted one", async () => {
    fideProfileUnderVanitySlug();
    const data = await loadPlayerBadgeData({
      slugOrId: "magnus",
      ratingParam: null,
      trend: false,
    });
    expect(data?.ratingParam).toBe("elo");
  });

  it("an explicit ratingParam always wins over the derived default", async () => {
    fideProfileUnderVanitySlug();
    const data = await loadPlayerBadgeData({
      slugOrId: "magnus",
      ratingParam: "dwz",
      trend: false,
    });
    expect(data?.ratingParam).toBe("dwz");
    expect(data?.rating).toBeNull();
  });

  it("a parseable URL segment still decides the default itself", async () => {
    mockEntryFindMany.mockResolvedValue([entry({ type: "DWZ", rating: 1874 })]);
    const data = await loadPlayerBadgeData({
      slugOrId: "dsb-10-029-1",
      trend: false,
    });
    expect(data?.ratingParam).toBe("dwz");
  });

  it("a FIDE profile key in the URL defaults to elo", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "FIDE_STANDARD", rating: 2830, fideId: "1503014", pkz: null }),
    ]);
    const data = await loadPlayerBadgeData({
      slugOrId: "fide-1503014",
      trend: false,
    });
    expect(data?.ratingParam).toBe("elo");
  });

  it("the rating-less published-profile path reports the derived type too", async () => {
    mockProfileFindFirst.mockResolvedValueOnce({
      profileKey: "fide-1503014",
      displayName: "Magnus C.",
      consent: "OPT_IN",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([]);

    expect(await loadPlayerBadgeData({ slugOrId: "magnus", trend: false })).toEqual(
      { name: "Magnus C.", rating: null, delta: null, ratingParam: "elo" },
    );
  });
});

describe("loadPlayerBadgeData — 12-month trend", () => {
  const query = {
    slugOrId: "dsb-10-029-1",
    ratingParam: "dwz",
    trend: true,
    now: NOW,
  } as const;

  beforeEach(() => {
    mockEntryFindMany.mockResolvedValue([entry({ type: "DWZ", rating: 1874 })]);
  });

  it("computes the delta against the newest snapshot at or before the cutoff", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1800 });
    const data = await loadPlayerBadgeData(query);
    expect(data?.delta).toBe(74);
  });

  it("queries DWZ history by PKZ, exactly 12 months back, newest first", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1800 });
    await loadPlayerBadgeData(query);
    expect(mockSnapshotFindFirst).toHaveBeenCalledWith({
      where: {
        type: "DWZ",
        subjectKey: "10-029",
        observedAt: { lte: new Date("2025-07-27T12:00:00Z") },
      },
      orderBy: { observedAt: "desc" },
      select: { rating: true },
    });
  });

  it("queries FIDE history by FIDE-ID, taken from the reference rows", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "FIDE_STANDARD", rating: 1950, fideId: "1503014" }),
    ]);
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1960 });

    const data = await loadPlayerBadgeData({ ...query, ratingParam: "elo" });
    expect(mockSnapshotFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: "FIDE_STANDARD",
          subjectKey: "1503014",
        }),
      }),
    );
    expect(data?.delta).toBe(-10);
  });

  it("prefers the FIDE id from the profile key over the reference rows", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "FIDE_STANDARD", rating: 1950, fideId: "9999999" }),
    ]);
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1900 });

    await loadPlayerBadgeData({
      slugOrId: "fide-1503014",
      ratingParam: "elo",
      trend: true,
      now: NOW,
    });
    expect(mockSnapshotFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ subjectKey: "1503014" }),
      }),
    );
  });

  it("reports a zero delta as 0, not as unknown", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1874 });
    const data = await loadPlayerBadgeData(query);
    expect(data?.delta).toBe(0);
  });

  it("leaves the delta unknown when no snapshot is old enough", async () => {
    mockSnapshotFindFirst.mockResolvedValue(null);
    const data = await loadPlayerBadgeData(query);
    expect(data?.delta).toBeNull();
  });

  it("leaves the delta unknown for a bogus historical rating of 0", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 0 });
    expect((await loadPlayerBadgeData(query))?.delta).toBeNull();
  });

  it("skips the history query entirely when trend is off", async () => {
    const data = await loadPlayerBadgeData({ ...query, trend: false });
    expect(mockSnapshotFindFirst).not.toHaveBeenCalled();
    expect(data?.delta).toBeNull();
  });

  it("skips the history query when no subject key can be determined", async () => {
    mockEntryFindMany.mockResolvedValue([
      entry({ type: "FIDE_STANDARD", rating: 1950, fideId: null, pkz: null }),
    ]);
    const data = await loadPlayerBadgeData({
      slugOrId: "nat-10-029-1",
      ratingParam: "elo",
      trend: true,
      now: NOW,
    });
    expect(mockSnapshotFindFirst).not.toHaveBeenCalled();
    expect(data?.delta).toBeNull();
  });

  it("stays bounded: two profile lookups plus one entry and one history query", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1800 });
    await loadPlayerBadgeData(query);
    // Slug miss → key lookup. Both are unique-index probes.
    expect(mockProfileFindFirst).toHaveBeenCalledTimes(2);
    expect(mockEntryFindMany).toHaveBeenCalledTimes(1);
    expect(mockSnapshotFindFirst).toHaveBeenCalledTimes(1);
  });
});
