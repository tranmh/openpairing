import { describe, it, expect, vi, beforeEach } from "vitest";
import { stampChess960Positions } from "../stamp";

function makeTx({
  pairings = [],
  boardPairings = [],
}: {
  pairings?: Array<{ id: string; blackPlayerId: string | null }>;
  boardPairings?: Array<{ id: string; blackPlayerId: string | null }>;
} = {}) {
  return {
    tournament: { update: vi.fn() },
    round: { updateMany: vi.fn() },
    pairing: {
      findMany: vi.fn().mockResolvedValue(pairings),
      update: vi.fn(),
    },
    boardPairing: {
      findMany: vi.fn().mockResolvedValue(boardPairings),
      update: vi.fn(),
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = any;

const TOURNAMENT_ID = "t1";

describe("stampChess960Positions", () => {
  let tx: ReturnType<typeof makeTx>;

  beforeEach(() => {
    tx = makeTx();
  });

  it("is a no-op when chess960 is disabled", async () => {
    await stampChess960Positions(
      tx as AnyTx,
      { id: TOURNAMENT_ID, chess960: false, chess960Mode: "ROUND", chess960Sp: null },
      ["r1"],
    );
    expect(tx.tournament.update).not.toHaveBeenCalled();
    expect(tx.round.updateMany).not.toHaveBeenCalled();
    expect(tx.pairing.findMany).not.toHaveBeenCalled();
  });

  describe("TOURNAMENT mode", () => {
    it("draws once into Tournament.chess960Sp when still null", async () => {
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: null },
        ["r1", "r2"],
      );
      expect(tx.tournament.update).toHaveBeenCalledTimes(1);
      const call = tx.tournament.update.mock.calls[0][0];
      expect(call.where).toEqual({ id: TOURNAMENT_ID });
      expect(call.data.chess960Sp).toBeGreaterThanOrEqual(0);
      expect(call.data.chess960Sp).toBeLessThanOrEqual(959);
      expect(tx.round.updateMany).not.toHaveBeenCalled();
    });

    it("never overwrites an already-drawn tournament SP", async () => {
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 },
        ["r1"],
      );
      expect(tx.tournament.update).not.toHaveBeenCalled();
    });
  });

  describe("ROUND mode", () => {
    it("stamps each undrawn round with its own SP (fill-nulls only)", async () => {
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "ROUND", chess960Sp: null },
        ["r1", "r2", "r3"],
      );
      expect(tx.round.updateMany).toHaveBeenCalledTimes(3);
      const wheres = tx.round.updateMany.mock.calls.map((c) => c[0].where);
      expect(wheres.map((w) => w.id).sort()).toEqual(["r1", "r2", "r3"]);
      for (const call of tx.round.updateMany.mock.calls) {
        // null guard makes re-stamping (e.g. on regenerate) a no-op
        expect(call[0].where.chess960Sp).toBeNull();
        expect(call[0].data.chess960Sp).toBeGreaterThanOrEqual(0);
        expect(call[0].data.chess960Sp).toBeLessThanOrEqual(959);
      }
      expect(tx.tournament.update).not.toHaveBeenCalled();
    });

    it("does nothing for an empty round list", async () => {
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "ROUND", chess960Sp: null },
        [],
      );
      expect(tx.round.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("GAME mode", () => {
    it("stamps pairings and board pairings, skipping byes", async () => {
      tx = makeTx({
        pairings: [
          { id: "p1", blackPlayerId: "b1" },
          { id: "p2", blackPlayerId: null }, // bye — skip
        ],
        boardPairings: [
          { id: "bp1", blackPlayerId: "b2" },
          { id: "bp2", blackPlayerId: null }, // bye board — skip
        ],
      });
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "GAME", chess960Sp: null },
        ["r1"],
      );
      expect(tx.pairing.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            roundId: { in: ["r1"] },
            // null guard: already-drawn games keep their SP
            chess960Sp: null,
          }),
        }),
      );
      expect(tx.pairing.update).toHaveBeenCalledTimes(1);
      expect(tx.pairing.update.mock.calls[0][0].where).toEqual({ id: "p1" });
      expect(tx.boardPairing.update).toHaveBeenCalledTimes(1);
      expect(tx.boardPairing.update.mock.calls[0][0].where).toEqual({ id: "bp1" });
      expect(tx.round.updateMany).not.toHaveBeenCalled();
      expect(tx.tournament.update).not.toHaveBeenCalled();
    });

    it("does nothing for an empty round list (skips even the lookups)", async () => {
      await stampChess960Positions(
        tx as AnyTx,
        { id: TOURNAMENT_ID, chess960: true, chess960Mode: "GAME", chess960Sp: null },
        [],
      );
      expect(tx.pairing.findMany).not.toHaveBeenCalled();
      expect(tx.boardPairing.findMany).not.toHaveBeenCalled();
      expect(tx.pairing.update).not.toHaveBeenCalled();
      expect(tx.boardPairing.update).not.toHaveBeenCalled();
    });
  });
});
