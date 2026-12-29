import { describe, it, expect, beforeEach, vi } from "vitest";

function makeTx() {
  return {
    profileErasureRequest: { update: vi.fn().mockResolvedValue({}) },
    player: { update: vi.fn().mockResolvedValue({}) },
    highlight: { deleteMany: vi.fn().mockResolvedValue({}) },
    achievementBadge: { deleteMany: vi.fn().mockResolvedValue({}) },
    playerProfile: { update: vi.fn().mockResolvedValue({}) },
    registration: { deleteMany: vi.fn().mockResolvedValue({}) },
    resultDispute: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({}),
    },
    reminderSent: { deleteMany: vi.fn().mockResolvedValue({}) },
    // lockRounds (src/lib/rounds/lock.ts) before the disputes are deleted.
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
}

type TxMock = ReturnType<typeof makeTx>;

const { dbMock, findPlayersForProfileKeyMock, txCaptures } = vi.hoisted(() => {
  const txCaptures: unknown[] = [];
  return {
    txCaptures,
    dbMock: {
      profileErasureRequest: { findMany: vi.fn(), update: vi.fn() },
      player: { update: vi.fn() },
      highlight: { deleteMany: vi.fn() },
      achievementBadge: { deleteMany: vi.fn() },
      playerProfile: { update: vi.fn() },
      $transaction: vi.fn(),
    },
    findPlayersForProfileKeyMock: vi.fn(),
  };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
// The league part (squad entries, lineup seats) is covered on PGlite:
// src/lib/league/__tests__/lineup-review-fixes.pglite.test.ts (final review M3).
const leagueErasure = vi.hoisted(() => ({
  loadLeagueErasureTargets: vi.fn(async () => ({ squadEntryIds: [], lineups: [], divisionIds: [] })),
  eraseLeagueTraces: vi.fn(async () => ({ squadEntries: 0, lineups: 0 })),
  refreshErasedSquadSnapshots: vi.fn(async () => undefined),
}));
vi.mock("@/lib/league/erasure", () => leagueErasure);
vi.mock("@/lib/profile/aggregate", () => ({
  findPlayersForProfileKey: findPlayersForProfileKeyMock,
}));

import { runProfileErasure } from "../profile-erasure-cron";

beforeEach(() => {
  for (const fn of [
    dbMock.profileErasureRequest.findMany,
    dbMock.profileErasureRequest.update,
    dbMock.player.update,
    dbMock.highlight.deleteMany,
    dbMock.achievementBadge.deleteMany,
    dbMock.playerProfile.update,
    dbMock.$transaction,
    findPlayersForProfileKeyMock,
  ]) {
    fn.mockReset();
  }
  txCaptures.length = 0;
  // Re-install $transaction default behavior after reset
  dbMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
    const tx = makeTx();
    txCaptures.push(tx);
    return fn(tx);
  });
  findPlayersForProfileKeyMock.mockResolvedValue([]);
});

describe("runProfileErasure — gating", () => {
  it("skips requests whose executeAt is in the future", async () => {
    const now = new Date("2026-05-01T00:00:00Z");
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-06-01T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
    ]);
    const out = await runProfileErasure(now);
    expect(out).toEqual({ executed: 0, skipped: 1 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  it("executes requests whose executeAt has passed", async () => {
    const now = new Date("2026-05-01T00:00:00Z");
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
    ]);
    findPlayersForProfileKeyMock.mockResolvedValue([
      { id: "player-1", name: "Anna", tournamentId: "t1" },
    ]);
    const out = await runProfileErasure(now);
    expect(out).toEqual({ executed: 1, skipped: 0 });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });

  it("does not execute already-cancelled requests (filter by where clause)", async () => {
    // The cron's where: { executedAt: null, cancelledAt: null } excludes them at the DB layer.
    // This test asserts that even if the DB returned a cancelled row, the gating function still skips.
    const now = new Date("2026-05-01T00:00:00Z");
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: new Date("2026-04-20T00:00:00Z"),
        profile: { profileKey: "fide-1" },
      },
    ]);
    const out = await runProfileErasure(now);
    expect(out).toEqual({ executed: 0, skipped: 1 });
  });
});

describe("runProfileErasure — empty queue", () => {
  it("returns zeros and does not call $transaction", async () => {
    dbMock.profileErasureRequest.findMany.mockResolvedValue([]);
    const out = await runProfileErasure(new Date());
    expect(out).toEqual({ executed: 0, skipped: 0 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("runProfileErasure — multiple requests", () => {
  it("processes a mix of executable and pending", async () => {
    const now = new Date("2026-05-01T00:00:00Z");
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
      {
        id: "r2",
        profileId: "pp2",
        executeAt: new Date("2026-06-01T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-2" },
      },
    ]);
    findPlayersForProfileKeyMock.mockResolvedValue([]);
    const out = await runProfileErasure(now);
    expect(out).toEqual({ executed: 1, skipped: 1 });
  });
});

describe("runProfileErasure — ancillary PII wipes (GDPR Art. 17)", () => {
  const now = new Date("2026-05-01T00:00:00Z");

  function seedExecutableRequest() {
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
    ]);
    findPlayersForProfileKeyMock.mockResolvedValue([
      { id: "player-1", name: "Anna", email: "anna@example.com", tournamentId: "t1" },
      { id: "player-2", name: "Anna", email: "anna.work@example.com", tournamentId: "t2" },
      // anonymous re-run / already-scrubbed row: must not produce a null email filter
      { id: "player-3", name: "Anonym-abc123", email: null, tournamentId: "t3" },
    ]);
  }

  it("deletes Registration rows linked to the erased players (email + playerData Json)", async () => {
    seedExecutableRequest();
    await runProfileErasure(now);
    expect(txCaptures).toHaveLength(1);
    const tx = txCaptures[0] as TxMock;
    expect(tx.registration.deleteMany).toHaveBeenCalledWith({
      where: { playerId: { in: ["player-1", "player-2", "player-3"] } },
    });
  });

  it("deletes ResultDispute rows raised by the erased players (free-text reason)", async () => {
    seedExecutableRequest();
    await runProfileErasure(now);
    const tx = txCaptures[0] as TxMock;
    expect(tx.resultDispute.deleteMany).toHaveBeenCalledWith({
      where: { raisedByPlayerId: { in: ["player-1", "player-2", "player-3"] } },
    });
  });

  it("deletes ReminderSent rows addressed to the erased players' emails", async () => {
    seedExecutableRequest();
    await runProfileErasure(now);
    const tx = txCaptures[0] as TxMock;
    expect(tx.reminderSent.deleteMany).toHaveBeenCalledWith({
      where: { email: { in: ["anna@example.com", "anna.work@example.com"] } },
    });
  });
});

// Global round lock order (src/lib/rounds/lock.ts). A dispute decision holds
// the round, then the dispute row, then revokes the player's highlights; the
// erasure deleted the highlights and then the disputes without the round, so
// an erasure racing a decision of that player's dispute could deadlock
// (Postgres aborts one side). The erasure now locks the rounds of the
// player's disputes (ascending) first and deletes the disputes right after,
// before any other row.
describe("executeErasure — round lock order", () => {
  const now = new Date("2026-05-01T00:00:00Z");

  it("locks the rounds of the player's disputes ascending first, then deletes the disputes, then the rest", async () => {
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
    ]);
    findPlayersForProfileKeyMock.mockResolvedValue([
      { id: "player-1", name: "Anna", email: "anna@example.com", tournamentId: "t1" },
    ]);
    const order: string[] = [];
    dbMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = makeTx();
      const record = (name: string, mock: ReturnType<typeof vi.fn>, answer: unknown = {}) =>
        mock.mockImplementation(async () => {
          order.push(name);
          return answer;
        });
      tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
        return [];
      });
      record("resultDispute.findMany", tx.resultDispute.findMany, [
        { pairing: { roundId: "round-b" }, boardPairing: null },
        { pairing: null, boardPairing: { teamPairing: { roundId: "round-a" } } },
        { pairing: { roundId: "round-b" }, boardPairing: null },
      ]);
      record("resultDispute.deleteMany", tx.resultDispute.deleteMany);
      record("player.update", tx.player.update);
      record("highlight.deleteMany", tx.highlight.deleteMany);
      record("registration.deleteMany", tx.registration.deleteMany);
      return fn(tx);
    });

    await runProfileErasure(now);

    const locks = order.filter((o) => o.startsWith("$queryRaw"));
    // The rounds, then (after the disputes) the players of each tournament
    // involved in one statement, before the per-player updates.
    expect(locks).toHaveLength(2);
    expect(locks[1]).toBe('$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]');
    expect(order.indexOf(locks[1])).toBeGreaterThan(order.indexOf("resultDispute.deleteMany"));
    expect(order.indexOf(locks[1])).toBeLessThan(order.indexOf("player.update"));
    expect(locks[0]).toMatch(/^\$queryRaw SELECT "id" FROM "Round" WHERE "id" = ANY\(\?\) ORDER BY "roundNumber", "id" FOR NO KEY UPDATE /);
    expect(JSON.parse(locks[0].slice(locks[0].lastIndexOf(" [[") + 1))[0].sort()).toEqual(["round-a", "round-b"]);
    // Nothing is written before the round lock; the disputes (rows under
    // those rounds) go right after it, before the highlights.
    const firstWrite = order.findIndex((o) => o !== "resultDispute.findMany");
    expect(order[firstWrite]).toBe(locks[0]);
    expect(order[firstWrite + 1]).toBe("resultDispute.deleteMany");
    expect(order.indexOf("highlight.deleteMany")).toBeGreaterThan(firstWrite + 1);
    expect(order.indexOf("player.update")).toBeGreaterThan(firstWrite + 1);
  });
});

// A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is skipped by the
// profile matching, but it still holds the person's name and ids: the
// erasure must reach its rows too.
describe("executeErasure — test copies", () => {
  it("matches the profile's rows in test copies as well", async () => {
    dbMock.profileErasureRequest.findMany.mockResolvedValue([
      {
        id: "r1",
        profileId: "pp1",
        executeAt: new Date("2026-04-15T00:00:00Z"),
        executedAt: null,
        cancelledAt: null,
        profile: { profileKey: "fide-1" },
      },
    ]);
    findPlayersForProfileKeyMock.mockResolvedValue([]);
    await runProfileErasure(new Date("2026-05-01T00:00:00Z"));
    expect(findPlayersForProfileKeyMock).toHaveBeenCalledWith("fide-1", { includeTestCopies: true });
  });
});
