import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn() },
    round: { findUnique: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import {
  loadChainHeadRows,
  loadRoundWithPairings,
  lockedGamesTouchedBlock,
  wamCrossGroupBlock,
} from "../manual-edit-reads";

const playerFindMany = vi.mocked(db.player.findMany);
const roundFindUnique = vi.mocked(db.round.findUnique);

beforeEach(() => {
  playerFindMany.mockReset();
  roundFindUnique.mockReset();
});

describe("lockedGamesTouchedBlock", () => {
  const rows = [
    { id: "r1", whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN" },
    { id: "r2", whitePlayerId: "C", blackPlayerId: "D", result: "NOT_PLAYED" },
    { id: "r3", whitePlayerId: "E", blackPlayerId: null, result: "BYE" },
  ];

  test("an edit that leaves the games with a result alone: null, nothing read", async () => {
    const block = await lockedGamesTouchedBlock("t1", 3, rows, {
      updates: [{ pairingId: "r2", whitePlayerId: "D", blackPlayerId: "C" }],
      deletions: ["r3"],
      additions: [],
    });
    expect(block).toBeNull();
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("deleting a game with a result: PAIRING_HAS_RESULT naming its players", async () => {
    playerFindMany.mockResolvedValue([
      { id: "A", name: "Anna" },
      { id: "B", name: "Bert" },
    ] as never);
    const block = await lockedGamesTouchedBlock("t1", 3, rows, { updates: [], deletions: ["r1"], additions: [] });
    expect(playerFindMany).toHaveBeenCalledWith({
      where: { id: { in: ["A", "B"] }, tournamentId: "t1" },
      select: { id: true, name: true },
    });
    expect(block).toEqual({
      code: "PAIRING_HAS_RESULT",
      error: { ns: "tournamentApi", key: "pairingHasResult", params: { games: "Anna – Bert" } },
      params: { roundNumber: 3, games: "Anna – Bert" },
      workaroundParams: { enterResults: { roundNumber: 3 } },
    });
  });

  test("a player not found is named ?", async () => {
    playerFindMany.mockResolvedValue([{ id: "A", name: "Anna" }] as never);
    const block = await lockedGamesTouchedBlock("t1", 1, rows, {
      updates: [{ pairingId: "r1", whitePlayerId: "B", blackPlayerId: "A" }],
      deletions: [],
      additions: [],
    });
    expect(block?.params).toEqual({ roundNumber: 1, games: "Anna – ?" });
  });
});

describe("loadChainHeadRows", () => {
  test("no parent round: null, nothing read", async () => {
    expect(await loadChainHeadRows("t1", null)).toBeNull();
    expect(roundFindUnique).not.toHaveBeenCalled();
  });

  test("walks koParentRoundNumber up to the classical round", async () => {
    const headRows = [{ id: "h1", boardNumber: 1, whitePlayerId: "A", blackPlayerId: "B", koBracketSlot: 1 }];
    roundFindUnique
      .mockResolvedValueOnce({ koParentRoundNumber: 2, pairings: [] } as never)
      .mockResolvedValueOnce({ koParentRoundNumber: null, pairings: headRows } as never);
    expect(await loadChainHeadRows("t1", 3)).toBe(headRows);
    expect(roundFindUnique.mock.calls.map(([args]) => args)).toEqual([
      { where: { tournamentId_roundNumber: { tournamentId: "t1", roundNumber: 3 } }, include: { pairings: true } },
      { where: { tournamentId_roundNumber: { tournamentId: "t1", roundNumber: 2 } }, include: { pairings: true } },
    ]);
  });

  test("a missing round in the chain: null", async () => {
    roundFindUnique.mockResolvedValueOnce(null as never);
    expect(await loadChainHeadRows("t1", 2)).toBeNull();
  });

  test("stops after eight rounds", async () => {
    roundFindUnique.mockResolvedValue({ koParentRoundNumber: 1, pairings: [] } as never);
    expect(await loadChainHeadRows("t1", 1)).toEqual([]);
    expect(roundFindUnique).toHaveBeenCalledTimes(8);
  });
});

describe("wamCrossGroupBlock", () => {
  test("byes only: null, nothing read", async () => {
    expect(await wamCrossGroupBlock("t1", [{ whitePlayerId: "A", blackPlayerId: null }])).toBeNull();
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("games inside a group: null", async () => {
    playerFindMany.mockResolvedValue([
      { id: "A", name: "Anna", group: "1" },
      { id: "B", name: "Bert", group: "1" },
    ] as never);
    expect(await wamCrossGroupBlock("t1", [{ whitePlayerId: "A", blackPlayerId: "B" }])).toBeNull();
  });

  test("games across groups (or with a player without one): WAM_CROSS_GROUP_GAME naming them", async () => {
    playerFindMany.mockResolvedValue([
      { id: "A", name: "Anna", group: "1" },
      { id: "B", name: "Bert", group: "2" },
      { id: "C", name: "Carl", group: null },
      { id: "D", name: "Dora", group: "1" },
    ] as never);
    const block = await wamCrossGroupBlock("t1", [
      { whitePlayerId: "A", blackPlayerId: "B" },
      { whitePlayerId: "C", blackPlayerId: "D" },
      { whitePlayerId: "A", blackPlayerId: "D" },
    ]);
    expect(playerFindMany).toHaveBeenCalledWith({
      where: { id: { in: ["A", "B", "C", "D"] }, tournamentId: "t1" },
      select: { id: true, name: true, group: true },
    });
    expect(block).toEqual({
      code: "WAM_CROSS_GROUP_GAME",
      error: { ns: "tournamentApi", key: "wamCrossGroupGame" },
      params: { count: 2, names: "Anna – Bert, Carl – Dora" },
    });
  });
});

describe("loadRoundWithPairings", () => {
  test("reads the round by number with its pairings on board order", async () => {
    roundFindUnique.mockResolvedValue({ id: "r" } as never);
    expect(await loadRoundWithPairings("t1", 4)).toEqual({ id: "r" });
    const args = roundFindUnique.mock.calls[0][0] as { where: unknown; include: { pairings: { orderBy: unknown } } };
    expect(args.where).toEqual({ tournamentId_roundNumber: { tournamentId: "t1", roundNumber: 4 } });
    expect(args.include.pairings.orderBy).toEqual([{ boardNumber: "asc" }, { koMatchNumber: "asc" }]);
  });

  test("the include: both players, the matched broadcast game and the online game of each game, no team matches", async () => {
    roundFindUnique.mockResolvedValue({ id: "r" } as never);
    await loadRoundWithPairings("t1", 4);
    const player = {
      select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
    };
    expect((roundFindUnique.mock.calls[0][0] as { include: unknown }).include).toEqual({
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        include: {
          whitePlayer: player,
          blackPlayer: player,
          broadcastGame: { select: { id: true, status: true } },
          onlineGame: { select: { status: true } },
        },
      },
    });
  });
});
