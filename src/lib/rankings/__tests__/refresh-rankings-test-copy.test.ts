import { describe, it, expect, vi } from "vitest";

/**
 * The ranking refresh derives each person's performance gap from the games
 * played in tournaments (`perf_games`), matched by FIDE id / PKZ. A test copy
 * (docs/plans/arbiter-flexibility.md, Phase 6) keeps those ids and is filled
 * with random results, so its games must not reach the ranking. Raw SQL cannot
 * inherit a Prisma `where`: the rebuild is run against a recording client and
 * the ranking INSERT it actually issues must filter test copies out of
 * `perf_games`.
 */

const { executed, tx, db } = vi.hoisted(() => {
  const executed: string[] = [];
  const tx = {
    $executeRawUnsafe: vi.fn(async (sql: string) => {
      executed.push(sql);
      return 0;
    }),
    $queryRawUnsafe: vi.fn(async () => []),
  };
  const db = {
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    $executeRawUnsafe: vi.fn(async () => 0),
    $queryRawUnsafe: vi.fn(async () => [{}]),
  };
  return { executed, tx, db };
});

vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/serial-lock", () => ({
  withCoalescedSerialLock: (_key: string, _label: string, _log: unknown, fn: () => unknown) => fn(),
}));
vi.mock("@/lib/clubs/refresh-club-talent", () => ({
  updateClubTalentAggregates: vi.fn(async () => ({ updatedCount: 0, resetCount: 0 })),
}));

import { refreshRankings } from "../refresh-rankings";

describe("refresh-rankings — perf games skip test copies", () => {
  it("the issued ranking INSERT joins each perf game's tournament and drops test copies", async () => {
    await refreshRankings();
    expect(db.$transaction).toHaveBeenCalledTimes(1);

    const insert = executed.filter((sql) => sql.includes("perf_games AS ("));
    expect(insert).toHaveLength(1);
    expect(insert[0]).toMatch(/INSERT INTO "RankingEntry_next"/);

    const perfGames = insert[0].slice(
      insert[0].indexOf("perf_games AS ("),
      insert[0].indexOf("perf_rated AS ("),
    );
    expect(perfGames).toContain(`JOIN "Tournament" t ON t.id = g.tournament_id`);
    expect(perfGames).toMatch(/WHERE t\."isTestCopy" = false/);
    expect(tx.$executeRawUnsafe).toHaveBeenCalled();
  });
});
