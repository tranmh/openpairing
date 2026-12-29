/**
 * Arbiter cases: the rows the pairing editor's save writes. The editor shows
 * a game whose black player was removed as a bye (pairing-editor-logic
 * `removePlayer` sets result BYE locally); the server must store the same, or
 * the player gets 0 instead of the bye point and the round never completes
 * (a NOT_PLAYED row keeps it open: results/round-status.ts).
 */
import { describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { applyPairingEdit } from "../manual-edit-apply";
import { individualRoundStatusAfterEntry } from "@/lib/results/round-status";

function recordingTx() {
  const log: [string, Record<string, unknown>][] = [];
  const op = (name: string) => async (args: Record<string, unknown>) => {
    log.push([name, args]);
    return {};
  };
  const tx = {
    pairing: { deleteMany: op("deleteMany"), update: op("update"), create: op("create") },
    broadcastGame: { deleteMany: op("broadcastGame.deleteMany") },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, log };
}

const locked = (id: string, result = "NOT_PLAYED", koBracketSlot: number | null = null, koMatchNumber: number | null = null) => ({
  id,
  result,
  koBracketSlot,
  koMatchNumber,
});

describe("applyPairingEdit — a game turned into a bye", () => {
  it("removing the black player of an unplayed game stores the row as a BYE (regression)", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "g", whitePlayerId: "A", blackPlayerId: null, boardNumber: 3 }],
        additions: [],
      },
      lockedPairings: [locked("g")],
      koSlots: null,
    });
    expect(log).toEqual([
      [
        "update",
        {
          where: { id: "g" },
          data: { whitePlayerId: "A", blackPlayerId: null, boardNumber: 3, isManual: true, result: "BYE" },
        },
      ],
    ]);
  });

  it("the round with that bye then completes once the other games have results", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "g2", whitePlayerId: "C", blackPlayerId: null, boardNumber: 2 }],
        additions: [],
      },
      lockedPairings: [locked("g1", "WHITE_WIN"), locked("g2")],
      koSlots: null,
    });
    const written = (log[0][1].data as { result?: string }).result ?? "NOT_PLAYED";
    const rows = [
      { result: "WHITE_WIN", koBracketSlot: null, boardNumber: 1, whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: null },
      { result: written, koBracketSlot: null, boardNumber: 2, whitePlayerId: "C", blackPlayerId: null, koMatchNumber: null },
    ] as Parameters<typeof individualRoundStatusAfterEntry>[2];
    expect(
      individualRoundStatusAfterEntry(
        { status: "IN_PROGRESS", koTiebreakStage: null, koBracketType: null } as Parameters<typeof individualRoundStatusAfterEntry>[0],
        { type: "SWISS", koGamesPerMatch: null },
        rows,
      ),
    ).toBe("COMPLETED");
  });

  it("the white player taken off (black moves to white, alone) is a bye as well", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "g", whitePlayerId: "B", blackPlayerId: null, boardNumber: 1 }],
        additions: [],
      },
      lockedPairings: [locked("g")],
      koSlots: null,
    });
    expect((log[0][1].data as { result?: string }).result).toBe("BYE");
  });

  it.each(["HALF_POINT_BYE", "ZERO_POINT_BYE", "BYE"])("a requested bye row (%s) only moved to another board keeps its result", async (prev) => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "b", whitePlayerId: "A", blackPlayerId: null, boardNumber: 9 }],
        additions: [],
      },
      lockedPairings: [locked("b", prev)],
      koSlots: null,
    });
    expect(log[0][1].data).not.toHaveProperty("result");
  });

  it("a bye row that gets an opponent becomes an unplayed game", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "b", whitePlayerId: "A", blackPlayerId: "Z", boardNumber: 4 }],
        additions: [],
      },
      lockedPairings: [locked("b", "HALF_POINT_BYE")],
      koSlots: null,
    });
    expect((log[0][1].data as { result?: string }).result).toBe("NOT_PLAYED");
  });

  it("an update of a row not read under the lock (vanished) is treated as unplayed: a bye then is a BYE", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "x", whitePlayerId: "A", blackPlayerId: null, boardNumber: 1 }],
        additions: [],
      },
      lockedPairings: [],
      koSlots: null,
    });
    expect((log[0][1].data as { result?: string }).result).toBe("BYE");
  });

  it("a board-only move of a played game writes no result", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [{ pairingId: "g", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 7 }],
        additions: [],
      },
      lockedPairings: [locked("g", "DRAW")],
      koSlots: null,
    });
    expect(log[0][1].data).toEqual({ whitePlayerId: "A", blackPlayerId: "B", boardNumber: 7, isManual: true });
  });
});

describe("applyPairingEdit — knockout slots", () => {
  it("an untouched row whose slot did not move is not written", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: [], updates: [], additions: [] },
      lockedPairings: [locked("k1", "NOT_PLAYED", 1, 1)],
      koSlots: new Map([["k1", { koBracketSlot: 1, koMatchNumber: 1 }]]),
    });
    expect(log).toEqual([]);
  });

  it("an untouched row moved to another slot / game number is re-slotted", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: [], updates: [], additions: [] },
      lockedPairings: [locked("k1", "NOT_PLAYED", 2, 1), locked("k2", "NOT_PLAYED", 1, 2)],
      koSlots: new Map([
        ["k1", { koBracketSlot: 1, koMatchNumber: 1 }],
        ["k2", { koBracketSlot: 1, koMatchNumber: 1 }],
      ]),
    });
    expect(log).toEqual([
      ["update", { where: { id: "k1" }, data: { koBracketSlot: 1, koMatchNumber: 1 } }],
      ["update", { where: { id: "k2" }, data: { koBracketSlot: 1, koMatchNumber: 1 } }],
    ]);
  });

  it("a deleted row is never re-slotted afterwards", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: ["k1"], updates: [], additions: [] },
      lockedPairings: [locked("k1", "NOT_PLAYED", 2, 1)],
      koSlots: new Map([["k1", { koBracketSlot: 1, koMatchNumber: 1 }]]),
    });
    expect(log.map(([n]) => n)).toEqual(["deleteMany", "broadcastGame.deleteMany"]);
  });

  it("an addition takes the slot computed for its new-i key", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: [],
        updates: [],
        additions: [
          { whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1 },
          { whitePlayerId: "C", blackPlayerId: null, boardNumber: 2 },
        ],
      },
      lockedPairings: [],
      koSlots: new Map([
        ["new-0", { koBracketSlot: 1, koMatchNumber: 1 }],
        ["new-1", { koBracketSlot: 2, koMatchNumber: 1 }],
      ]),
    });
    expect(log.map(([, a]) => (a.data as { koBracketSlot: number; result: string })).map((d) => [d.koBracketSlot, d.result])).toEqual([
      [1, "NOT_PLAYED"],
      [2, "BYE"],
    ]);
  });
});
