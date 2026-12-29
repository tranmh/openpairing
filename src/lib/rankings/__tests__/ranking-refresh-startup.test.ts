import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for the startup catch-up's rebuild decision — in particular the
 * schema-extension self-heal: an already-populated directory whose age-adjusted
 * columns are all NULL must rebuild once (that gap left the Talent Index empty
 * on production), but a directory with no scorable data must NOT loop.
 */

const counts = vi.hoisted(() => ({
  entryCount: 0,
  ageAdjustedCount: 0,
  perfGapCount: 0,
  clubsWithMembers: 0,
  clubsComputed: 0,
}));

const findFirst = vi.hoisted(() => ({
  rebuildable: null as unknown,
  ratingData: null as unknown,
  playedGame: null as unknown,
}));

const runJob = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: vi.fn(async (args?: { where?: { perfGameCount?: unknown } }) => {
        if (!args?.where) return counts.entryCount;
        // The perf-gap self-heal counts `perfGameCount: { not: null }`; the
        // age-adjusted one uses an OR over the *AgeAdjusted columns.
        if (args.where.perfGameCount) return counts.perfGapCount;
        return counts.ageAdjustedCount;
      }),
      findFirst: vi.fn(async () => findFirst.rebuildable),
    },
    pairing: {
      findFirst: vi.fn(async () => findFirst.playedGame),
    },
    boardPairing: {
      findFirst: vi.fn(async () => null),
    },
    ratingListEntry: {
      findFirst: vi.fn(async () => findFirst.ratingData),
    },
    club: {
      count: vi.fn(async (args?: { where?: { talentComputedAt?: unknown } }) =>
        args?.where?.talentComputedAt
          ? counts.clubsComputed
          : counts.clubsWithMembers,
      ),
    },
  },
}));

vi.mock("@/lib/jobs/runner", () => ({ runJob }));

import { rankingRefreshCatchupIfNeeded } from "../ranking-refresh-startup";

beforeEach(() => {
  runJob.mockClear();
  counts.entryCount = 0;
  counts.ageAdjustedCount = 0;
  // Default the perf-gap columns to already-populated so the existing scenarios
  // exercise only the age-adjusted / club branches they were written for.
  counts.perfGapCount = 500;
  counts.clubsWithMembers = 0;
  counts.clubsComputed = 0;
  findFirst.rebuildable = { id: "x" };
  findFirst.ratingData = { id: "rl" };
  findFirst.playedGame = { id: "g" };
});

describe("rankingRefreshCatchupIfNeeded", () => {
  it("rebuilds when the directory is empty but rating data exists", async () => {
    counts.entryCount = 0;
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).toHaveBeenCalledOnce();
  });

  it("skips when the directory is empty and no rating data is present", async () => {
    counts.entryCount = 0;
    findFirst.ratingData = null;
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("skips when populated and age-adjusted columns are already filled", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("self-heals: rebuilds when populated but age-adjusted is all NULL and scorable data exists", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 0;
    findFirst.rebuildable = { id: "has-rating-and-birthyear" };
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).toHaveBeenCalledOnce();
  });

  it("does NOT loop: skips when age-adjusted is all NULL but no scorable data exists", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 0;
    findFirst.rebuildable = null; // no active row with both a rating and birthYear
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("self-heals the club talent pipeline: runs once when age-adjusted is filled but every clubbed club has NULL talentComputedAt and a club member exists", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500; // age-adjusted fine → not a full rebuild
    counts.clubsWithMembers = 100;
    counts.clubsComputed = 0; // no club has been through the talent pass yet
    findFirst.rebuildable = { id: "active-clubbed-member" };
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).toHaveBeenCalledOnce();
  });

  it("does NOT run the talent pass when a club already has talentComputedAt", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    counts.clubsWithMembers = 100;
    counts.clubsComputed = 50; // already computed at least once
    findFirst.rebuildable = { id: "active-clubbed-member" };
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("does NOT run the talent pass (no loop) when no active clubbed member exists", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    counts.clubsWithMembers = 100;
    counts.clubsComputed = 0;
    findFirst.rebuildable = null; // no active RankingEntry with a clubSlug
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("does NOT run the talent pass when no club has members", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    counts.clubsWithMembers = 0;
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("self-heals perf-gap: rebuilds when age-adjusted is filled but perfGameCount is all NULL and a played game exists", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500; // age-adjusted fine → not that branch
    counts.perfGapCount = 0; // perf columns never populated
    findFirst.playedGame = { id: "an-over-the-board-game" };
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).toHaveBeenCalledOnce();
  });

  it("does NOT loop on perf-gap: skips when perfGameCount is all NULL but no played game exists", async () => {
    const { db } = await import("@/lib/db");
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    counts.perfGapCount = 0;
    findFirst.playedGame = null; // no individual game …
    (db.boardPairing.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      null,
    ); // … and no team game
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("does NOT rebuild for perf-gap when perfGameCount is already populated", async () => {
    counts.entryCount = 1000;
    counts.ageAdjustedCount = 500;
    counts.perfGapCount = 250; // perf columns filled on a prior rebuild
    await rankingRefreshCatchupIfNeeded();
    expect(runJob).not.toHaveBeenCalled();
  });

  it("never throws on db failure", async () => {
    const { db } = await import("@/lib/db");
    (db.rankingEntry.count as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("boom"),
    );
    await expect(rankingRefreshCatchupIfNeeded()).resolves.toBeUndefined();
  });
});
