import { describe, it, expect, vi } from "vitest";
import { nextStartingRank, nextTeamStartingRank, settleStartingRanks } from "../starting-rank";
import { EntryClosed } from "../late-entry/completed";

/**
 * The next starting rank is read under the Tournament row (Altbach
 * FINDING-11): two entries at the same moment took the same rank when the
 * maximum was read without a lock.
 */
describe("nextStartingRank", () => {
  const client = (max: number | null) => {
    const calls: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
        return [{ type: "SWISS" }];
      }),
      player: {
        aggregate: vi.fn(async (args: unknown) => {
          calls.push(`aggregate ${JSON.stringify(args)}`);
          return { _max: { startingRank: max } };
        }),
      },
    };
    return { tx, calls };
  };

  it("locks the Tournament row, then reads the maximum: max + 1", async () => {
    const { tx, calls } = client(7);
    expect(await nextStartingRank(tx as never, "t1")).toBe(8);
    expect(calls).toEqual([
      'SELECT "status", "name", "type", "isMatch" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]',
      'aggregate {"where":{"tournamentId":"t1"},"_max":{"startingRank":true}}',
    ]);
  });

  it("an empty tournament starts at 1", async () => {
    expect(await nextStartingRank(client(null).tx as never, "t1")).toBe(1);
  });
});

describe("nextTeamStartingRank (F-A1)", () => {
  it("locks the Tournament row, then reads the teams' maximum: max + 1", async () => {
    const calls: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
        calls.push(strings.join("?").replace(/\s+/g, " ").trim());
        return [{ type: "SWISS_TEAM" }];
      }),
      team: {
        aggregate: vi.fn(async () => {
          calls.push("team.aggregate");
          return { _max: { startingRank: 4 } };
        }),
      },
    };
    expect(await nextTeamStartingRank(tx as never, "t1")).toBe(5);
    expect(calls).toEqual(['SELECT "status", "name", "type", "isMatch" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE', "team.aggregate"]);
  });
});

describe("settleStartingRanks (F-A1: a move racing an add)", () => {
  const client = (othersMax: number | null, current: Record<string, number>) => {
    const updates: { id: string; rank: number }[] = [];
    const tx = {
      player: {
        aggregate: vi.fn(async () => ({ _max: { startingRank: othersMax } })),
        findMany: vi.fn(async () => Object.entries(current).map(([id, startingRank]) => ({ id, startingRank }))),
        update: vi.fn(async (args: { where: { id: string }; data: { startingRank: number } }) => {
          updates.push({ id: args.where.id, rank: args.data.startingRank });
          return {};
        }),
      },
    };
    return { tx, updates };
  };

  it("the moved rows follow every other row; only changed ranks are written", async () => {
    // An add committed rank 7 while the move held provisional 7 and 8.
    const { tx, updates } = client(7, { a: 7, b: 8 });
    const ranks = await settleStartingRanks(tx as never, "t1", ["a", "b"]);
    expect([...ranks]).toEqual([["a", 8], ["b", 9]]);
    expect(updates).toEqual([{ id: "a", rank: 8 }, { id: "b", rank: 9 }]);
    expect(tx.player.aggregate).toHaveBeenCalledWith({
      where: { tournamentId: "t1", id: { notIn: ["a", "b"] } },
      _max: { startingRank: true },
    });
  });

  it("no race: the provisional ranks stand, nothing written", async () => {
    const { tx, updates } = client(6, { a: 7, b: 8 });
    await settleStartingRanks(tx as never, "t1", ["a", "b"]);
    expect(updates).toEqual([]);
  });

  it("no rows: no statement", async () => {
    const { tx } = client(6, {});
    expect((await settleStartingRanks(tx as never, "t1", [])).size).toBe(0);
    expect(tx.player.aggregate).not.toHaveBeenCalled();
  });
});

describe("an entry into a finished tournament (F-A2)", () => {
  const finished = () => ({
    $queryRaw: vi.fn(async () => [{ status: "COMPLETED", name: "Open A" }]),
    player: { aggregate: vi.fn() },
    team: { aggregate: vi.fn() },
  });
  it("nextStartingRank refuses under the lock, before reading the maximum", async () => {
    const tx = finished();
    await expect(nextStartingRank(tx as never, "t1")).rejects.toBeInstanceOf(EntryClosed);
    expect(tx.player.aggregate).not.toHaveBeenCalled();
  });
  it("nextTeamStartingRank too", async () => {
    const tx = finished();
    await expect(nextTeamStartingRank(tx as never, "t1")).rejects.toMatchObject({ tournament: { id: "t1", name: "Open A" } });
  });
});
