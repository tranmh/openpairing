/**
 * Arbiter cases: the pairing editor's save rules for an individual round
 * (structural checks, bye ↔ game results, the simulated round, knockout
 * slots, WAM groups). Expected values come from the rules in the module's
 * doc comments and docs/plans/arbiter-flexibility.md, worked by hand.
 */
import { describe, expect, it } from "vitest";
import {
  additionKey,
  additionResult,
  becomesByeResult,
  koSlotsAfterEdit,
  pairingEditStructuralError,
  resetsByeResult,
  simulateEdit,
  wamCrossGroupGames,
  type EditableRow,
  type EditMutation,
} from "../manual-edit";

const NONE: EditMutation = { updates: [], deletions: [], additions: [] };

function game(id: string, board: number, white: string, black: string | null, extra: Partial<EditableRow> = {}): EditableRow {
  return { id, boardNumber: board, whitePlayerId: white, blackPlayerId: black, ...extra };
}

describe("pairingEditStructuralError — the arbiter's edit against the round", () => {
  const round = [
    { id: "p1", whitePlayerId: "A", blackPlayerId: "B" },
    { id: "p2", whitePlayerId: "C", blackPlayerId: "D" },
    { id: "p3", whitePlayerId: "E", blackPlayerId: null },
  ];

  it("an empty edit is accepted", () => {
    expect(pairingEditStructuralError(round, NONE)).toBeNull();
  });

  it("an edit on an empty round (nothing paired yet) that adds two games is accepted", () => {
    expect(
      pairingEditStructuralError([], {
        updates: [],
        deletions: [],
        additions: [
          { whitePlayerId: "A", blackPlayerId: "B" },
          { whitePlayerId: "C", blackPlayerId: null },
        ],
      }),
    ).toBeNull();
  });

  it("deleting a row of another round names that row", () => {
    expect(pairingEditStructuralError(round, { ...NONE, deletions: ["other-round-row"] })).toEqual({
      code: "pairingNotInRound",
      params: { pairingId: "other-round-row" },
    });
  });

  it("updating a row of another round names that row", () => {
    expect(
      pairingEditStructuralError(round, {
        ...NONE,
        updates: [{ pairingId: "ghost", whitePlayerId: "A", blackPlayerId: "B" }],
      }),
    ).toEqual({ code: "pairingNotInRound", params: { pairingId: "ghost" } });
  });

  it("a foreign deletion is reported before a foreign update (historical order)", () => {
    expect(
      pairingEditStructuralError(round, {
        updates: [{ pairingId: "ghost-u", whitePlayerId: "A", blackPlayerId: "B" }],
        deletions: ["ghost-d"],
        additions: [],
      }),
    ).toEqual({ code: "pairingNotInRound", params: { pairingId: "ghost-d" } });
  });

  it("a foreign row is reported even when the edit would also seat a player twice", () => {
    expect(
      pairingEditStructuralError(round, {
        updates: [],
        deletions: ["ghost"],
        additions: [{ whitePlayerId: "A", blackPlayerId: "C" }],
      }),
    ).toEqual({ code: "pairingNotInRound", params: { pairingId: "ghost" } });
  });

  it("adding a game with a player still seated on an untouched board is refused", () => {
    expect(
      pairingEditStructuralError(round, { ...NONE, additions: [{ whitePlayerId: "A", blackPlayerId: "X" }] }),
    ).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("seating the bye player (alone on p3) in a new game while p3 stays is refused", () => {
    expect(
      pairingEditStructuralError(round, { ...NONE, additions: [{ whitePlayerId: "X", blackPlayerId: "E" }] }),
    ).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("moving the bye player into a game after deleting the bye row is accepted", () => {
    expect(
      pairingEditStructuralError(round, {
        updates: [],
        deletions: ["p3"],
        additions: [{ whitePlayerId: "X", blackPlayerId: "E" }],
      }),
    ).toBeNull();
  });

  it("swapping two players between boards (both rows updated) is accepted", () => {
    expect(
      pairingEditStructuralError(round, {
        updates: [
          { pairingId: "p1", whitePlayerId: "A", blackPlayerId: "D" },
          { pairingId: "p2", whitePlayerId: "C", blackPlayerId: "B" },
        ],
        deletions: [],
        additions: [],
      }),
    ).toBeNull();
  });

  it("updating only one side of a swap leaves the player on two boards: refused", () => {
    expect(
      pairingEditStructuralError(round, {
        ...NONE,
        updates: [{ pairingId: "p1", whitePlayerId: "A", blackPlayerId: "D" }],
      }),
    ).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("a player paired against themself is refused", () => {
    expect(
      pairingEditStructuralError(round, {
        ...NONE,
        updates: [{ pairingId: "p1", whitePlayerId: "A", blackPlayerId: "A" }],
      }),
    ).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("two additions with the same bye player are refused", () => {
    expect(
      pairingEditStructuralError([], {
        ...NONE,
        additions: [
          { whitePlayerId: "Z", blackPlayerId: null },
          { whitePlayerId: "Z", blackPlayerId: null },
        ],
      }),
    ).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("several byes (players alone) are not duplicates of each other", () => {
    expect(
      pairingEditStructuralError([], {
        ...NONE,
        additions: [
          { whitePlayerId: "X", blackPlayerId: null },
          { whitePlayerId: "Y", blackPlayerId: null },
          { whitePlayerId: "Z", blackPlayerId: null },
        ],
      }),
    ).toBeNull();
  });

  it("knockout: the same two players on several game rows of one match pass the structural check", () => {
    const ko = [
      { id: "g1", whitePlayerId: "A", blackPlayerId: "B" },
      { id: "g2", whitePlayerId: "B", blackPlayerId: "A" },
    ];
    expect(pairingEditStructuralError(ko, NONE, true)).toBeNull();
    // Outside a knockout round the very same rows are a duplicate.
    expect(pairingEditStructuralError(ko, NONE, false)).toEqual({ code: "duplicatePlayerInRound" });
  });

  it("knockout still refuses a row that is not in the round", () => {
    expect(pairingEditStructuralError(round, { ...NONE, deletions: ["nope"] }, true)).toEqual({
      code: "pairingNotInRound",
      params: { pairingId: "nope" },
    });
  });

  it("a full field of 500 players re-seated in one edit stays accepted (no false duplicate)", () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({
      id: `r${i}`,
      whitePlayerId: `w${i}`,
      blackPlayerId: `b${i}`,
    }));
    // Rotate every black player one board down.
    const updates = rows.map((r, i) => ({
      pairingId: r.id,
      whitePlayerId: r.whitePlayerId,
      blackPlayerId: `b${(i + 1) % 250}`,
    }));
    expect(pairingEditStructuralError(rows, { updates, deletions: [], additions: [] })).toBeNull();
  });
});

describe("bye ↔ game results of an edited row", () => {
  it.each([
    ["BYE", true],
    ["HALF_POINT_BYE", true],
    ["ZERO_POINT_BYE", true],
  ])("a bye row (%s) that gets a black player drops its bye result", (prev, expected) => {
    expect(resetsByeResult(prev, "B")).toBe(expected);
  });

  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"])(
    "an entered game result (%s) is never reset by an update",
    (prev) => {
      expect(resetsByeResult(prev, "B")).toBe(false);
    },
  );

  it("a game without a result (NOT_PLAYED) has nothing to reset", () => {
    expect(resetsByeResult("NOT_PLAYED", "B")).toBe(false);
  });

  it("a bye row that stays a bye keeps its bye result", () => {
    expect(resetsByeResult("HALF_POINT_BYE", null)).toBe(false);
  });

  it("an addition: a game starts NOT_PLAYED, a player alone starts as a BYE", () => {
    expect(additionResult("B")).toBe("NOT_PLAYED");
    expect(additionResult(null)).toBe("BYE");
  });

  it("a game whose black player is taken off becomes a bye", () => {
    expect(becomesByeResult("NOT_PLAYED", null)).toBe(true);
  });

  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])("a bye row (%s) only moved to another board keeps its bye", (prev) => {
    expect(becomesByeResult(prev, null)).toBe(false);
  });

  it("a row that keeps a black player never becomes a bye", () => {
    expect(becomesByeResult("NOT_PLAYED", "B")).toBe(false);
  });

  it("an addition key is unique per index", () => {
    expect(new Set([0, 1, 2, 10].map(additionKey)).size).toBe(4);
  });
});

describe("simulateEdit — the round as it will be after the save", () => {
  const rows: EditableRow[] = [
    game("p1", 1, "A", "B", { koBracketSlot: 1, koMatchNumber: 1, isManual: false }),
    game("p2", 2, "C", "D", { koBracketSlot: 2, koMatchNumber: 1 }),
    game("p3", 3, "E", null),
  ];

  it("no edit: every row as it was, isManual false when unknown, slots null when absent", () => {
    const out = simulateEdit(rows, NONE);
    expect(out.map((r) => [r.id, r.isManual, r.koBracketSlot])).toEqual([
      ["p1", false, 1],
      ["p2", false, 2],
      ["p3", false, null],
    ]);
  });

  it("a deleted row disappears, an updated one is manual and takes the new board", () => {
    const out = simulateEdit(rows, {
      deletions: ["p2"],
      updates: [{ pairingId: "p1", whitePlayerId: "B", blackPlayerId: "A", boardNumber: 5 }],
      additions: [],
    });
    expect(out).toEqual([
      { id: "p1", boardNumber: 5, whitePlayerId: "B", blackPlayerId: "A", koBracketSlot: 1, koMatchNumber: 1, isManual: true },
      { id: "p3", boardNumber: 3, whitePlayerId: "E", blackPlayerId: null, koBracketSlot: null, koMatchNumber: null, isManual: false },
    ]);
  });

  it("an update can turn a game into a bye (black player null wins over the old one)", () => {
    const out = simulateEdit(rows, {
      ...NONE,
      updates: [{ pairingId: "p2", whitePlayerId: "C", blackPlayerId: null, boardNumber: 2 }],
    });
    expect(out.find((r) => r.id === "p2")!.blackPlayerId).toBeNull();
  });

  it("additions are appended in order under new-0, new-1, manual and without a slot", () => {
    const out = simulateEdit([], {
      ...NONE,
      additions: [
        { whitePlayerId: "X", blackPlayerId: "Y", boardNumber: 1 },
        { whitePlayerId: "Z", blackPlayerId: null, boardNumber: 2 },
      ],
    });
    expect(out.map((r) => [r.id, r.isManual, r.koBracketSlot])).toEqual([
      ["new-0", true, null],
      ["new-1", true, null],
    ]);
  });

  it("an update of a deleted row is dropped with the row", () => {
    const out = simulateEdit(rows, {
      deletions: ["p1"],
      updates: [{ pairingId: "p1", whitePlayerId: "Q", blackPlayerId: "R", boardNumber: 1 }],
      additions: [],
    });
    expect(out.map((r) => r.id)).toEqual(["p2", "p3"]);
  });

  it("a row already placed by hand stays manual without an update", () => {
    const out = simulateEdit([game("m", 1, "A", "B", { isManual: true })], NONE);
    expect(out[0].isManual).toBe(true);
  });
});

describe("koSlotsAfterEdit — bracket slots after the arbiter's edit", () => {
  it("a round made by hand: slots follow the board order, 2 games per match numbered 1 and 2", () => {
    const rows = [
      game("a1", 1, "A", "B", { isManual: true }),
      game("a2", 2, "B", "A", { isManual: true }),
      game("c1", 3, "C", "D", { isManual: true }),
      game("c2", 4, "D", "C", { isManual: true }),
    ];
    const out = koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 2 });
    expect("assignments" in out && Object.fromEntries(out.assignments)).toEqual({
      a1: { koBracketSlot: 1, koMatchNumber: 1 },
      a2: { koBracketSlot: 1, koMatchNumber: 2 },
      c1: { koBracketSlot: 2, koMatchNumber: 1 },
      c2: { koBracketSlot: 2, koMatchNumber: 2 },
    });
  });

  it("three games in a two-game match are refused", () => {
    const rows = [
      game("g1", 1, "A", "B", { isManual: true }),
      game("g2", 2, "B", "A", { isManual: true }),
      game("g3", 3, "A", "B", { isManual: true }),
    ];
    expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 2 })).toEqual({ error: "koTooManyGames" });
  });

  it("a player in two matches of one round is refused", () => {
    const rows = [game("g1", 1, "A", "B", { isManual: true }), game("g2", 2, "A", "C", { isManual: true })];
    expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1 })).toEqual({ error: "koPlayerInTwoMatches" });
  });

  it("a player with a bye and a game in the same round is refused", () => {
    const rows = [game("g1", 1, "A", null, { isManual: true }), game("g2", 2, "A", "C", { isManual: true })];
    expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1 })).toEqual({ error: "koPlayerInTwoMatches" });
  });

  it("two bye rows of the same player are refused", () => {
    const rows = [game("g1", 1, "A", null, { isManual: true }), game("g2", 2, "A", null, { isManual: true })];
    expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1 })).toEqual({ error: "koPlayerInTwoMatches" });
  });

  it("an automatic round keeps its slots (the byes stay where the bracket put them) and a new match takes the first free slot", () => {
    // 5 entrants into 8: byes on slots 1, 3, 4; one match on slot 2. The arbiter adds nothing,
    // but turns slot-3 bye + slot-4 bye into one match: delete slot 4, update slot 3.
    const rows = [
      game("s1", 1, "P1", null, { koBracketSlot: 1, koMatchNumber: 1 }),
      game("s2", 2, "P4", "P5", { koBracketSlot: 2, koMatchNumber: 1 }),
      game("s3", 3, "P2", null, { koBracketSlot: 3, koMatchNumber: 1 }),
      game("s4", 4, "P3", null, { koBracketSlot: 4, koMatchNumber: 1 }),
    ];
    const out = koSlotsAfterEdit(
      rows,
      {
        deletions: ["s4"],
        updates: [{ pairingId: "s3", whitePlayerId: "P2", blackPlayerId: "P3", boardNumber: 3 }],
        additions: [],
      },
      { gamesPerMatch: 1 },
    );
    expect("assignments" in out && Object.fromEntries(out.assignments)).toEqual({
      s1: { koBracketSlot: 1, koMatchNumber: 1 },
      s2: { koBracketSlot: 2, koMatchNumber: 1 },
      s3: { koBracketSlot: 3, koMatchNumber: 1 },
    });
  });

  it("an automatic round: a match added by hand fills the lowest free slot, not the end", () => {
    const rows = [
      game("s1", 1, "A", "B", { koBracketSlot: 1, koMatchNumber: 1 }),
      game("s3", 2, "C", "D", { koBracketSlot: 3, koMatchNumber: 1 }),
    ];
    const out = koSlotsAfterEdit(
      rows,
      { ...NONE, additions: [{ whitePlayerId: "E", blackPlayerId: "F", boardNumber: 3 }] },
      { gamesPerMatch: 1 },
    );
    expect("assignments" in out && out.assignments.get("new-0")).toEqual({ koBracketSlot: 2, koMatchNumber: 1 });
  });

  describe("a tiebreak sub-round (parent = the classical round's rows)", () => {
    const parent = [
      game("c1", 1, "A", "B", { koBracketSlot: 1 }),
      game("c2", 2, "C", "D", { koBracketSlot: 2 }),
      game("c3", 3, "E", null, { koBracketSlot: 3 }),
    ];

    it("the tied pair keeps the parent's slot, whatever the colours", () => {
      const rows = [game("t1", 1, "D", "C"), game("t2", 2, "C", "D")];
      const out = koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1, parentRows: parent });
      expect("assignments" in out && Object.fromEntries(out.assignments)).toEqual({
        t1: { koBracketSlot: 2, koMatchNumber: 1 },
        t2: { koBracketSlot: 2, koMatchNumber: 2 },
      });
    });

    it("games are numbered by board, not by the order the rows come in", () => {
      const rows = [game("late", 2, "A", "B"), game("early", 1, "B", "A")];
      const out = koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1, parentRows: parent });
      expect("assignments" in out && out.assignments.get("early")).toEqual({ koBracketSlot: 1, koMatchNumber: 1 });
      expect("assignments" in out && out.assignments.get("late")).toEqual({ koBracketSlot: 1, koMatchNumber: 2 });
    });

    it("a pair that never met in the classical round is refused", () => {
      const rows = [game("t1", 1, "A", "C")];
      expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1, parentRows: parent })).toEqual({
        error: "koTiebreakPairNotInMatch",
      });
    });

    it("a bye in a tiebreak sub-round is refused (a tiebreak is always a game)", () => {
      const rows = [game("t1", 1, "E", null)];
      expect(koSlotsAfterEdit(rows, NONE, { gamesPerMatch: 1, parentRows: parent })).toEqual({
        error: "koTiebreakPairNotInMatch",
      });
    });

    it("an added tiebreak game of the tied pair joins its match", () => {
      const out = koSlotsAfterEdit(
        [game("t1", 1, "A", "B")],
        { ...NONE, additions: [{ whitePlayerId: "B", blackPlayerId: "A", boardNumber: 2 }] },
        { gamesPerMatch: 1, parentRows: parent },
      );
      expect("assignments" in out && out.assignments.get("new-0")).toEqual({ koBracketSlot: 1, koMatchNumber: 2 });
    });

    it("an empty parent (no slotted rows) refuses every tiebreak game", () => {
      expect(koSlotsAfterEdit([game("t1", 1, "A", "B")], NONE, { gamesPerMatch: 1, parentRows: [] })).toEqual({
        error: "koTiebreakPairNotInMatch",
      });
    });
  });
});

describe("wamCrossGroupGames — games the per-group standings would count nowhere", () => {
  const groups = new Map<string, string | null>([
    ["A1", "A"],
    ["A2", "A"],
    ["B1", "B"],
    ["N1", null],
    ["N2", null],
  ]);

  it("games inside one group are fine", () => {
    expect(wamCrossGroupGames([{ whitePlayerId: "A1", blackPlayerId: "A2" }], groups)).toEqual([]);
  });

  it("a game across groups A and B is reported", () => {
    const row = { whitePlayerId: "A1", blackPlayerId: "B1" };
    expect(wamCrossGroupGames([row], groups)).toEqual([row]);
  });

  it("a player without a group against a player in a group is reported", () => {
    const row = { whitePlayerId: "N1", blackPlayerId: "A1" };
    expect(wamCrossGroupGames([row], groups)).toEqual([row]);
  });

  it("two players without a group play in the same (unnamed) group", () => {
    expect(wamCrossGroupGames([{ whitePlayerId: "N1", blackPlayerId: "N2" }], groups)).toEqual([]);
  });

  it("an unknown player (not in the map) counts as without a group", () => {
    expect(wamCrossGroupGames([{ whitePlayerId: "N1", blackPlayerId: "ghost" }], groups)).toEqual([]);
    expect(wamCrossGroupGames([{ whitePlayerId: "A1", blackPlayerId: "ghost" }], groups)).toHaveLength(1);
  });

  it("a bye is never across groups", () => {
    expect(wamCrossGroupGames([{ whitePlayerId: "A1", blackPlayerId: null }], groups)).toEqual([]);
  });

  it("group names are compared exactly ('a' is not 'A')", () => {
    const g = new Map<string, string | null>([
      ["x", "a"],
      ["y", "A"],
    ]);
    expect(wamCrossGroupGames([{ whitePlayerId: "x", blackPlayerId: "y" }], g)).toHaveLength(1);
  });
});
