/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";
import type { RawSearchEntry } from "@/lib/rating-lists/search-merge";

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findFirst: vi.fn() },
    ratingListEntry: { findMany: vi.fn(), findFirst: vi.fn() },
    ratingHistorySnapshot: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/profile/aggregate", () => ({
  aggregateTournaments: vi.fn(),
  summarizePlayerActivity: vi.fn(),
}));
vi.mock("@/lib/rankings/profile-chips", () => ({
  loadPercentileBadge: vi.fn(),
  loadRankChips: vi.fn(),
}));

// react's `cache()` requires a request-scoped render in the real runtime;
// pass it through as an identity function so the wrapped resolver is directly
// callable in a plain vitest module (no React tree involved).
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T,>(fn: T): T => fn };
});

import {
  resolvePlayerProfile,
  resolvePlayerOgData,
  pickOgRatings,
} from "../resolve-player-profile";
import { db } from "@/lib/db";
import { aggregateTournaments, summarizePlayerActivity } from "@/lib/profile/aggregate";
import { loadPercentileBadge, loadRankChips } from "@/lib/rankings/profile-chips";

const mockProfileFindFirst = vi.mocked(db.playerProfile.findFirst);
const mockRatingFindMany = vi.mocked(db.ratingListEntry.findMany);
const mockRatingFindFirst = vi.mocked(db.ratingListEntry.findFirst);
const mockHistoryFindMany = vi.mocked(db.ratingHistorySnapshot.findMany);
const mockHistoryFindFirst = vi.mocked(db.ratingHistorySnapshot.findFirst);
const mockAggregate = vi.mocked(aggregateTournaments);
const mockSummarize = vi.mocked(summarizePlayerActivity);
const mockPercentileBadge = vi.mocked(loadPercentileBadge);
const mockRankChips = vi.mocked(loadRankChips);

const emptySummary = { tournaments: 0, games: 0, wins: 0, playerName: null };

/** Queue a playerProfile.findFirst result for the next call (the resolver makes
 *  up to three: slug+OPT_IN, key+OPT_IN, key+OPT_OUT). */
function profileOnce(value: unknown): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockProfileFindFirst.mockResolvedValueOnce(value as any);
}

/** Set the rating-list rows the next findMany resolves to. */
function ratingRows(rows: RawSearchEntry[]): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockRatingFindMany.mockResolvedValue(rows as any);
}

/** Build a RatingListEntry row in the shape mergeRawEntries consumes. */
function ratingRow(over: Partial<RawSearchEntry> & { type?: string } = {}): RawSearchEntry {
  const { type, ...rest } = over;
  return {
    id: "e1",
    name: "Mustermann, Max",
    title: null,
    rating: 2000,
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
    ratingList: { type: type ?? "FIDE_STANDARD", validityPeriod: "2026-01" },
    ...rest,
  };
}

/** A merged tournament row — only the fields the resolver passes through. */
function tournamentRow() {
  return { playerName: "Max" } as unknown as Awaited<ReturnType<typeof aggregateTournaments>>[number];
}

/** Enrichment defaults for the OG payload when no rating data exists. */
const emptyEnrichment = {
  title: null,
  club: null,
  primaryRating: null,
  secondaryRating: null,
  history: [],
  trendDelta: null,
  chip: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  // Default: no profile rows, no tournaments, no rating entries, no history,
  // no chips.
  mockProfileFindFirst.mockResolvedValue(null);
  mockAggregate.mockResolvedValue([]);
  mockRatingFindMany.mockResolvedValue([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockRatingFindFirst.mockResolvedValue(null as any);
  mockHistoryFindMany.mockResolvedValue([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockHistoryFindFirst.mockResolvedValue(null as any);
  mockSummarize.mockResolvedValue(emptySummary);
  mockPercentileBadge.mockResolvedValue(null);
  mockRankChips.mockResolvedValue([]);
});

describe("resolvePlayerProfile", () => {
  test("returns null for an empty key", async () => {
    expect(await resolvePlayerProfile("")).toBeNull();
  });

  test("resolves a canonical profile by publicSlug (OPT_IN) with its rating-list snapshot", async () => {
    // First findFirst (slug + OPT_IN) hits.
    profileOnce({
      id: "p1",
      profileKey: "fide-12991295",
      publicSlug: "max-mustermann",
      displayName: "Max Mustermann",
      bio: null,
      consent: "OPT_IN",
      claimedByUser: null,
    });
    ratingRows([
      ratingRow({ rating: 2412, title: "IM", club: "SC Foo", fideId: "12991295" }),
    ]);

    const resolved = await resolvePlayerProfile("max-mustermann");
    expect(resolved?.kind).toBe("canonical");
    expect(resolved?.entry?.ratings.FIDE_STANDARD).toBe(2412);
    expect(resolved?.entry?.title).toBe("IM");
    // The lookup keys off the PROFILE KEY, never the vanity slug.
    const where = mockRatingFindMany.mock.calls[0][0]?.where as { fideId?: string } | undefined;
    expect(where?.fideId).toBe("12991295");
  });

  test("canonical: entry is null when the player is on no rating list", async () => {
    profileOnce({
      id: "p1",
      profileKey: "fide-12991295",
      publicSlug: "max-mustermann",
      displayName: "Max Mustermann",
      bio: null,
      consent: "OPT_IN",
      claimedByUser: null,
    });
    ratingRows([]);

    const resolved = await resolvePlayerProfile("max-mustermann");
    expect(resolved?.kind).toBe("canonical");
    expect(resolved?.entry).toBeNull();
  });

  test("canonical by profileKey also carries the rating-list snapshot", async () => {
    // slug + OPT_IN misses, key + OPT_IN hits.
    profileOnce(null);
    profileOnce({
      id: "p1",
      profileKey: "fide-12991295",
      publicSlug: null,
      displayName: "Max Mustermann",
      bio: null,
      consent: "OPT_IN",
      claimedByUser: null,
    });
    ratingRows([ratingRow({ rating: 2412, club: "SC Foo", fideId: "12991295" })]);

    const resolved = await resolvePlayerProfile("fide-12991295");
    expect(resolved?.kind).toBe("canonical");
    expect(resolved?.entry?.club).toBe("SC Foo");
  });

  test("returns a stub when no profile but consenting tournament history exists", async () => {
    mockAggregate.mockResolvedValue([tournamentRow()]);
    ratingRows([ratingRow({ rating: 2412, club: "SC Foo", fideId: "12991295" })]);

    const resolved = await resolvePlayerProfile("fide-12991295");
    expect(resolved?.kind).toBe("stub");
    if (resolved?.kind !== "stub") throw new Error("expected stub");
    expect(resolved.profileKey).toBe("fide-12991295");
    expect(resolved.tournaments).toHaveLength(1);
    // A stub is a superset of the rating-list view: the snapshot rides along.
    expect(resolved.entry?.club).toBe("SC Foo");
  });

  test("stub: entry is null when the key has no reference rows", async () => {
    mockAggregate.mockResolvedValue([tournamentRow()]);
    ratingRows([]);

    const resolved = await resolvePlayerProfile("fide-12991295");
    expect(resolved?.kind).toBe("stub");
    expect(resolved?.entry).toBeNull();
  });

  test("stub: no rating query for an email-keyed profile", async () => {
    mockAggregate.mockResolvedValue([tournamentRow()]);

    const resolved = await resolvePlayerProfile("email-abc123def456");
    expect(resolved?.kind).toBe("stub");
    expect(resolved?.entry).toBeNull();
    expect(mockRatingFindMany).not.toHaveBeenCalled();
  });

  test("falls back to a rating-list profile when there is no tournament history", async () => {
    ratingRows([
      ratingRow({ type: "FIDE_STANDARD", rating: 2412, title: "IM", club: "SC Foo", fideId: "12991295" }),
      ratingRow({ id: "e2", type: "FIDE_RAPID", rating: 2388, fideId: "12991295" }),
    ]);

    const resolved = await resolvePlayerProfile("fide-12991295");
    expect(resolved?.kind).toBe("rating-list");
    if (resolved?.kind !== "rating-list") throw new Error("expected rating-list");
    expect(resolved.profileKey).toBe("fide-12991295");
    expect(resolved.tournaments).toEqual([]);
    expect(resolved.entry.fideId).toBe("12991295");
    expect(resolved.entry.title).toBe("IM");
    expect(resolved.entry.club).toBe("SC Foo");
    expect(resolved.entry.ratings.FIDE_STANDARD).toBe(2412);
    expect(resolved.entry.ratings.FIDE_RAPID).toBe(2388);
  });

  test("queries rating entries by FIDE id parsed from the key", async () => {
    ratingRows([ratingRow({ fideId: "12991295" })]);
    await resolvePlayerProfile("fide-12991295");
    const where = mockRatingFindMany.mock.calls[0][0]?.where as { fideId?: string } | undefined;
    expect(where?.fideId).toBe("12991295");
  });

  test("queries rating entries by pkz + dwzIndex for a dsb key", async () => {
    ratingRows([ratingRow({ type: "DWZ", pkz: "10-029", dwzIndex: 5, rating: 1800 })]);
    const resolved = await resolvePlayerProfile("dsb-10-029-5");
    const where = mockRatingFindMany.mock.calls[0][0]?.where as
      | { pkz?: string; dwzIndex?: number }
      | undefined;
    expect(where?.pkz).toBe("10-029");
    expect(where?.dwzIndex).toBe(5);
    expect(resolved?.kind).toBe("rating-list");
  });

  test("honors an explicit OPT_OUT (erasure) even when a rating entry exists", async () => {
    // slug+OPT_IN → null, key+OPT_IN → null, key+OPT_OUT → a row.
    profileOnce(null);
    profileOnce(null);
    profileOnce({ id: "p1" });
    ratingRows([ratingRow({ fideId: "12991295" })]);

    const resolved = await resolvePlayerProfile("fide-12991295");
    expect(resolved).toBeNull();
    // Opt-out short-circuits before any rating-list query.
    expect(mockRatingFindMany).not.toHaveBeenCalled();
  });

  test("does not attempt a rating-list fallback for an email key", async () => {
    const resolved = await resolvePlayerProfile("email-abc123def456");
    expect(resolved).toBeNull();
    expect(mockRatingFindMany).not.toHaveBeenCalled();
  });

  test("returns null when nothing matches", async () => {
    const resolved = await resolvePlayerProfile("fide-99999999");
    expect(resolved).toBeNull();
  });
});

describe("resolvePlayerOgData", () => {
  test("returns null for an empty key", async () => {
    expect(await resolvePlayerOgData("")).toBeNull();
  });

  test("uses the claimed profile's displayName and its activity counts", async () => {
    profileOnce({
      profileKey: "fide-12991295",
      displayName: "Max Mustermann",
      claimedByUser: null,
    });
    mockSummarize.mockResolvedValue({ tournaments: 4, games: 30, wins: 12, playerName: "Max M." });

    const og = await resolvePlayerOgData("max-mustermann");
    expect(og).toEqual({
      name: "Max Mustermann",
      tournaments: 4,
      games: 30,
      wins: 12,
      ...emptyEnrichment,
    });
    // Never falls back to the heavy per-tournament aggregation.
    expect(mockAggregate).not.toHaveBeenCalled();
  });

  test("claimed profile: enriches with ratings, title, and club from the rating lists", async () => {
    profileOnce({
      profileKey: "dsb-10-029-5",
      displayName: "Max Mustermann",
      claimedByUser: null,
    });
    mockSummarize.mockResolvedValue({ tournaments: 4, games: 30, wins: 12, playerName: "Max M." });
    ratingRows([
      ratingRow({ type: "DWZ", rating: 1874, title: "FM", club: "SC Foo", pkz: "10-029", dwzIndex: 5 }),
      ratingRow({ id: "e2", type: "FIDE_STANDARD", rating: 1902, pkz: "10-029" }),
    ]);

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.title).toBe("FM");
    expect(og?.club).toBe("SC Foo");
    expect(og?.primaryRating).toEqual({ type: "DWZ", value: 1874 });
    expect(og?.secondaryRating).toEqual({ type: "FIDE_STANDARD", value: 1902 });
  });

  test("stub: uses the activity name when there is tournament history but no profile", async () => {
    mockSummarize.mockResolvedValue({ tournaments: 2, games: 9, wins: 5, playerName: "Anna Example" });

    const og = await resolvePlayerOgData("fide-12991295");
    expect(og).toEqual({
      name: "Anna Example",
      tournaments: 2,
      games: 9,
      wins: 5,
      ...emptyEnrichment,
    });
  });

  test("rating-list fallback: uses the merged list name with zero counts", async () => {
    ratingRows([ratingRow({ fideId: "12991295", rating: 2412, title: "IM", club: "SC Foo" })]);

    const og = await resolvePlayerOgData("fide-12991295");
    expect(og?.name).toBe("Mustermann, Max");
    expect(og?.tournaments).toBe(0);
    expect(og?.games).toBe(0);
    expect(og?.wins).toBe(0);
    expect(og?.title).toBe("IM");
    expect(og?.primaryRating).toEqual({ type: "FIDE_STANDARD", value: 2412 });
    const where = mockRatingFindMany.mock.calls[0][0]?.where as { fideId?: string } | undefined;
    expect(where?.fideId).toBe("12991295");
  });

  test("builds the 13-month history with a pre-window anchor and the 12-month delta", async () => {
    ratingRows([ratingRow({ type: "DWZ", rating: 1874, pkz: "10-029", dwzIndex: 5 })]);
    const inWindow = [
      { observedAt: new Date("2026-01-01"), rating: 1830 },
      { observedAt: new Date("2026-06-01"), rating: 1874 },
    ];
    const anchor = { observedAt: new Date("2025-05-01"), rating: 1810 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockHistoryFindMany.mockResolvedValue(inWindow as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockHistoryFindFirst.mockResolvedValue(anchor as any);

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.history).toEqual([anchor, ...inWindow]);
    expect(og?.trendDelta).toBe(1874 - 1810);
    // The snapshot query targets the primary type keyed by pkz.
    const where = mockHistoryFindMany.mock.calls[0][0]?.where as
      | { type?: string; subjectKey?: string }
      | undefined;
    expect(where?.type).toBe("DWZ");
    expect(where?.subjectKey).toBe("10-029");
  });

  test("keys FIDE history by fideId and skips history without a subject key", async () => {
    ratingRows([ratingRow({ type: "FIDE_STANDARD", rating: 2412, fideId: "12991295" })]);
    mockHistoryFindMany.mockResolvedValue([
      { observedAt: new Date("2026-02-01"), rating: 2400 },
      { observedAt: new Date("2026-06-01"), rating: 2412 },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any);

    const og = await resolvePlayerOgData("fide-12991295");
    expect(og?.trendDelta).toBe(12);
    const where = mockHistoryFindMany.mock.calls[0][0]?.where as
      | { type?: string; subjectKey?: string }
      | undefined;
    expect(where?.type).toBe("FIDE_STANDARD");
    expect(where?.subjectKey).toBe("12991295");
  });

  test("trendDelta stays null for a 0/1-point history", async () => {
    ratingRows([ratingRow({ type: "DWZ", rating: 1874, pkz: "10-029", dwzIndex: 5 })]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockHistoryFindMany.mockResolvedValue([{ observedAt: new Date("2026-06-01"), rating: 1874 }] as any);

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.history).toHaveLength(1);
    expect(og?.trendDelta).toBeNull();
  });

  test("prefers an elite percentile chip (share ≤ 10)", async () => {
    ratingRows([ratingRow({ type: "DWZ", rating: 1874, pkz: "10-029", dwzIndex: 5 })]);
    mockPercentileBadge.mockResolvedValue({
      type: "DWZ",
      percentile: 96,
      share: 5,
      bracket: "U14",
      href: "/x",
    });

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.chip).toEqual({ kind: "percentile", share: 5, bracket: "U14" });
    expect(mockRankChips).not.toHaveBeenCalled();
  });

  test("falls back to the smallest rank chip when the percentile is not elite", async () => {
    ratingRows([ratingRow({ type: "DWZ", rating: 1874, pkz: "10-029", dwzIndex: 5 })]);
    mockPercentileBadge.mockResolvedValue({
      type: "DWZ",
      percentile: 60,
      share: 40,
      bracket: "ALL",
      href: "/x",
    });
    mockRankChips.mockResolvedValue([
      { scope: "club", scopeName: "SC Foo", rank: 3, href: "/c" },
      { scope: "state", scopeName: "Bayern", rank: 42, href: "/s" },
    ]);

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.chip).toEqual({ kind: "rank", rank: 3, scopeName: "SC Foo" });
  });

  test("uses a non-elite percentile only when no rank chip exists", async () => {
    ratingRows([ratingRow({ type: "DWZ", rating: 1874, pkz: "10-029", dwzIndex: 5 })]);
    mockPercentileBadge.mockResolvedValue({
      type: "DWZ",
      percentile: 60,
      share: 40,
      bracket: "ALL",
      href: "/x",
    });

    const og = await resolvePlayerOgData("dsb-10-029-5");
    expect(og?.chip).toEqual({ kind: "percentile", share: 40, bracket: "ALL" });
  });

  test("honors an explicit OPT_OUT before the rating-list fallback", async () => {
    profileOnce(null); // slug/key OPT_IN lookup misses
    profileOnce({ id: "p1" }); // OPT_OUT lookup hits

    const og = await resolvePlayerOgData("fide-12991295");
    expect(og).toBeNull();
    expect(mockRatingFindMany).not.toHaveBeenCalled();
  });

  test("returns null when nothing matches", async () => {
    expect(await resolvePlayerOgData("fide-99999999")).toBeNull();
  });

  test("does not consult rating lists for an email key", async () => {
    const og = await resolvePlayerOgData("email-abc123def456");
    expect(og).toBeNull();
    expect(mockRatingFindMany).not.toHaveBeenCalled();
    expect(mockHistoryFindMany).not.toHaveBeenCalled();
  });
});

describe("pickOgRatings", () => {
  test("dsb key: DWZ primary, best FIDE secondary", () => {
    expect(
      pickOgRatings("dsb-10-029-5", { DWZ: 1874, FIDE_RAPID: 1901, FIDE_BLITZ: 1880 }),
    ).toEqual({
      primary: { type: "DWZ", value: 1874 },
      secondary: { type: "FIDE_RAPID", value: 1901 },
    });
  });

  test("fide key: FIDE Standard primary, DWZ secondary", () => {
    expect(pickOgRatings("fide-12991295", { DWZ: 1874, FIDE_STANDARD: 1902 })).toEqual({
      primary: { type: "FIDE_STANDARD", value: 1902 },
      secondary: { type: "DWZ", value: 1874 },
    });
  });

  test("fide key without FIDE ratings falls through to DWZ with no secondary", () => {
    expect(pickOgRatings("fide-12991295", { DWZ: 1874 })).toEqual({
      primary: { type: "DWZ", value: 1874 },
      secondary: null,
    });
  });

  test("dsb key without a DWZ falls through to FIDE with no secondary", () => {
    expect(pickOgRatings("dsb-10-029-5", { FIDE_STANDARD: 1902 })).toEqual({
      primary: { type: "FIDE_STANDARD", value: 1902 },
      secondary: null,
    });
  });

  test("no ratings at all", () => {
    expect(pickOgRatings("dsb-10-029-5", {})).toEqual({ primary: null, secondary: null });
  });
});
