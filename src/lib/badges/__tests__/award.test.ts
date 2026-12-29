import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AggregatedTournament } from "@/lib/profile/aggregate";

/**
 * The badge writer (docs/plans/player-journey-bundle.md, D2): aggregate →
 * detect → one transaction that adds what is earned and removes the
 * per-tournament badges a corrected result no longer earns. A fake
 * AchievementBadge table keeps the rows between calls and applies the
 * (profileId, type, payload) unique key the way `skipDuplicates` does.
 */

type Row = { id: string; profileId: string; type: string; payload: Record<string, unknown> };

const { store, dbMock, aggregate } = vi.hoisted(() => {
  const store = {
    rows: [] as Row[],
    seq: 0,
    /** The PlayerProfile rows as committed: id → key and claim. */
    profiles: new Map<string, { profileKey: string; claimedByUserId: string | null }>(),
  };
  const key = (r: { profileId: string; type: string; payload: unknown }) =>
    `${r.profileId}|${r.type}|${JSON.stringify(r.payload)}`;
  const achievementBadge = {
    findMany: vi.fn(async ({ where }: { where: { profileId: string } }) =>
      store.rows.filter((r) => r.profileId === where.profileId),
    ),
    count: vi.fn(),
    createMany: vi.fn(async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
      let count = 0;
      for (const d of data) {
        if (store.rows.some((r) => key(r) === key(d))) {
          if (!skipDuplicates) throw new Error("unique violation");
          continue;
        }
        store.rows.push({ ...d, id: `b${++store.seq}` });
        count++;
      }
      return { count };
    }),
    deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
      const before = store.rows.length;
      store.rows = store.rows.filter((r) => !where.id.in.includes(r.id));
      return { count: before - store.rows.length };
    }),
  };
  const dbMock = {
    achievementBadge,
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    playerProfile: { findMany: vi.fn() },
    // The transaction re-reads the profile under a row lock ($queryRaw … FOR SHARE).
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
      fn({
        achievementBadge,
        $queryRaw: vi.fn(async (_sql: TemplateStringsArray, profileId: string) => {
          const p = store.profiles.get(profileId);
          return p ? [p] : [];
        }),
      }),
    ),
  };
  return { store, dbMock, aggregate: vi.fn() };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/profile/aggregate", () => ({ aggregateTournaments: aggregate }));

import { syncBadgesForProfile, syncBadgesForTournament } from "../award";
import { backfillBadges } from "../backfill";

function entry(over: Partial<AggregatedTournament>): AggregatedTournament {
  return {
    tournamentId: "t1",
    tournamentName: "Open",
    tournamentDate: null,
    playerId: "p1",
    playerName: "Anna",
    totalGames: 5,
    wins: 5,
    draws: 0,
    losses: 0,
    ratingOld: 1500,
    ratingNew: null,
    delta: null,
    movedOut: false,
    movedTo: null,
    completed: true,
    withdrawn: false,
    forfeited: 0,
    roundsHeld: 5,
    roundsPlayed: 5,
    ...over,
  };
}

const typesOf = (profileId = "prof1") =>
  store.rows
    .filter((r) => r.profileId === profileId)
    .map((r) => `${r.type}${JSON.stringify(r.payload)}`)
    .sort();

beforeEach(() => {
  vi.clearAllMocks();
  store.rows = [];
  store.seq = 0;
  store.profiles = new Map([
    ["prof1", { profileKey: "fide-1", claimedByUserId: "u1" }],
    ["prof2", { profileKey: "fide-2", claimedByUserId: "u2" }],
  ]);
  aggregate.mockResolvedValue([entry({})]);
  dbMock.tournament.findUnique.mockResolvedValue({ id: "t1", isTestCopy: false });
  dbMock.player.findMany.mockResolvedValue([]);
  dbMock.playerProfile.findMany.mockResolvedValue([]);
});

describe("syncBadgesForProfile", () => {
  it("writes the detected badges with a canonical payload, in one transaction", async () => {
    const result = await syncBadgesForProfile("prof1", "fide-1");
    // Every entered result (the director's view): a badge is a durable award (Phase 6 item 7).
    expect(aggregate).toHaveBeenCalledWith("fide-1", { publicView: false });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    expect(dbMock.achievementBadge.createMany).toHaveBeenCalledWith({
      data: [
        { profileId: "prof1", type: "PERFECT_SCORE", payload: { tournamentId: "t1" } },
        { profileId: "prof1", type: "NO_FORFEITS", payload: { tournamentId: "t1" } },
      ],
      skipDuplicates: true,
    });
    expect(result).toEqual({ awarded: 2, revoked: 0 });
  });

  it("a cumulative badge's payload is {}", async () => {
    aggregate.mockResolvedValue(
      // One drawn game each: counts toward IRON_PLAYER (a finished tournament
      // with a game), earns no per-tournament badge.
      Array.from({ length: 10 }, (_, i) => entry({ tournamentId: `t${i}`, totalGames: 1, wins: 0, draws: 1 })),
    );
    await syncBadgesForProfile("prof1", "fide-1");
    expect(typesOf()).toEqual(['IRON_PLAYER_10{}']);
  });

  it("is idempotent: a second call writes nothing new", async () => {
    await syncBadgesForProfile("prof1", "fide-1");
    const first = typesOf();
    const again = await syncBadgesForProfile("prof1", "fide-1");
    expect(typesOf()).toEqual(first);
    expect(again).toEqual({ awarded: 0, revoked: 0 });
  });

  it("revokes a per-tournament badge a corrected result no longer earns", async () => {
    await syncBadgesForProfile("prof1", "fide-1");
    expect(typesOf()).toContain('PERFECT_SCORE{"tournamentId":"t1"}');
    aggregate.mockResolvedValue([entry({ wins: 4, losses: 1 })]);
    const result = await syncBadgesForProfile("prof1", "fide-1");
    expect(typesOf()).toEqual(['NO_FORFEITS{"tournamentId":"t1"}']);
    expect(result).toEqual({ awarded: 0, revoked: 1 });
  });

  it("keeps the badges of tournaments outside the aggregate, and every cumulative badge", async () => {
    store.rows.push(
      { id: "x1", profileId: "prof1", type: "PERFECT_SCORE", payload: { tournamentId: "gone" } },
      { id: "x2", profileId: "prof1", type: "IRON_PLAYER_10", payload: {} },
    );
    await syncBadgesForProfile("prof1", "fide-1");
    expect(typesOf()).toEqual([
      'IRON_PLAYER_10{}',
      'NO_FORFEITS{"tournamentId":"t1"}',
      'PERFECT_SCORE{"tournamentId":"gone"}',
      'PERFECT_SCORE{"tournamentId":"t1"}',
    ]);
  });

  it("nothing detected and nothing to revoke: no write at all", async () => {
    aggregate.mockResolvedValue([]);
    expect(await syncBadgesForProfile("prof1", "fide-1")).toEqual({ awarded: 0, revoked: 0 });
    expect(dbMock.achievementBadge.createMany).not.toHaveBeenCalled();
    expect(dbMock.achievementBadge.deleteMany).not.toHaveBeenCalled();
  });
});

describe("syncBadgesForTournament", () => {
  it("syncs the existing profiles of the tournament's players, by derived key", async () => {
    dbMock.player.findMany.mockResolvedValue([
      { fideId: "1", pkz: null, dwzIndex: null, nationalId: null, email: null },
      { fideId: null, pkz: "B12", dwzIndex: 5, nationalId: null, email: null },
      { fideId: null, pkz: null, dwzIndex: null, nationalId: null, email: null },
    ]);
    dbMock.playerProfile.findMany.mockResolvedValue([{ id: "prof1", profileKey: "fide-1" }]);
    const result = await syncBadgesForTournament("t1");
    expect(dbMock.player.findMany.mock.calls[0][0].where).toEqual({ tournamentId: "t1" });
    expect(dbMock.playerProfile.findMany).toHaveBeenCalledWith({
      // Claimed profiles only: an erased profile is unclaimed (profile
      // erasure cron) and must not get its deleted badges back.
      where: { profileKey: { in: ["fide-1", "dsb-B12-5"] }, claimedByUserId: { not: null } },
      select: { id: true, profileKey: true },
    });
    expect(aggregate).toHaveBeenCalledTimes(1);
    // Every entered result (the director's view): a badge is a durable award (Phase 6 item 7).
    expect(aggregate).toHaveBeenCalledWith("fide-1", { publicView: false });
    expect(result).toEqual({ profiles: 1 });
  });

  it("an unclaimed person (no profile row) gets nothing and no profile is created", async () => {
    dbMock.player.findMany.mockResolvedValue([{ fideId: "7", pkz: null, dwzIndex: null, nationalId: null, email: null }]);
    expect(await syncBadgesForTournament("t1")).toEqual({ profiles: 0 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect("upsert" in dbMock.playerProfile || "create" in dbMock.playerProfile).toBe(false);
  });

  it("a test copy is skipped", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({ id: "t1", isTestCopy: true });
    expect(await syncBadgesForTournament("t1")).toEqual({ profiles: 0 });
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });

  it("a missing tournament is skipped", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(null);
    expect(await syncBadgesForTournament("t1")).toEqual({ profiles: 0 });
  });
});

describe("syncBadgesForProfile — dry run", () => {
  it("counts what it would award and revoke, writes nothing", async () => {
    store.rows.push({ id: "x1", profileId: "prof1", type: "PERFECT_SCORE", payload: { tournamentId: "t1" } });
    aggregate.mockResolvedValue([entry({ wins: 4, losses: 1, totalGames: 5 })]);
    const result = await syncBadgesForProfile("prof1", "fide-1", { dryRun: true });
    expect(result).toEqual({ awarded: 1, revoked: 1 }); // NO_FORFEITS new, PERFECT_SCORE gone
    expect(dbMock.achievementBadge.createMany).not.toHaveBeenCalled();
    expect(dbMock.achievementBadge.deleteMany).not.toHaveBeenCalled();
    expect(store.rows).toHaveLength(1);
  });
});

describe("backfillBadges (scripts/backfill-badges.ts)", () => {
  it("syncs every claimed profile, in pages, and totals the result", async () => {
    dbMock.playerProfile.findMany
      .mockResolvedValueOnce([
        { id: "prof1", profileKey: "fide-1" },
        { id: "prof2", profileKey: "fide-2" },
      ])
      .mockResolvedValueOnce([]);
    const lines: string[] = [];
    const total = await backfillBadges({ dryRun: false, pageSize: 2, log: (l) => lines.push(l) });
    expect(dbMock.playerProfile.findMany.mock.calls[0][0]).toMatchObject({
      where: { claimedByUserId: { not: null } },
      take: 2,
    });
    expect(dbMock.playerProfile.findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: "prof2" }, skip: 1 });
    expect(total).toEqual({ profiles: 2, awarded: 4, revoked: 0 });
    expect(typesOf("prof1")).toHaveLength(2);
    expect(typesOf("prof2")).toHaveLength(2);
    // Idempotent: a second run awards nothing.
    dbMock.playerProfile.findMany
      .mockResolvedValueOnce([{ id: "prof1", profileKey: "fide-1" }, { id: "prof2", profileKey: "fide-2" }])
      .mockResolvedValueOnce([]);
    expect(await backfillBadges({ dryRun: false, pageSize: 2, log: () => {} })).toEqual({
      profiles: 2,
      awarded: 0,
      revoked: 0,
    });
  });

  it("a dry run writes nothing", async () => {
    dbMock.playerProfile.findMany.mockResolvedValueOnce([{ id: "prof1", profileKey: "fide-1" }]).mockResolvedValueOnce([]);
    const total = await backfillBadges({ dryRun: true, log: () => {} });
    expect(total).toEqual({ profiles: 1, awarded: 2, revoked: 0 });
    expect(store.rows).toHaveLength(0);
  });
});

// Badges only for a profile whose key is a real identity (FIDE id, DSB
// PKZ + index, national id). An `email-<hash>` key may be shared by a whole
// family (one parent address for several children): its badges would mix
// people. Open issue: per-person identity on shared addresses.
describe("badge eligibility: real identities only", () => {
  it("an email-keyed profile is never synced: nothing aggregated, nothing written", async () => {
    aggregate.mockResolvedValue([entry({})]);
    expect(await syncBadgesForProfile("prof9", "email-0123456789ab")).toEqual({ awarded: 0, revoked: 0 });
    expect(aggregate).not.toHaveBeenCalled();
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  it("the tournament sync looks up only the profiles of real identities", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({ id: "t1", isTestCopy: false });
    dbMock.player.findMany.mockResolvedValue([
      { fideId: "1", pkz: null, dwzIndex: null, nationalId: null, email: null },
      { fideId: null, pkz: null, dwzIndex: null, nationalId: "N9", email: null },
      { fideId: null, pkz: null, dwzIndex: null, nationalId: null, email: "family@x.com" },
    ]);
    dbMock.playerProfile.findMany.mockResolvedValue([]);
    await syncBadgesForTournament("t1");
    expect(dbMock.playerProfile.findMany.mock.calls[0][0].where.profileKey).toEqual({ in: ["fide-1", "nat-N9"] });
  });

  it("the backfill skips email-keyed profiles", async () => {
    aggregate.mockResolvedValue([]);
    dbMock.playerProfile.findMany
      .mockResolvedValueOnce([
        { id: "prof1", profileKey: "fide-1" },
        { id: "prof2", profileKey: "email-0123456789ab" },
      ])
      .mockResolvedValueOnce([]);
    const totals = await backfillBadges({ dryRun: false, log: () => {} });
    expect(aggregate).toHaveBeenCalledTimes(1);
    // Every entered result (the director's view): a badge is a durable award (Phase 6 item 7).
    expect(aggregate).toHaveBeenCalledWith("fide-1", { publicView: false });
    expect(totals.profiles).toBe(1);
  });
});

// The profile erasure cron unclaims a profile and deletes its badges. A sync
// that read the profile as claimed before the erasure must not write its
// badges back: the transaction re-reads the profile (row lock) and writes
// nothing unless it is still claimed with a real-identity key.
describe("syncBadgesForProfile — a profile unclaimed between read and write", () => {
  it("an erasure between the aggregate read and the write: nothing written", async () => {
    aggregate.mockImplementation(async () => {
      store.profiles.set("prof1", { profileKey: "fide-1", claimedByUserId: null });
      return [entry({})];
    });
    expect(await syncBadgesForProfile("prof1", "fide-1")).toEqual({ awarded: 0, revoked: 0 });
    expect(store.rows).toEqual([]);
  });

  it("a profile deleted meanwhile: nothing written", async () => {
    aggregate.mockImplementation(async () => {
      store.profiles.delete("prof1");
      return [entry({})];
    });
    expect(await syncBadgesForProfile("prof1", "fide-1")).toEqual({ awarded: 0, revoked: 0 });
    expect(store.rows).toEqual([]);
  });

  it("the backfill: a profile listed as claimed, unclaimed before its write, gets nothing", async () => {
    dbMock.playerProfile.findMany.mockResolvedValueOnce([{ id: "prof1", profileKey: "fide-1" }]).mockResolvedValueOnce([]);
    aggregate.mockImplementation(async () => {
      store.profiles.set("prof1", { profileKey: "fide-1", claimedByUserId: null });
      return [entry({})];
    });
    const totals = await backfillBadges({ dryRun: false, log: () => {} });
    expect(totals.awarded).toBe(0);
    expect(store.rows).toEqual([]);
  });
});

