/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";
import type { ResolvedPlayerProfile } from "@/lib/public/resolve-player-profile";
import type { RatingHistorySeriesByType } from "@/lib/profile/rating-history";
import type { RatingHistoryPoint } from "@/lib/dwz/rating-history-series";

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findFirst: vi.fn() },
    ratingListEntry: { findMany: vi.fn() },
    ratingHistorySnapshot: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/public/resolve-player-profile", () => ({
  resolvePlayerProfile: vi.fn(),
}));
vi.mock("@/lib/profile/rating-history", () => ({
  loadRatingHistory: vi.fn(),
}));
vi.mock("@/lib/profile/aggregate", () => ({
  summarizePlayerActivity: vi.fn(),
}));

import {
  buildOverlay,
  computeStats,
  loadComparePlayer,
  loadComparison,
  loadCompareOgData,
  pickSharedType,
  type ComparePlayer,
} from "../compare-players";
import { db } from "@/lib/db";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";
import { loadRatingHistory } from "@/lib/profile/rating-history";
import { summarizePlayerActivity } from "@/lib/profile/aggregate";

const mockResolve = vi.mocked(resolvePlayerProfile);
const mockHistory = vi.mocked(loadRatingHistory);
const mockProfileFindFirst = vi.mocked(db.playerProfile.findFirst);
const mockEntryFindMany = vi.mocked(db.ratingListEntry.findMany);
const mockSnapshotFindMany = vi.mocked(db.ratingHistorySnapshot.findMany);
const mockSummarize = vi.mocked(summarizePlayerActivity);

const NOW = new Date("2026-07-27T00:00:00Z");

/** Minimal chartable history point (extra chart fields filled mechanically). */
function point(iso: string, rating: number): RatingHistoryPoint {
  return {
    observedAt: new Date(iso),
    rating,
    dwzIndex: null,
    validityPeriod: null,
    delta: 0,
    cumulativeDelta: 0,
    start: rating,
  };
}

function emptyHistory(): RatingHistorySeriesByType {
  return { DWZ: [], FIDE_STANDARD: [], FIDE_RAPID: [], FIDE_BLITZ: [] };
}

/** A resolved rating-list profile — the common case for compare targets. */
function ratingListResolved(
  over: Partial<{
    profileKey: string;
    name: string;
    title: string | null;
    club: string | null;
    pkz: string | null;
    fideId: string | null;
    ratings: Record<string, number>;
  }> = {},
): ResolvedPlayerProfile {
  return {
    kind: "rating-list",
    profileKey: over.profileKey ?? "fide-100",
    entry: {
      name: over.name ?? "Mustermann, Max",
      title: over.title ?? null,
      club: over.club ?? null,
      // "in" check so an explicit `fideId: null` is honored (?? would default it).
      fideId: "fideId" in over ? over.fideId ?? null : "100",
      pkz: over.pkz ?? null,
      dwzIndex: null,
      nationalId: null,
      ratings: over.ratings ?? { FIDE_STANDARD: 2000 },
    },
    tournaments: [],
  };
}

/** Registers per-slug resolver + per-subject history fixtures. */
function setupPlayers(
  fixtures: Record<
    string,
    { resolved: ResolvedPlayerProfile | null; history?: Partial<RatingHistorySeriesByType> }
  >,
): void {
  mockResolve.mockImplementation(async (slug: string) => fixtures[slug]?.resolved ?? null);
  mockHistory.mockImplementation(async ({ pkz, fideId }) => {
    for (const fixture of Object.values(fixtures)) {
      if (!fixture.resolved || fixture.resolved.kind !== "rating-list") continue;
      const entry = fixture.resolved.entry;
      if ((fideId && entry.fideId === fideId) || (pkz && entry.pkz === pkz)) {
        return { ...emptyHistory(), ...fixture.history };
      }
    }
    return emptyHistory();
  });
}

/** ComparePlayer shell for the pure pickSharedType tests. */
function player(
  ratings: ComparePlayer["ratings"],
  history: Partial<RatingHistorySeriesByType> = {},
): ComparePlayer {
  return {
    slug: "s",
    profileKey: "k",
    name: "n",
    title: null,
    club: null,
    ratings,
    history: { ...emptyHistory(), ...history },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(null);
  mockHistory.mockResolvedValue(emptyHistory());
  mockProfileFindFirst.mockResolvedValue(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockEntryFindMany.mockResolvedValue([] as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockSnapshotFindMany.mockResolvedValue([] as any);
  mockSummarize.mockResolvedValue({ tournaments: 0, games: 0, wins: 0, playerName: null });
});

/* ------------------------------------------------------------------ */
/* computeStats                                                        */
/* ------------------------------------------------------------------ */

describe("computeStats", () => {
  test("empty history without a current rating yields all nulls", () => {
    expect(computeStats([], null, NOW)).toEqual({
      current: null,
      peak: null,
      delta12m: null,
    });
  });

  test("empty history with a current rating: peak = current, no delta", () => {
    expect(computeStats([], 1850, NOW)).toEqual({
      current: 1850,
      peak: 1850,
      delta12m: null,
    });
  });

  test("peak is the history maximum when it exceeds the current rating", () => {
    const stats = computeStats(
      [point("2024-01-01", 2100), point("2025-01-01", 1990)],
      1995,
      NOW,
    );
    expect(stats.peak).toBe(2100);
    expect(stats.current).toBe(1995);
  });

  test("peak is the current rating when it exceeds every history point", () => {
    const stats = computeStats(
      [point("2024-01-01", 1900), point("2025-01-01", 1950)],
      1980,
      NOW,
    );
    expect(stats.peak).toBe(1980);
  });

  test("falls back to the last history point when no current rating exists", () => {
    const stats = computeStats(
      [point("2024-01-01", 1900), point("2025-06-01", 1930)],
      null,
      NOW,
    );
    expect(stats.current).toBe(1930);
  });

  test("delta12m uses the last point at or before the 12-month cutoff", () => {
    const stats = computeStats(
      [
        point("2024-05-01", 1800), // older than cutoff
        point("2025-06-01", 1840), // last point before 2025-07-27 cutoff → baseline
        point("2026-02-01", 1905),
      ],
      1910,
      NOW,
    );
    expect(stats.delta12m).toBe(1910 - 1840);
  });

  test("a point exactly at the cutoff counts as the baseline", () => {
    const stats = computeStats(
      [point("2025-07-27T00:00:00Z", 1700), point("2026-01-01", 1780)],
      null,
      NOW,
    );
    expect(stats.delta12m).toBe(80);
  });

  test("no point old enough for a baseline → delta12m is null, not 0", () => {
    const stats = computeStats(
      [point("2026-01-01", 1700), point("2026-05-01", 1780)],
      null,
      NOW,
    );
    expect(stats.delta12m).toBeNull();
  });

  test("negative development yields a negative delta", () => {
    const stats = computeStats(
      [point("2024-01-01", 2000), point("2026-05-01", 1940)],
      null,
      NOW,
    );
    expect(stats.delta12m).toBe(-60);
  });

  test("sorts unordered input before picking baseline and latest", () => {
    const stats = computeStats(
      [point("2026-05-01", 1780), point("2024-01-01", 1700)],
      null,
      NOW,
    );
    expect(stats.current).toBe(1780);
    expect(stats.delta12m).toBe(80);
  });
});

/* ------------------------------------------------------------------ */
/* buildOverlay                                                        */
/* ------------------------------------------------------------------ */

describe("buildOverlay", () => {
  test("empty inputs produce an empty overlay", () => {
    expect(buildOverlay([], [])).toEqual([]);
  });

  test("merges shared dates into one row and sorts ascending", () => {
    const overlay = buildOverlay(
      [point("2025-02-01", 1900), point("2025-01-01", 1880)],
      [point("2025-02-01", 2000)],
    );
    expect(overlay).toEqual([
      { t: new Date("2025-01-01").getTime(), a: 1880, b: null },
      { t: new Date("2025-02-01").getTime(), a: 1900, b: 2000 },
    ]);
  });

  test("one-sided history keeps the other series null throughout", () => {
    const overlay = buildOverlay([point("2025-01-01", 1880)], []);
    expect(overlay).toEqual([
      { t: new Date("2025-01-01").getTime(), a: 1880, b: null },
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* pickSharedType                                                      */
/* ------------------------------------------------------------------ */

describe("pickSharedType", () => {
  test("prefers DWZ when both players have one", () => {
    const a = player({ DWZ: 1800, FIDE_STANDARD: 1900 });
    const b = player({ DWZ: 2000, FIDE_STANDARD: 2100 });
    expect(pickSharedType(a, b)).toBe("DWZ");
  });

  test("falls back to FIDE_STANDARD when only one side has DWZ", () => {
    const a = player({ DWZ: 1800, FIDE_STANDARD: 1900 });
    const b = player({ FIDE_STANDARD: 2100 });
    expect(pickSharedType(a, b)).toBe("FIDE_STANDARD");
  });

  test("a history-only type counts as available", () => {
    const a = player({}, { DWZ: [point("2024-01-01", 1800)] });
    const b = player({ DWZ: 2000 });
    expect(pickSharedType(a, b)).toBe("DWZ");
  });

  test("returns null when the players share no rating type", () => {
    const a = player({ DWZ: 1800 });
    const b = player({ FIDE_BLITZ: 2100 });
    expect(pickSharedType(a, b)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* loadComparePlayer                                                   */
/* ------------------------------------------------------------------ */

describe("loadComparePlayer", () => {
  test("returns null for an unknown slug", async () => {
    expect(await loadComparePlayer("fide-999")).toBeNull();
  });

  test("rating-list kind: identity comes from the resolved entry, no extra query", async () => {
    setupPlayers({
      "fide-100": {
        resolved: ratingListResolved({
          name: "Carlsen, Magnus",
          title: "GM",
          club: "SC Foo",
          ratings: { FIDE_STANDARD: 2830, FIDE_BLITZ: 2880, NATIONAL: 1234 },
        }),
      },
    });

    const p = await loadComparePlayer("fide-100");
    expect(p).not.toBeNull();
    expect(p?.name).toBe("Carlsen, Magnus");
    expect(p?.title).toBe("GM");
    expect(p?.club).toBe("SC Foo");
    expect(p?.ratings).toEqual({ FIDE_STANDARD: 2830, FIDE_BLITZ: 2880 });
    expect(mockEntryFindMany).not.toHaveBeenCalled();
  });

  test("canonical kind: displayName wins, ratings come from merged list rows", async () => {
    mockResolve.mockResolvedValue({
      kind: "canonical",
      profile: {
        id: "p1",
        profileKey: "fide-100",
        publicSlug: "max",
        displayName: "Max M.",
        bio: null,
        consent: "OPT_IN",
        claimedByUser: null,
      },
      entry: null,
      tournaments: [],
    } as ResolvedPlayerProfile);
    mockEntryFindMany.mockResolvedValue([
      {
        id: "e1",
        name: "Mustermann, Max",
        title: "FM",
        rating: 2300,
        fideId: "100",
        nationalId: null,
        pkz: "555",
        birthDate: null,
        federation: null,
        sex: null,
        club: "SV Bar",
        kFactor: null,
        dwzIndex: null,
        membershipActive: null,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-07" },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any);

    const p = await loadComparePlayer("max");
    expect(p?.name).toBe("Max M.");
    expect(p?.title).toBe("FM");
    expect(p?.club).toBe("SV Bar");
    expect(p?.ratings.FIDE_STANDARD).toBe(2300);
    // History keys prefer the merged entry's ids: fideId AND pkz.
    expect(mockHistory).toHaveBeenCalledWith({ pkz: "555", fideId: "100" });
  });

  test("stub kind: named from tournament history, key parsed for history lookup", async () => {
    mockResolve.mockResolvedValue({
      kind: "stub",
      profileKey: "dsb-10-029-5",
      tournaments: [{ playerName: "Anna Example" }],
    } as unknown as ResolvedPlayerProfile);

    const p = await loadComparePlayer("dsb-10-029-5");
    expect(p?.name).toBe("Anna Example");
    expect(mockHistory).toHaveBeenCalledWith({ pkz: "10-029", fideId: null });
  });
});

/* ------------------------------------------------------------------ */
/* loadComparison                                                      */
/* ------------------------------------------------------------------ */

describe("loadComparison", () => {
  test("both players with DWZ: shared type DWZ, overlay + stats built from it", async () => {
    setupPlayers({
      "dsb-1-0": {
        resolved: ratingListResolved({
          profileKey: "dsb-1-0",
          name: "A",
          fideId: null,
          pkz: "1",
          ratings: { DWZ: 1900, FIDE_STANDARD: 2000 },
        }),
        history: {
          DWZ: [point("2024-06-01", 1800), point("2026-01-01", 1890)],
          FIDE_STANDARD: [point("2024-06-01", 1990)],
        },
      },
      "dsb-2-0": {
        resolved: ratingListResolved({
          profileKey: "dsb-2-0",
          name: "B",
          fideId: null,
          pkz: "2",
          ratings: { DWZ: 2050 },
        }),
        history: { DWZ: [point("2024-06-01", 2100), point("2026-01-01", 2060)] },
      },
    });

    const result = await loadComparison("dsb-1-0", "dsb-2-0", NOW);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.sharedType).toBe("DWZ");
    expect(result.samePlayer).toBe(false);
    expect(result.overlay).toEqual([
      { t: new Date("2024-06-01").getTime(), a: 1800, b: 2100 },
      { t: new Date("2026-01-01").getTime(), a: 1890, b: 2060 },
    ]);
    expect(result.statsA).toEqual({ current: 1900, peak: 1900, delta12m: 100 });
    expect(result.statsB).toEqual({ current: 2050, peak: 2100, delta12m: -50 });
  });

  test("mixed: only one side has DWZ → falls back to FIDE_STANDARD", async () => {
    setupPlayers({
      "dsb-1-0": {
        resolved: ratingListResolved({
          profileKey: "dsb-1-0",
          fideId: "11",
          pkz: "1",
          ratings: { DWZ: 1900, FIDE_STANDARD: 2000 },
        }),
      },
      "fide-22": {
        resolved: ratingListResolved({
          profileKey: "fide-22",
          fideId: "22",
          ratings: { FIDE_STANDARD: 2100, FIDE_RAPID: 2050 },
        }),
      },
    });

    const result = await loadComparison("dsb-1-0", "fide-22", NOW);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.sharedType).toBe("FIDE_STANDARD");
    expect(result.statsA?.current).toBe(2000);
    expect(result.statsB?.current).toBe(2100);
  });

  test("missing player: reports not-found but keeps the resolved side", async () => {
    setupPlayers({
      "fide-100": { resolved: ratingListResolved() },
    });

    const result = await loadComparison("fide-100", "fide-999", NOW);
    expect(result.kind).toBe("not-found");
    if (result.kind !== "not-found") throw new Error("expected not-found");
    expect(result.a?.name).toBe("Mustermann, Max");
    expect(result.b).toBeNull();
  });

  test("both missing: not-found with both sides null", async () => {
    const result = await loadComparison("fide-1", "fide-2", NOW);
    expect(result.kind).toBe("not-found");
    if (result.kind !== "not-found") throw new Error("expected not-found");
    expect(result.a).toBeNull();
    expect(result.b).toBeNull();
  });

  test("self-compare via the identical slug resolves once and flags samePlayer", async () => {
    setupPlayers({ "fide-100": { resolved: ratingListResolved() } });

    const result = await loadComparison("fide-100", "fide-100", NOW);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.samePlayer).toBe(true);
    expect(mockResolve).toHaveBeenCalledTimes(1);
  });

  test("self-compare via two different slugs for the same profile key", async () => {
    const resolved = ratingListResolved({ profileKey: "fide-100" });
    setupPlayers({
      "fide-100": { resolved },
      "max-mustermann": { resolved },
    });

    const result = await loadComparison("max-mustermann", "fide-100", NOW);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.samePlayer).toBe(true);
  });

  test("players with no history: empty overlay, current-only stats", async () => {
    setupPlayers({
      "fide-1": {
        resolved: ratingListResolved({ profileKey: "fide-1", fideId: "1", ratings: { FIDE_STANDARD: 2000 } }),
      },
      "fide-2": {
        resolved: ratingListResolved({ profileKey: "fide-2", fideId: "2", ratings: { FIDE_STANDARD: 2100 } }),
      },
    });

    const result = await loadComparison("fide-1", "fide-2", NOW);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.sharedType).toBe("FIDE_STANDARD");
    expect(result.overlay).toEqual([]);
    expect(result.statsA).toEqual({ current: 2000, peak: 2000, delta12m: null });
    expect(result.statsB).toEqual({ current: 2100, peak: 2100, delta12m: null });
  });

  test("no shared rating type: ok result with null sharedType and stats", async () => {
    setupPlayers({
      "dsb-1-0": {
        resolved: ratingListResolved({
          profileKey: "dsb-1-0",
          fideId: null,
          pkz: "1",
          ratings: { DWZ: 1900 },
        }),
      },
      "fide-2": {
        resolved: ratingListResolved({ profileKey: "fide-2", fideId: "2", ratings: { FIDE_BLITZ: 2100 } }),
      },
    });

    const result = await loadComparison("dsb-1-0", "fide-2", NOW);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.sharedType).toBeNull();
    expect(result.overlay).toEqual([]);
    expect(result.statsA).toBeNull();
    expect(result.statsB).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* loadCompareOgData                                                   */
/* ------------------------------------------------------------------ */

describe("loadCompareOgData", () => {
  function entryRow(over: Record<string, unknown> = {}) {
    return {
      id: "e1",
      name: "Mustermann, Max",
      title: null,
      rating: 2000,
      fideId: "100",
      nationalId: null,
      pkz: null,
      birthDate: null,
      federation: null,
      sex: null,
      club: null,
      kFactor: null,
      dwzIndex: null,
      membershipActive: null,
      ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-07" },
      ...over,
    };
  }

  test("returns null when a side is unknown", async () => {
    expect(await loadCompareOgData("fide-1", "fide-2", NOW)).toBeNull();
  });

  test("returns null for an empty slug", async () => {
    expect(await loadCompareOgData("", "fide-2", NOW)).toBeNull();
  });

  test("honors an explicit opt-out", async () => {
    // Keyed (not queued) mock: both sides load in parallel, so the OPT_OUT row
    // must match on the where clause, not on call order.
    mockProfileFindFirst.mockImplementation((async (args: {
      where: { consent?: string; profileKey?: string };
    }) => {
      const where = args.where;
      if (where.consent === "OPT_OUT" && where.profileKey === "fide-100") {
        return { id: "p1" };
      }
      return null;
    }) as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockEntryFindMany.mockResolvedValue([entryRow()] as any);

    expect(await loadCompareOgData("fide-100", "fide-200", NOW)).toBeNull();
  });

  test("resolves publicSlug (OPT_IN) FIRST, then the exact profileKey", async () => {
    mockProfileFindFirst.mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockEntryFindMany.mockResolvedValue([entryRow()] as any);

    // One side only (the sides resolve in parallel, so a single slug keeps the
    // call order unambiguous — the "b" side reuses the same mock).
    await loadCompareOgData("magnus", "magnus", NOW);

    const wheres = mockProfileFindFirst.mock.calls.map(
      (c) => (c[0] as { where: Record<string, unknown> }).where,
    );
    const slugProbes = wheres.filter((w) => "publicSlug" in w);
    const keyProbes = wheres.filter(
      (w) => "profileKey" in w && w.consent === "OPT_IN",
    );
    // Priority-free `OR: [publicSlug, profileKey]` would let a stray publicSlug
    // outrank the identity it collides with; assert two ordered probes instead.
    expect(wheres[0]).toMatchObject({ publicSlug: "magnus", consent: "OPT_IN" });
    expect(slugProbes).toHaveLength(2);
    expect(keyProbes).toHaveLength(2);
    expect(keyProbes[0]).toMatchObject({ profileKey: "magnus", consent: "OPT_IN" });
    // The slug probe always precedes the key probe.
    expect(wheres.indexOf(slugProbes[0])).toBeLessThan(
      wheres.indexOf(keyProbes[0]),
    );
  });

  test("stops after the slug lookup when it resolves", async () => {
    mockProfileFindFirst.mockImplementation((async (args: {
      where: { publicSlug?: string; consent?: string };
    }) => {
      if (args.where.publicSlug === "magnus") {
        return { profileKey: "fide-100", displayName: "Magnus C.", claimedByUser: null };
      }
      return null;
    }) as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockEntryFindMany.mockResolvedValue([entryRow()] as any);

    const og = await loadCompareOgData("magnus", "magnus", NOW);
    expect(og?.a.name).toBe("Magnus C.");
    // One lookup per side (both sides resolve the same slug), never a second.
    expect(
      mockProfileFindFirst.mock.calls.filter(
        (c) => (c[0] as { where: { profileKey?: string } }).where.profileKey,
      ),
    ).toHaveLength(0);
  });

  test("builds both sides from rating-list rows with a shared type and deltas", async () => {
    mockEntryFindMany.mockImplementation((async (args: {
      where: { fideId?: string };
    }) => {
      if (args.where.fideId === "100") return [entryRow({ rating: 2400, name: "A" })];
      return [entryRow({ id: "e2", fideId: "200", rating: 2500, name: "B" })];
    }) as never);
    mockSnapshotFindMany.mockImplementation((async (args: {
      where: { subjectKey?: string };
    }) => {
      const base = args.where.subjectKey === "100" ? 2350 : 2520;
      return [{ observedAt: new Date("2024-06-01"), rating: base }];
    }) as never);

    const og = await loadCompareOgData("fide-100", "fide-200", NOW);
    expect(og).not.toBeNull();
    expect(og?.sharedType).toBe("FIDE_STANDARD");
    expect(og?.a).toEqual({ name: "A", rating: 2400, delta12m: 50 });
    expect(og?.b).toEqual({ name: "B", rating: 2500, delta12m: -20 });
  });

  test("stub side without rating rows falls back to the activity name", async () => {
    mockEntryFindMany.mockImplementation((async (args: {
      where: { fideId?: string };
    }) => {
      if (args.where.fideId === "100") return [entryRow({ rating: 2400 })];
      return [];
    }) as never);
    mockSummarize.mockResolvedValue({ tournaments: 3, games: 12, wins: 6, playerName: "Anna Example" });

    const og = await loadCompareOgData("fide-100", "fide-200", NOW);
    expect(og?.b.name).toBe("Anna Example");
    expect(og?.b.rating).toBeNull();
    expect(og?.sharedType).toBeNull();
  });
});
