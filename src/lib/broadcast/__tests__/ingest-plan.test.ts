import { describe, expect, it } from "vitest";
import { planGameWrites, type ExistingGameRow } from "../ingest";
import type { MatchResult, ParsedGame } from "../types";

function makeGame(partial: Partial<ParsedGame>): ParsedGame {
  return {
    tags: {},
    venueBoard: null,
    whiteName: "Anderson, Paul",
    blackName: "Bergmann, Klara",
    resultTag: null,
    sanMoves: ["e4"],
    moveCount: 1,
    startFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    currentFen: "fen-after-e4",
    chess960Sp: 518,
    whiteClockSec: 5400,
    blackClockSec: 5400,
    pgn: '[White "Anderson, Paul"]\n[Black "Bergmann, Klara"]\n[Result "*"]\n\n1. e4 *',
    error: null,
    ...partial,
  };
}

function matched(game: ParsedGame, pairingId: string, warnings: string[] = []): MatchResult {
  return { game, status: "MATCHED", pairingId, via: "board", reason: null, warnings };
}

function unmatchedResult(game: ParsedGame): MatchResult {
  return { game, status: "UNMATCHED", pairingId: null, via: null, reason: "no-candidate", warnings: [] };
}

function existingRow(partial: Partial<ExistingGameRow> & { id: string }): ExistingGameRow {
  const game = makeGame({});
  return {
    roundId: "r1",
    status: "LIVE",
    pairingId: null,
    boardPairingId: null,
    venueBoard: null,
    pgn: game.pgn,
    currentFen: game.currentFen,
    moveCount: game.moveCount,
    resultTag: null,
    whiteClockSec: game.whiteClockSec,
    blackClockSec: game.blackClockSec,
    lastError: null,
    ...partial,
  };
}

describe("planGameWrites", () => {
  it("creates a LIVE row for a new matched game", () => {
    const plan = planGameWrites("r1", [matched(makeGame({}), "p1")], [], "pairing");
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].data).toMatchObject({ status: "LIVE", pairingId: "p1", boardPairingId: null });
  });

  it("uses boardPairingId for team rounds", () => {
    const plan = planGameWrites("r1", [matched(makeGame({}), "bp1")], [], "boardPairing");
    expect(plan.creates[0].data).toMatchObject({ pairingId: null, boardPairingId: "bp1" });
  });

  it("creates FINISHED when the result tag is set", () => {
    const plan = planGameWrites("r1", [matched(makeGame({ resultTag: "1-0" }), "p1")], [], "pairing");
    expect(plan.creates[0].data.status).toBe("FINISHED");
  });

  it("creates UNMATCHED with the reason in lastError", () => {
    const plan = planGameWrites("r1", [unmatchedResult(makeGame({}))], [], "pairing");
    expect(plan.creates[0].data.status).toBe("UNMATCHED");
    expect(plan.creates[0].data.lastError).toContain("no-candidate");
  });

  it("updates a linked row when the game changed, with moveCountChanged", () => {
    const row = existingRow({ id: "g1", pairingId: "p1" });
    const next = makeGame({ sanMoves: ["e4", "e5"], moveCount: 2, currentFen: "fen-2" });
    const plan = planGameWrites("r1", [matched(next, "p1")], [row], "pairing");
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]).toMatchObject({ id: "g1", moveCountChanged: true });
  });

  it("leaves an identical game unchanged and accounts for the row", () => {
    const row = existingRow({ id: "g1", pairingId: "p1" });
    const plan = planGameWrites("r1", [matched(makeGame({}), "p1")], [row], "pairing");
    expect(plan.creates).toHaveLength(0);
    expect(plan.updates).toHaveLength(0);
    expect(plan.unchanged).toBe(1);
    expect(plan.usedRowIds.has("g1")).toBe(true);
  });

  it("clock-only updates write", () => {
    const row = existingRow({ id: "g1", pairingId: "p1" });
    const plan = planGameWrites(
      "r1",
      [matched(makeGame({ whiteClockSec: 5340 }), "p1")],
      [row],
      "pairing",
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].moveCountChanged).toBe(false);
  });

  it("never clears an existing link when the matcher says UNMATCHED (manual match wins)", () => {
    const row = existingRow({ id: "g1", pairingId: "p-manual", venueBoard: 7 });
    const next = makeGame({ venueBoard: 7, moveCount: 2, sanMoves: ["e4", "e5"], currentFen: "fen-2" });
    const plan = planGameWrites("r1", [unmatchedResult(next)], [row], "pairing");
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].data.pairingId).toBe("p-manual");
    expect(plan.updates[0].data.status).toBe("LIVE");
  });

  it("never re-links an already-linked row to a different pairing", () => {
    const row = existingRow({ id: "g1", pairingId: "p-manual" });
    const plan = planGameWrites("r1", [matched(makeGame({}), "p-manual2")], [row], "pairing");
    // identity falls back to names → finds g1 → keeps p-manual
    expect(plan.creates).toHaveLength(0);
    const linked = plan.updates[0]?.data.pairingId ?? "p-manual";
    expect(linked).toBe("p-manual");
  });

  it("finds existing rows by venue board and by names", () => {
    const game = makeGame({ venueBoard: 3 });
    const byBoard = existingRow({ id: "g1", venueBoard: 3, status: "UNMATCHED" });
    let plan = planGameWrites("r1", [unmatchedResult(game)], [byBoard], "pairing");
    expect(plan.creates).toHaveLength(0);

    const byNames = existingRow({ id: "g2", status: "UNMATCHED" });
    plan = planGameWrites("r1", [unmatchedResult(makeGame({}))], [byNames], "pairing");
    expect(plan.creates).toHaveLength(0);
  });

  it("demotes a match whose pairing is claimed by another source", () => {
    const plan = planGameWrites(
      "r1",
      [matched(makeGame({}), "p1")],
      [],
      "pairing",
      new Set(["p1"]),
    );
    expect(plan.creates[0].data).toMatchObject({ status: "UNMATCHED", pairingId: null });
    expect(plan.creates[0].data.lastError).toContain("pairing-already-matched");
  });

  it("a previously UNMATCHED row gets linked once the matcher resolves it", () => {
    const row = existingRow({ id: "g1", status: "UNMATCHED", lastError: "unmatched: no-candidate" });
    const plan = planGameWrites("r1", [matched(makeGame({}), "p1")], [row], "pairing");
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].data).toMatchObject({ pairingId: "p1", status: "LIVE", lastError: null });
  });

  it("LIVECHESS may shrink a stored game (takeback overwrites)", () => {
    const row = existingRow({
      id: "g1",
      pairingId: "p1",
      moveCount: 3,
      currentFen: "fen-3",
      pgn: "long pgn 3 moves",
    });
    const takeback = makeGame({
      sanMoves: ["e4", "e5"],
      moveCount: 2,
      currentFen: "fen-2",
      pgn: "shorter pgn 2 moves",
    });
    const plan = planGameWrites("r1", [matched(takeback, "p1")], [row], "pairing", new Set(), true);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].data.moveCount).toBe(2);
    expect(plan.updates[0].moveCountChanged).toBe(true);
  });

  it("non-LIVECHESS sources never shrink a stored game (truncation guard)", () => {
    const row = existingRow({
      id: "g1",
      pairingId: "p1",
      moveCount: 3,
      currentFen: "fen-3",
      pgn: "long pgn 3 moves",
    });
    const shorter = makeGame({
      sanMoves: ["e4", "e5"],
      moveCount: 2,
      currentFen: "fen-2",
      pgn: "shorter pgn 2 moves",
    });
    const plan = planGameWrites("r1", [matched(shorter, "p1")], [row], "pairing"); // allowShrink=false
    expect(plan.updates).toHaveLength(0);
    expect(plan.unchanged).toBe(1);
    expect(plan.usedRowIds.has("g1")).toBe(true); // still accounted for (not deleted on replace)
  });

  it("a longer/equal movetext still updates regardless of allowShrink", () => {
    const row = existingRow({ id: "g1", pairingId: "p1", moveCount: 2, currentFen: "fen-2", pgn: "p2" });
    const longer = makeGame({ sanMoves: ["e4", "e5", "Nf3"], moveCount: 3, currentFen: "fen-3", pgn: "p3" });
    const plan = planGameWrites("r1", [matched(longer, "p1")], [row], "pairing"); // allowShrink=false
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].data.moveCount).toBe(3);
  });

  it("surfaces parse errors and match warnings in lastError", () => {
    const game = makeGame({ error: "illegal move at ply 3: Ke3" });
    const plan = planGameWrites("r1", [matched(game, "p1", ["chess960-sp-mismatch"])], [], "pairing");
    expect(plan.creates[0].data.lastError).toBe("illegal move at ply 3: Ke3; chess960-sp-mismatch");
  });
});
