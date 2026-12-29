import { describe, test, expect, vi, beforeEach } from "vitest";

// Pure helpers + the DB-touching `applyUnratedLottery` with a mocked Prisma
// client. The route-level wiring (guards, backup order, ctx refresh) lives in
// src/app/api/tournaments/[id]/rounds/__tests__/unrated-lottery.test.ts.

const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const transaction = vi.fn();
const txPlayerUpdate = vi.fn();
const txTeamUpdate = vi.fn();
const txTournamentUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

import { logAudit } from "@/lib/audit";
import {
  applyUnratedLottery,
  assignShuffledRanks,
  isTeamUnrated,
} from "../unrated-lottery";

const session = { user: { id: "u1" } } as never;

function ratingFields(nat: number, int = 0) {
  return {
    ratingNational: nat,
    ratingInternational: int,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
  };
}

function isPermutation(ranks: number[], n: number): boolean {
  return (
    ranks.length === n &&
    [...ranks].sort((a, b) => a - b).every((r, i) => r === i + 1)
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  txLog.length = 0;
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        txLog.push(`$queryRaw ${strings.join("?").trim()} ${JSON.stringify(values)}`);
        return [];
      }),
      player: {
        update: vi.fn(async (a: unknown) => {
          txLog.push("player.update");
          return txPlayerUpdate(a);
        }),
      },
      team: {
        update: vi.fn(async (a: unknown) => {
          txLog.push("team.update");
          return txTeamUpdate(a);
        }),
      },
      tournament: { update: txTournamentUpdate },
    }),
  );
});

/** Statement order inside the lottery transaction. */
const txLog: string[] = [];

describe("isTeamUnrated", () => {
  test("true when every eligible board has rating 0", () => {
    const members = [
      { boardNumber: 1, player: ratingFields(0) },
      { boardNumber: 2, player: ratingFields(0) },
    ];
    expect(isTeamUnrated(members, 2, "NATIONAL_RATING")).toBe(true);
  });

  test("false when a single eligible board is rated (average > 0)", () => {
    const members = [
      { boardNumber: 1, player: ratingFields(1800) },
      { boardNumber: 2, player: ratingFields(0) },
    ];
    expect(isTeamUnrated(members, 2, "NATIONAL_RATING")).toBe(false);
  });

  test("boards beyond boardCount are ignored", () => {
    // Only board 3 is rated, but boardCount is 2 → the team is unrated.
    const members = [
      { boardNumber: 1, player: ratingFields(0) },
      { boardNumber: 2, player: ratingFields(0) },
      { boardNumber: 3, player: ratingFields(2200) },
    ];
    expect(isTeamUnrated(members, 2, "NATIONAL_RATING")).toBe(true);
  });

  test("a team with no eligible member counts as unrated", () => {
    expect(isTeamUnrated([], 4, "NATIONAL_RATING")).toBe(true);
  });

  test("honours the sortingDisplay (Elo-only team is rated under INTERNATIONAL_RATING)", () => {
    const members = [{ boardNumber: 1, player: ratingFields(0, 2000) }];
    expect(isTeamUnrated(members, 1, "NATIONAL_RATING")).toBe(true);
    expect(isTeamUnrated(members, 1, "INTERNATIONAL_RATING")).toBe(false);
  });
});

describe("assignShuffledRanks", () => {
  test("returns a permutation of 1..n over the same ids, keeping the old rank", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      startingRank: i + 1,
    }));
    const out = assignShuffledRanks(rows);
    expect(out.map((r) => r.id).sort()).toEqual(rows.map((r) => r.id).sort());
    expect(isPermutation(out.map((r) => r.new), 12)).toBe(true);
    for (const r of out) {
      expect(r.old).toBe(Number(r.id.slice(1)) + 1);
    }
  });

  test("does not mutate the input array", () => {
    const rows = [
      { id: "a", startingRank: 1 },
      { id: "b", startingRank: 2 },
    ];
    const snapshot = rows.map((r) => ({ ...r }));
    assignShuffledRanks(rows);
    expect(rows).toEqual(snapshot);
  });
});

describe("applyUnratedLottery — SWISS", () => {
  const tournament = {
    id: "t1",
    type: "SWISS",
    sortingDisplay: "NATIONAL_RATING",
    boardCount: 0,
    unratedHandling: "ESTIMATE_REQUIRED",
  } as never;

  test("no unrated active player → not applied, DB untouched", async () => {
    playerFindMany.mockResolvedValue([
      { id: "pA", startingRank: 1, active: true, ...ratingFields(1900) },
      { id: "pB", startingRank: 2, active: true, ...ratingFields(1850) },
      // An inactive unrated player does not count.
      { id: "pC", startingRank: 3, active: false, ...ratingFields(0) },
    ]);
    const outcome = await applyUnratedLottery({ tournament, session });
    expect(outcome).toEqual({ applied: false, unratedCount: 0 });
    expect(transaction).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("shuffles ALL players, switches the policy and audits, in one transaction", async () => {
    playerFindMany.mockResolvedValue([
      { id: "pA", startingRank: 1, active: true, ...ratingFields(1900) },
      { id: "pB", startingRank: 2, active: true, ...ratingFields(0) },
      { id: "pC", startingRank: 3, active: true, ...ratingFields(0) },
      { id: "pD", startingRank: 4, active: false, ...ratingFields(0) },
    ]);
    const outcome = await applyUnratedLottery({ tournament, session });
    expect(outcome.applied).toBe(true);
    if (!outcome.applied) return;
    expect(outcome.kind).toBe("players");
    // Only ACTIVE unrated players are counted (pD is inactive)…
    expect(outcome.unratedCount).toBe(2);
    // …but every player, inactive included, gets a fresh rank.
    expect(txPlayerUpdate).toHaveBeenCalledTimes(4);
    const written = txPlayerUpdate.mock.calls.map(
      (c) => (c[0] as { data: { startingRank: number } }).data.startingRank,
    );
    expect(isPermutation(written, 4)).toBe(true);
    // L2: every player locked in one statement before the per-player writes
    // (global lock order, src/lib/rounds/lock.ts).
    expect(txLog[0]).toBe('$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]');
    expect(txLog.slice(1)).toEqual(["player.update", "player.update", "player.update", "player.update"]);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { unratedHandling: "SORT_TO_END" },
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [args, tx] = vi.mocked(logAudit).mock.calls[0];
    expect(args).toMatchObject({
      tournamentId: "t1",
      type: "STARTING_RANK_REGENERATED",
      entity: { type: "tournament", id: "t1" },
      meta: {
        reason: "unrated-lottery",
        kind: "players",
        unratedCount: 2,
        unratedHandling: { before: "ESTIMATE_REQUIRED", after: "SORT_TO_END" },
      },
    });
    // Audit rides the same transaction as the rank + policy writes.
    expect(tx).toBeDefined();
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  test("a frozen atStart rating counts as rated (effectiveRating prefers it)", async () => {
    playerFindMany.mockResolvedValue([
      {
        id: "pA",
        startingRank: 1,
        active: true,
        ...ratingFields(0),
        ratingNationalAtStart: 1700,
      },
    ]);
    const outcome = await applyUnratedLottery({ tournament, session });
    expect(outcome.applied).toBe(false);
  });
});

describe("applyUnratedLottery — SWISS_TEAM", () => {
  const tournament = {
    id: "t1",
    type: "SWISS_TEAM",
    sortingDisplay: "NATIONAL_RATING",
    boardCount: 2,
    unratedHandling: "ESTIMATE_REQUIRED",
  } as never;

  function team(id: string, startingRank: number, ratings: number[]) {
    return {
      id,
      startingRank,
      members: ratings.map((r, i) => ({ boardNumber: i + 1, player: ratingFields(r) })),
    };
  }

  test("all teams rated → not applied", async () => {
    teamFindMany.mockResolvedValue([
      team("tA", 1, [2000, 1900]),
      team("tB", 2, [1800, 0]), // average > 0 → rated
    ]);
    const outcome = await applyUnratedLottery({ tournament, session });
    expect(outcome).toEqual({ applied: false, unratedCount: 0 });
    expect(transaction).not.toHaveBeenCalled();
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("one fully unrated team → shuffles teams, switches policy, audits kind=teams", async () => {
    teamFindMany.mockResolvedValue([
      team("tA", 1, [2000, 1900]),
      team("tB", 2, [0, 0]),
      team("tC", 3, [1500, 1400]),
    ]);
    const outcome = await applyUnratedLottery({ tournament, session });
    expect(outcome.applied).toBe(true);
    if (!outcome.applied) return;
    expect(outcome.kind).toBe("teams");
    expect(outcome.unratedCount).toBe(1);
    expect(txTeamUpdate).toHaveBeenCalledTimes(3);
    // Every team locked in one statement before the per-team writes.
    expect(txLog).toEqual([
      '$queryRaw SELECT "id" FROM "Team" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]',
      "team.update",
      "team.update",
      "team.update",
    ]);
    expect(txPlayerUpdate).not.toHaveBeenCalled();
    const written = txTeamUpdate.mock.calls.map(
      (c) => (c[0] as { data: { startingRank: number } }).data.startingRank,
    );
    expect(isPermutation(written, 3)).toBe(true);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { unratedHandling: "SORT_TO_END" },
    });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "STARTING_RANK_REGENERATED",
      meta: { reason: "unrated-lottery", kind: "teams", unratedCount: 1 },
    });
  });
});
