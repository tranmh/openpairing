import { describe, it, expect } from "vitest";
import {
  assembleKeepPairedBoards,
  isEnteredGameResult,
  selectKeepPaired,
  type KeepPairedRow,
} from "../keep-paired";

/**
 * "Pair the rest automatically" (Swiss): the arbiter pairs a few boards by
 * hand, then the engine pairs everyone else. `selectKeepPaired` decides which
 * rows of the PAIRED round survive and which players go to the engine;
 * `assembleKeepPairedBoards` renumbers kept + engine boards with the standard
 * display order.
 */

const row = (
  id: string,
  white: string,
  black: string | null,
  result = black ? "NOT_PLAYED" : "BYE",
): KeepPairedRow => ({ id, whitePlayerId: white, blackPlayerId: black, result });

const ACTIVE = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

describe("isEnteredGameResult", () => {
  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"])(
    "%s is an entered game result",
    (r) => expect(isEnteredGameResult(r)).toBe(true),
  );
  it.each(["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])(
    "%s is not an entered game result",
    (r) => expect(isEnteredGameResult(r)).toBe(false),
  );
});

describe("selectKeepPaired", () => {
  it("keeps the two hand-paired boards and sends every other player to the engine", () => {
    const sel = selectKeepPaired({
      pairings: [
        row("r1", "p1", "p2"),
        row("r3", "p3", "p4"),
        row("r5", "p5", null),
        row("r6", "p6", null),
        row("r7", "p7", null),
        row("r8", "p8", null),
      ],
      activePlayerIds: ACTIVE,
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok).toBe(true);
    if (!sel.ok) return;
    expect(sel.keptRows.map((r) => r.id)).toEqual(["r1", "r3"]);
    expect(sel.removedRowIds).toEqual(["r5", "r6", "r7", "r8"]);
    expect([...sel.heldPlayerIds].sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(sel.toPairPlayerIds).toEqual(["p5", "p6", "p7", "p8"]);
    expect(sel.requestedByePlayerIds).toEqual([]);
  });

  it("returns the players to pair in starting-rank order, not row order", () => {
    const sel = selectKeepPaired({
      pairings: [row("a", "p8", null), row("b", "p1", "p2"), row("c", "p5", null), row("d", "p3", null)],
      activePlayerIds: ["p1", "p2", "p3", "p5", "p8"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["p3", "p5", "p8"]);
  });

  it("keeps the requested-bye rows of excluded players and never pairs them", () => {
    const sel = selectKeepPaired({
      pairings: [
        row("r1", "p1", "p2"),
        row("r3", "p3", null),
        row("r4", "p4", null),
        row("r5", "p5", null),
        row("x6", "p6", null, "HALF_POINT_BYE"),
      ],
      activePlayerIds: ["p1", "p2", "p3", "p4", "p5", "p6"],
      excludedPlayerIds: new Set(["p6"]),
    });
    expect(sel.ok).toBe(true);
    if (!sel.ok) return;
    expect(sel.keptRows.map((r) => r.id)).toEqual(["r1", "x6"]);
    expect(sel.removedRowIds).toEqual(["r3", "r4", "r5"]);
    expect(sel.toPairPlayerIds).toEqual(["p3", "p4", "p5"]);
    expect(sel.heldPlayerIds.has("p6")).toBe(true);
    expect(sel.requestedByePlayerIds).toEqual([]);
  });

  it("an excluded player with no row at all gets a new requested bye", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2"), row("r3", "p3", null), row("r4", "p4", null)],
      activePlayerIds: ["p1", "p2", "p3", "p4", "p5"],
      excludedPlayerIds: new Set(["p5"]),
    });
    expect(sel.ok && sel.requestedByePlayerIds).toEqual(["p5"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["p3", "p4"]);
  });

  it("an excluded player the arbiter seated on a full board stays on that board", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p6"), row("r3", "p3", null), row("r4", "p4", null)],
      activePlayerIds: ["p1", "p3", "p4", "p6"],
      excludedPlayerIds: new Set(["p6"]),
    });
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["r1"]);
    expect(sel.ok && sel.requestedByePlayerIds).toEqual([]);
  });

  it("active players missing from the round entirely are paired too", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2"), row("r3", "p3", null)],
      activePlayerIds: ["p1", "p2", "p3", "p4"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["p3", "p4"]);
  });

  it("a withdrawn player's single-seat row is removed and the player is not paired", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2"), row("r3", "p3", null), row("r4", "p4", null), row("w9", "p9", null)],
      activePlayerIds: ["p1", "p2", "p3", "p4"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.removedRowIds).toEqual(["r3", "r4", "w9"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["p3", "p4"]);
  });

  it("a hand-paired board whose row still carries the placeholder bye result is kept (not a result)", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2", "BYE"), row("r3", "p3", null), row("r4", "p4", null)],
      activePlayerIds: ["p1", "p2", "p3", "p4"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["r1"]);
  });

  it("refuses when a game result was entered on any full board", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2", "DRAW"), row("r3", "p3", null), row("r4", "p4", null)],
      activePlayerIds: ["p1", "p2", "p3", "p4"],
      excludedPlayerIds: new Set(),
    });
    expect(sel).toEqual({ ok: false, reason: "RESULT_ENTERED", pairingId: "r1" });
  });

  it("bye results on single-seat rows never block", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", null, "ZERO_POINT_BYE"), row("r2", "p2", null, "HALF_POINT_BYE")],
      activePlayerIds: ["p1", "p2"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok).toBe(true);
  });

  it("refuses when every player already sits on a full board", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2"), row("r3", "p3", "p4")],
      activePlayerIds: ["p1", "p2", "p3", "p4"],
      excludedPlayerIds: new Set(),
    });
    expect(sel).toEqual({ ok: false, reason: "TOO_FEW_TO_PAIR", unpairedCount: 0 });
  });

  it("refuses with a single unpaired player (nothing for the engine to pair)", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "p1", "p2"), row("r3", "p3", null)],
      activePlayerIds: ["p1", "p2", "p3"],
      excludedPlayerIds: new Set(),
    });
    expect(sel).toEqual({ ok: false, reason: "TOO_FEW_TO_PAIR", unpairedCount: 1 });
  });
});

describe("assembleKeepPairedBoards", () => {
  const scores: Record<string, number> = { p1: 1, p2: 1, p3: 2, p4: 2, p5: 0, p6: 0, p7: 3, p8: 0 };
  const rank = (id: string) => Number(id.slice(1));
  const opts = {
    scoreOf: (id: string) => scores[id] ?? 0,
    rankOf: rank,
  };

  it("orders kept and engine games together by leading score, then byes, then requested byes", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k1", "p1", "p2"), row("kx", "p9", null, "HALF_POINT_BYE")],
      enginePairings: [
        { white: "p5", black: "p6" },
        { white: "p7", black: "p3" },
      ],
      engineByes: [{ player: "p8" }],
      requestedByePlayerIds: ["p10"],
      ...opts,
    });
    expect(boards).toEqual([
      { kind: "game", white: "p7", black: "p3", boardNumber: 1 },
      { kind: "kept", pairingId: "k1", boardNumber: 2 },
      { kind: "game", white: "p5", black: "p6", boardNumber: 3 },
      { kind: "bye", playerId: "p8", boardNumber: 4 },
      { kind: "kept", pairingId: "kx", boardNumber: 5 },
      { kind: "requestedBye", playerId: "p10", boardNumber: 6 },
    ]);
  });

  it("equal leading score falls back to the better starting rank", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k", "p6", "p5")],
      enginePairings: [{ white: "p8", black: "p2" }],
      engineByes: [],
      requestedByePlayerIds: [],
      scoreOf: () => 0,
      rankOf: rank,
    });
    expect(boards.map((b) => b.boardNumber)).toEqual([1, 2]);
    expect(boards[0]).toMatchObject({ kind: "game", white: "p8", black: "p2" });
    expect(boards[1]).toMatchObject({ kind: "kept", pairingId: "k" });
  });
});
