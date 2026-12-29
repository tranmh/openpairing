/**
 * Arbiter cases: "pair the rest automatically" (Swiss). The arbiter pairs a
 * few boards by hand, the engine pairs everybody else. Rules from
 * keep-paired.ts: full boards and requested-bye rows are kept, the rest goes
 * to the engine; a board with an entered result refuses; fewer than two
 * players left refuses. Board order: leading score desc, best starting rank,
 * then engine bye, kept requested byes, new requested byes.
 */
import { describe, expect, it } from "vitest";
import { assembleKeepPairedBoards, isEnteredGameResult, selectKeepPaired, type KeepPairedRow } from "../keep-paired";

const row = (id: string, white: string, black: string | null, result = black ? "NOT_PLAYED" : "BYE"): KeepPairedRow => ({
  id,
  whitePlayerId: white,
  blackPlayerId: black,
  result,
});

describe("isEnteredGameResult", () => {
  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"])(
    "%s is an entered game result",
    (r) => expect(isEnteredGameResult(r)).toBe(true),
  );
  it.each(["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])("%s is not", (r) =>
    expect(isEnteredGameResult(r)).toBe(false),
  );
});

describe("selectKeepPaired", () => {
  it("a manual round where every player sits alone: nothing kept, everybody to the engine", () => {
    const sel = selectKeepPaired({
      pairings: [row("r1", "A", null), row("r2", "B", null), row("r3", "C", null), row("r4", "D", null)],
      activePlayerIds: ["A", "B", "C", "D"],
      excludedPlayerIds: new Set(),
    });
    expect(sel).toEqual({
      ok: true,
      keptRows: [],
      removedRowIds: ["r1", "r2", "r3", "r4"],
      heldPlayerIds: new Set(),
      toPairPlayerIds: ["A", "B", "C", "D"],
      requestedByePlayerIds: [],
    });
  });

  it("one board paired by hand is held; the other four go to the engine in starting-rank order", () => {
    const sel = selectKeepPaired({
      pairings: [row("g", "C", "A"), row("b", "B", null), row("d", "D", null), row("e", "E", null), row("f", "F", null)],
      activePlayerIds: ["A", "B", "C", "D", "E", "F"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["B", "D", "E", "F"]);
    expect(sel.ok && [...sel.heldPlayerIds].sort()).toEqual(["A", "C"]);
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["g"]);
  });

  it("a board with an entered result refuses the whole request, naming it", () => {
    expect(
      selectKeepPaired({
        pairings: [row("g1", "A", "B"), row("g2", "C", "D", "DRAW"), row("x", "E", null), row("y", "F", null)],
        activePlayerIds: ["A", "B", "C", "D", "E", "F"],
        excludedPlayerIds: new Set(),
      }),
    ).toEqual({ ok: false, reason: "RESULT_ENTERED", pairingId: "g2" });
  });

  it("a double forfeit on a hand-paired board is an entered result too", () => {
    expect(
      selectKeepPaired({
        pairings: [row("g", "A", "B", "DOUBLE_FORFEIT"), row("x", "C", null), row("y", "D", null)],
        activePlayerIds: ["A", "B", "C", "D"],
        excludedPlayerIds: new Set(),
      }),
    ).toMatchObject({ ok: false, reason: "RESULT_ENTERED" });
  });

  it("a full board still carrying the manual round's placeholder bye result is kept, not refused", () => {
    const sel = selectKeepPaired({
      pairings: [row("g", "A", "B", "BYE"), row("x", "C", null), row("y", "D", null)],
      activePlayerIds: ["A", "B", "C", "D"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["g"]);
  });

  it("a bye row with a real bye result (player alone) is not 'entered' and goes back to the engine", () => {
    const sel = selectKeepPaired({
      pairings: [row("a", "A", null, "BYE"), row("b", "B", null, "BYE")],
      activePlayerIds: ["A", "B"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["A", "B"]);
  });

  it("only one player left to pair: TOO_FEW_TO_PAIR with the count", () => {
    expect(
      selectKeepPaired({
        pairings: [row("g", "A", "B"), row("c", "C", null)],
        activePlayerIds: ["A", "B", "C"],
        excludedPlayerIds: new Set(),
      }),
    ).toEqual({ ok: false, reason: "TOO_FEW_TO_PAIR", unpairedCount: 1 });
  });

  it("everybody paired by hand already: nobody left, TOO_FEW_TO_PAIR 0", () => {
    expect(
      selectKeepPaired({
        pairings: [row("g1", "A", "B"), row("g2", "C", "D")],
        activePlayerIds: ["A", "B", "C", "D"],
        excludedPlayerIds: new Set(),
      }),
    ).toEqual({ ok: false, reason: "TOO_FEW_TO_PAIR", unpairedCount: 0 });
  });

  it("a requested bye on its own row is kept and the player is not paired", () => {
    const sel = selectKeepPaired({
      pairings: [row("rb", "A", null, "HALF_POINT_BYE"), row("b", "B", null), row("c", "C", null)],
      activePlayerIds: ["A", "B", "C"],
      excludedPlayerIds: new Set(["A"]),
    });
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["rb"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["B", "C"]);
    expect(sel.ok && sel.requestedByePlayerIds).toEqual([]);
  });

  it("a requested bye without a row (added after the round was made) gets a new requested-bye row", () => {
    const sel = selectKeepPaired({
      pairings: [row("b", "B", null), row("c", "C", null)],
      activePlayerIds: ["A", "B", "C"],
      excludedPlayerIds: new Set(["A"]),
    });
    expect(sel.ok && sel.requestedByePlayerIds).toEqual(["A"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["B", "C"]);
  });

  it("a player with a requested bye whom the arbiter still paired by hand plays: no extra bye row", () => {
    const sel = selectKeepPaired({
      pairings: [row("g", "A", "B"), row("c", "C", null), row("d", "D", null)],
      activePlayerIds: ["A", "B", "C", "D"],
      excludedPlayerIds: new Set(["A"]),
    });
    expect(sel.ok && sel.requestedByePlayerIds).toEqual([]);
  });

  it("a player on a full board and (inconsistently) on a bye row: the stray bye row is dropped", () => {
    const sel = selectKeepPaired({
      pairings: [row("stray", "A", null), row("g", "A", "B"), row("c", "C", null), row("d", "D", null)],
      activePlayerIds: ["A", "B", "C", "D"],
      excludedPlayerIds: new Set(["A"]),
    });
    // Every lone row not a requested bye is dropped (the engine re-seats C and D).
    expect(sel.ok && sel.removedRowIds).toEqual(["stray", "c", "d"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["C", "D"]);
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["g"]);
  });

  it("a withdrawn player still sitting alone on a row is removed and never paired", () => {
    const sel = selectKeepPaired({
      pairings: [row("w", "W", null), row("b", "B", null), row("c", "C", null)],
      activePlayerIds: ["B", "C"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.removedRowIds).toEqual(["w", "b", "c"]);
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["B", "C"]);
  });

  it("a late entrant missing from the round is paired by the engine", () => {
    const sel = selectKeepPaired({
      pairings: [row("b", "B", null)],
      activePlayerIds: ["B", "LATE"],
      excludedPlayerIds: new Set(),
    });
    expect(sel.ok && sel.toPairPlayerIds).toEqual(["B", "LATE"]);
  });

  it("kept rows come back in their original board order", () => {
    const sel = selectKeepPaired({
      pairings: [row("rb", "X", null, "HALF_POINT_BYE"), row("g", "A", "B"), row("c", "C", null), row("d", "D", null)],
      activePlayerIds: ["A", "B", "C", "D", "X"],
      excludedPlayerIds: new Set(["X"]),
    });
    expect(sel.ok && sel.keptRows.map((r) => r.id)).toEqual(["rb", "g"]);
  });
});

describe("assembleKeepPairedBoards — board order", () => {
  const score: Record<string, number> = { A: 2, B: 2, C: 1.5, D: 1, E: 1, F: 0, G: 0.5 };
  const rank: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7 };

  it("kept and engine games are mixed by leading score, then best starting rank; byes after", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k", "D", "E"), row("rb", "G", null, "HALF_POINT_BYE")],
      enginePairings: [
        { white: "C", black: "F" },
        { white: "B", black: "A" },
      ],
      engineByes: [{ player: "X" }],
      requestedByePlayerIds: ["Y"],
      scoreOf: (id) => score[id] ?? 0,
      rankOf: (id) => rank[id] ?? 99,
    });
    expect(boards).toEqual([
      { kind: "game", white: "B", black: "A", boardNumber: 1 },
      { kind: "game", white: "C", black: "F", boardNumber: 2 },
      { kind: "kept", pairingId: "k", boardNumber: 3 },
      { kind: "bye", playerId: "X", boardNumber: 4 },
      { kind: "kept", pairingId: "rb", boardNumber: 5 },
      { kind: "requestedBye", playerId: "Y", boardNumber: 6 },
    ]);
  });

  it("equal leading score: the board with the better starting rank goes first", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k", "E", "F")],
      enginePairings: [{ white: "D", black: "G" }],
      engineByes: [],
      requestedByePlayerIds: [],
      scoreOf: () => 0,
      rankOf: (id) => rank[id],
    });
    expect(boards.map((b) => b.kind)).toEqual(["game", "kept"]);
  });

  it("round 1 (all on 0, equal ranks): the order of kept-then-engine is kept (stable)", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k", "P", "Q")],
      enginePairings: [{ white: "R", black: "S" }],
      engineByes: [],
      requestedByePlayerIds: [],
      scoreOf: () => 0,
      rankOf: () => 1,
    });
    expect(boards.map((b) => b.kind)).toEqual(["kept", "game"]);
  });

  it("boards are numbered 1..n without gaps", () => {
    const boards = assembleKeepPairedBoards({
      keptRows: [row("k1", "A", "B"), row("k2", "C", "D"), row("rb", "E", null, "ZERO_POINT_BYE")],
      enginePairings: [{ white: "F", black: "G" }],
      engineByes: [{ player: "H" }],
      requestedByePlayerIds: ["I", "J"],
      scoreOf: () => 0,
      rankOf: (id) => id.charCodeAt(0),
    });
    expect(boards.map((b) => b.boardNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("nothing at all: no boards", () => {
    expect(
      assembleKeepPairedBoards({
        keptRows: [],
        enginePairings: [],
        engineByes: [],
        requestedByePlayerIds: [],
        scoreOf: () => 0,
        rankOf: () => 0,
      }),
    ).toEqual([]);
  });
});
