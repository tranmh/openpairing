/**
 * Arbiter cases: editing a player after the start (player-update.ts) and the
 * starting rank a new entrant gets (starting-rank.ts).
 */
import { describe, expect, it, vi } from "vitest";
import {
  atStartDeltaOf,
  atStartSyncFor,
  deletePlayerWithGamesBlock,
  isManualRatingUpdate,
  isTitleChange,
  loadPlayerGames,
  needsRatingTitleGate,
  playerPatchAudit,
  ratingDeltaOf,
} from "@/lib/player-update";
import { nextStartingRank, nextTeamStartingRank, settleStartingRanks } from "@/lib/starting-rank";
import { EntryClosed } from "@/lib/late-entry/completed";

describe("a late entrant's stale start rating — the refreeze path end to end", () => {
  // Entered in round 3 with the rating list's old 1450; the arbiter corrects to 1610.
  const existing = { ratingNational: 1450, ratingInternational: 0, ratingNationalAtStart: 1450, ratingInternationalAtStart: 0 };
  const validated = { ratingNational: 1610, ratingInternational: 0 };

  it("without refreeze: the live rating changes, the frozen start rating stays, the FIDE gate applies after round 1", () => {
    const sync = atStartSyncFor(false, existing, validated);
    const ratingDelta = ratingDeltaOf(existing, validated);
    const atStartDelta = atStartDeltaOf(false, existing, validated);
    expect(sync).toEqual({});
    expect(ratingDelta).toEqual({ ratingNational: { old: 1450, new: 1610 } });
    expect(needsRatingTitleGate(3, { titleChanged: false, ratingDelta, atStartDelta })).toBe(true);
    expect(isManualRatingUpdate(3, ratingDelta, atStartDelta)).toBe(true);
  });

  it("with refreeze: both start ratings are written, only the changed one is audited", () => {
    expect(atStartSyncFor(true, existing, validated)).toEqual({ ratingNationalAtStart: 1610, ratingInternationalAtStart: 0 });
    expect(atStartDeltaOf(true, existing, validated)).toEqual({ ratingNationalAtStart: { old: 1450, new: 1610 } });
  });

  it("a refreeze to the same values is no change: no gate, no manual-update audit", () => {
    const same = { ratingNational: 1450, ratingInternational: 0 };
    const atStartDelta = atStartDeltaOf(true, existing, same);
    expect(atStartDelta).toEqual({});
    expect(needsRatingTitleGate(5, { titleChanged: false, ratingDelta: ratingDeltaOf(existing, same), atStartDelta })).toBe(false);
  });

  it("an unrated player (start 0) rated later: the start rating is set once, before or after the start", () => {
    expect(atStartSyncFor(undefined, { ratingNationalAtStart: 0, ratingInternationalAtStart: null }, { ratingNational: 1200, ratingInternational: 1300 })).toEqual({
      ratingNationalAtStart: 1200,
      ratingInternationalAtStart: 1300,
    });
  });

  it("a rating corrected down to 0 (unrated) never unfreezes a start rating", () => {
    expect(atStartSyncFor(false, { ratingNationalAtStart: 1500, ratingInternationalAtStart: 1400 }, { ratingNational: 0, ratingInternational: 0 })).toEqual({});
  });

  it("refreeze from a NULL start rating to 0: recorded old null → new 0", () => {
    expect(atStartDeltaOf(true, { ratingNationalAtStart: null, ratingInternationalAtStart: 0 }, { ratingNational: 0, ratingInternational: 0 })).toEqual({
      ratingNationalAtStart: { old: null, new: 0 },
    });
  });
});

describe("the FIDE gate before / after the first round", () => {
  it.each([
    [0, true, false],
    [1, true, true],
    [500, true, true],
  ])("%i rounds, title changed %s → gate %s", (rounds, titleChanged, gate) => {
    expect(needsRatingTitleGate(rounds, { titleChanged, ratingDelta: {}, atStartDelta: {} })).toBe(gate);
  });

  it("a title change alone is no RATING_UPDATED_MANUALLY", () => {
    expect(isManualRatingUpdate(4, {}, {})).toBe(false);
  });

  it.each([
    ["WGM", "GM", true],
    ["CM", "CM", false],
    [null, null, false],
    [undefined, null, false],
    [null, "IM", true],
  ] as const)("title %j over %j: change %s", (next, prev, change) => {
    expect(isTitleChange(next, prev)).toBe(change);
  });
});

describe("PATCH audit — withdraw / reinstate in the middle of an event", () => {
  it("reinstating an already active player writes no status audit", () => {
    expect(playerPatchAudit({ active: true, withdrawnAt: null, withdrawnReason: null }, { active: true, group: null, subgroupId: null })).toEqual([]);
  });

  it("withdrawing an already withdrawn player writes no status audit", () => {
    expect(playerPatchAudit({ active: false }, { active: false, group: null, subgroupId: null })).toEqual([]);
  });

  it("a WAM group moved from A to B while reinstated: two audits, the status first", () => {
    const out = playerPatchAudit({ active: true, group: "B" }, { active: false, group: "A", subgroupId: null });
    expect(out.map((e) => e.kind)).toEqual(["status", "update"]);
    expect(out[0]).toEqual({ kind: "status", type: "PLAYER_REINSTATED", active: true });
  });

  it("unassigning a subgroup (to null) is a change", () => {
    expect(playerPatchAudit({ subgroupId: null }, { active: true, group: null, subgroupId: "sg" })).toEqual([
      { kind: "update", before: { group: null, subgroupId: "sg" }, after: { group: null, subgroupId: null } },
    ]);
  });
});

describe("deleting a player — games keep the player (DELETE_PLAYER_WITH_GAMES)", () => {
  const game = (n: number) => ({ round: { roundNumber: n } });

  it("every round once and ascending, even with 11 rounds (numeric, not string sort)", () => {
    const b = deletePlayerWithGamesBlock({ name: "Jürgen", games: [11, 2, 10, 2, 1].map(game), boardGames: [] });
    expect(b?.params).toEqual({ name: "Jürgen", rounds: "1, 2, 10, 11" });
  });

  it("the name is passed as is (RTL, very long)", () => {
    const name = "محمد " + "x".repeat(200);
    expect(deletePlayerWithGamesBlock({ name, games: [game(1)], boardGames: [] })?.params?.name).toBe(name);
  });

  it("loadPlayerGames counts games only: a white row with no opponent (a bye) is excluded, black rows are games", async () => {
    const tx = {
      pairing: { findMany: vi.fn(async () => []) },
      boardPairing: { findMany: vi.fn(async () => []) },
    };
    await loadPlayerGames(tx as never, "p1");
    const where = { OR: [{ whitePlayerId: "p1", blackPlayerId: { not: null } }, { blackPlayerId: "p1" }] };
    expect(tx.pairing.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(tx.boardPairing.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  });

  it("a late entrant with only missed-round byes is deletable after the start", async () => {
    const tx = { pairing: { findMany: vi.fn(async () => []) }, boardPairing: { findMany: vi.fn(async () => []) } };
    const { games, boardGames } = await loadPlayerGames(tx as never, "late");
    expect(deletePlayerWithGamesBlock({ name: "Late", games, boardGames })).toBeNull();
  });
});

function rankTx(row: Record<string, string> | null, max: number | null) {
  const calls: string[] = [];
  return {
    calls,
    tx: {
      $queryRaw: vi.fn(async () => {
        calls.push("lock");
        return row ? [row] : [];
      }),
      player: { aggregate: vi.fn(async () => (calls.push("player.max"), { _max: { startingRank: max } })) },
      team: { aggregate: vi.fn(async () => (calls.push("team.max"), { _max: { startingRank: max } })) },
    },
  };
}

describe("starting ranks of new entrants", () => {
  it("the 500th player of a full tournament gets 500", async () => {
    const { tx } = rankTx({ status: "IN_PROGRESS", name: "Open", type: "SWISS" }, 499);
    expect(await nextStartingRank(tx as never, "t")).toBe(500);
  });

  it("a gap in the ranks (a player deleted) is not reused: max + 1", async () => {
    const { tx } = rankTx({ status: "IN_PROGRESS" }, 12);
    expect(await nextStartingRank(tx as never, "t")).toBe(13);
  });

  it("the first team of a team tournament gets 1", async () => {
    const { tx } = rankTx({ status: "SETUP", type: "RR_TEAM" }, null);
    expect(await nextTeamStartingRank(tx as never, "t")).toBe(1);
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM", "WAM"])("a finished %s refuses the add under the lock, before reading the max", async (type) => {
    const { tx, calls } = rankTx({ status: "COMPLETED", name: "Done", type }, 5);
    await expect(nextStartingRank(tx as never, "t")).rejects.toBeInstanceOf(EntryClosed);
    expect(calls).toEqual(["lock"]);
  });

  it("the lock is always taken before the maximum is read (team)", async () => {
    const { tx, calls } = rankTx({ status: "IN_PROGRESS" }, 3);
    await nextTeamStartingRank(tx as never, "t");
    expect(calls).toEqual(["lock", "team.max"]);
  });

  it("settle: movers into an empty target get 1..n in the given order (not id order), provisional 0 rewritten", async () => {
    const updates: [string, number][] = [];
    const tx = {
      player: {
        aggregate: vi.fn(async () => ({ _max: { startingRank: null } })),
        findMany: vi.fn(async () => [
          { id: "z", startingRank: 0 },
          { id: "a", startingRank: 0 },
        ]),
        update: vi.fn(async (a: { where: { id: string }; data: { startingRank: number } }) => {
          updates.push([a.where.id, a.data.startingRank]);
        }),
      },
    };
    const ranks = await settleStartingRanks(tx as never, "t", ["z", "a"]);
    expect([...ranks]).toEqual([
      ["z", 1],
      ["a", 2],
    ]);
    expect(updates).toEqual([
      ["z", 1],
      ["a", 2],
    ]);
  });

  it("settle: only the row whose rank changes is written", async () => {
    const tx = {
      player: {
        aggregate: vi.fn(async () => ({ _max: { startingRank: 4 } })),
        findMany: vi.fn(async () => [
          { id: "a", startingRank: 5 },
          { id: "b", startingRank: 0 },
        ]),
        update: vi.fn(async () => undefined),
      },
    };
    await settleStartingRanks(tx as never, "t", ["a", "b"]);
    expect(tx.player.update).toHaveBeenCalledTimes(1);
    expect(tx.player.update).toHaveBeenCalledWith({ where: { id: "b" }, data: { startingRank: 6 } });
  });
});
