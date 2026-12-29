import { describe, expect, test } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { applyPairingEdit } from "../manual-edit-apply";

/** A transaction client that records every pairing write in order. */
function recordingTx() {
  const log: [string, unknown][] = [];
  const op = (name: string) => async (args: unknown) => {
    log.push([name, args]);
    return { id: `created-${log.length}` };
  };
  const tx = {
    pairing: { deleteMany: op("deleteMany"), update: op("update"), create: op("create") },
    broadcastGame: { deleteMany: op("broadcastGame.deleteMany") },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, log };
}

const row = (id: string, result = "NOT_PLAYED", koBracketSlot: number | null = null, koMatchNumber: number | null = null) => ({
  id,
  result,
  koBracketSlot,
  koMatchNumber,
});

describe("applyPairingEdit", () => {
  test("delete, then update, then add — in that order", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: ["d1"],
        updates: [{ pairingId: "u1", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 2 }],
        additions: [
          { whitePlayerId: "C", blackPlayerId: "D", boardNumber: 3 },
          { whitePlayerId: "E", blackPlayerId: null, boardNumber: 4 },
        ],
      },
      lockedPairings: [row("d1"), row("u1")],
      koSlots: null,
    });
    expect(log).toEqual([
      ["deleteMany", { where: { id: { in: ["d1"] } } }],
      // The online games cascaded away with their pairings; their mirror rows go too.
      ["broadcastGame.deleteMany", { where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } }],
      ["update", { where: { id: "u1" }, data: { whitePlayerId: "A", blackPlayerId: "B", boardNumber: 2, isManual: true } }],
      [
        "create",
        { data: { whitePlayerId: "C", blackPlayerId: "D", boardNumber: 3, result: "NOT_PLAYED", isManual: true, roundId: "R" } },
      ],
      ["create", { data: { whitePlayerId: "E", blackPlayerId: null, boardNumber: 4, result: "BYE", isManual: true, roundId: "R" } }],
    ]);
  });

  test("no deletions: no deleteMany", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: [], updates: [], additions: [{ whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1 }] },
      lockedPairings: [],
      koSlots: null,
    });
    expect(log.map(([name]) => name)).toEqual(["create"]);
  });

  test.each([
    ["BYE", "B", { result: "NOT_PLAYED" }],
    ["HALF_POINT_BYE", "B", { result: "NOT_PLAYED" }],
    ["BYE", null, {}],
    ["NOT_PLAYED", "B", {}],
    ["DRAW", "B", {}],
  ] as const)("an update of a %s row seating black %s writes %o", async (prev, black, extra) => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: [], updates: [{ pairingId: "u1", whitePlayerId: "A", blackPlayerId: black, boardNumber: 1 }], additions: [] },
      lockedPairings: [row("u1", prev)],
      koSlots: null,
    });
    expect(log).toEqual([
      ["update", { where: { id: "u1" }, data: { whitePlayerId: "A", blackPlayerId: black, boardNumber: 1, isManual: true, ...extra } }],
    ]);
  });

  test("an update of a row not read under the lock counts as NOT_PLAYED", async () => {
    const { tx, log } = recordingTx();
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: { deletions: [], updates: [{ pairingId: "gone", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1 }], additions: [] },
      lockedPairings: [],
      koSlots: null,
    });
    expect((log[0][1] as { data: Record<string, unknown> }).data).not.toHaveProperty("result");
  });

  test("knockout: slots on updates and additions, then the untouched rows whose slot moved", async () => {
    const { tx, log } = recordingTx();
    const koSlots = new Map([
      ["u1", { koBracketSlot: 1, koMatchNumber: 1 }],
      ["new-0", { koBracketSlot: 2, koMatchNumber: 1 }],
      ["keep", { koBracketSlot: 3, koMatchNumber: 1 }],
      ["moved", { koBracketSlot: 4, koMatchNumber: 2 }],
      ["d1", { koBracketSlot: 9, koMatchNumber: 9 }],
    ]);
    await applyPairingEdit(tx, {
      roundId: "R",
      mutation: {
        deletions: ["d1"],
        updates: [{ pairingId: "u1", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1 }],
        additions: [{ whitePlayerId: "C", blackPlayerId: "D", boardNumber: 2 }],
      },
      lockedPairings: [row("d1", "NOT_PLAYED", 9, 1), row("u1", "NOT_PLAYED", 5, 1), row("keep", "NOT_PLAYED", 3, 1), row("moved", "NOT_PLAYED", 4, 1)],
      koSlots,
    });
    expect(log).toEqual([
      ["deleteMany", { where: { id: { in: ["d1"] } } }],
      // The online games cascaded away with their pairings; their mirror rows go too.
      ["broadcastGame.deleteMany", { where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } }],
      [
        "update",
        {
          where: { id: "u1" },
          data: { whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1, isManual: true, koBracketSlot: 1, koMatchNumber: 1 },
        },
      ],
      [
        "create",
        {
          data: {
            whitePlayerId: "C",
            blackPlayerId: "D",
            boardNumber: 2,
            result: "NOT_PLAYED",
            isManual: true,
            roundId: "R",
            koBracketSlot: 2,
            koMatchNumber: 1,
          },
        },
      ],
      // "keep" is where it was; the deleted and the updated rows are not rewritten.
      ["update", { where: { id: "moved" }, data: { koBracketSlot: 4, koMatchNumber: 2 } }],
    ]);
  });
});
