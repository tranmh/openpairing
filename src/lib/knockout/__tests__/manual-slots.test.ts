import { describe, expect, test } from "vitest";
import { assignKoSlots, isEditableKoBracketType, type KoSlotRow } from "../manual-slots";

/**
 * Bracket slots of an edited knockout round (docs/plans/arbiter-flexibility.md,
 * Phase 2): the pairing editor's rows → koBracketSlot / koMatchNumber, so the
 * normal advancement (which reads winners by slot) can continue from a round
 * made or changed by hand, and nothing the editor sends can corrupt it.
 */
function row(
  id: string,
  boardNumber: number,
  white: string,
  black: string | null,
  extra: Partial<KoSlotRow> = {},
): KoSlotRow {
  return { id, boardNumber, whitePlayerId: white, blackPlayerId: black, koBracketSlot: null, isManual: true, ...extra };
}

function slotsOf(result: ReturnType<typeof assignKoSlots>) {
  if (!("assignments" in result)) throw new Error(`unexpected error ${JSON.stringify(result)}`);
  return Object.fromEntries([...result.assignments].map(([id, a]) => [id, [a.koBracketSlot, a.koMatchNumber]]));
}

describe("assignKoSlots — a round made by hand", () => {
  test("slots follow the editor's board order, one slot per match", () => {
    const result = assignKoSlots([row("c", 3, "p5", "p6"), row("a", 1, "p1", "p2"), row("b", 2, "p3", "p4")]);
    expect(slotsOf(result)).toEqual({ a: [1, 1], b: [2, 1], c: [3, 1] });
    expect("slotCount" in result && result.slotCount).toBe(3);
  });

  test("a bye row is a slot of its own", () => {
    expect(slotsOf(assignKoSlots([row("a", 1, "p1", "p2"), row("b", 2, "p3", null)]))).toEqual({
      a: [1, 1],
      b: [2, 1],
    });
  });

  test("the games of one match share its slot and are numbered in board order, colours either way", () => {
    const result = assignKoSlots([
      row("g2", 2, "p2", "p1"),
      row("g1", 1, "p1", "p2"),
      row("m2", 3, "p3", "p4"),
    ]);
    expect(slotsOf(result)).toEqual({ g1: [1, 1], g2: [1, 2], m2: [2, 1] });
  });

  test("reordering the boards renumbers the slots", () => {
    const result = assignKoSlots([
      row("a", 2, "p1", "p2", { koBracketSlot: 1 }),
      row("b", 1, "p3", "p4", { koBracketSlot: 2 }),
    ]);
    expect(slotsOf(result)).toEqual({ a: [2, 1], b: [1, 1] });
  });
});

describe("assignKoSlots — an automatic round edited by hand keeps its bracket", () => {
  test("untouched rows keep their slot (bye advancers stay where the bracket put them)", () => {
    const result = assignKoSlots([
      row("m1", 1, "p2", "p3", { koBracketSlot: 2, isManual: false }),
      row("m2", 2, "p5", "p6", { koBracketSlot: 3 }),
      row("bye1", 3, "p1", null, { koBracketSlot: 1, isManual: false }),
      row("bye4", 4, "p8", null, { koBracketSlot: 4, isManual: false }),
    ]);
    expect(slotsOf(result)).toEqual({ m1: [2, 1], m2: [3, 1], bye1: [1, 1], bye4: [4, 1] });
  });

  test("a new match fills the first free slot", () => {
    const result = assignKoSlots([
      row("m1", 1, "p1", "p2", { koBracketSlot: 1, isManual: false }),
      row("new", 2, "p5", "p6"),
      row("m3", 3, "p7", "p8", { koBracketSlot: 3, isManual: false }),
    ]);
    expect(slotsOf(result)).toEqual({ m1: [1, 1], new: [2, 1], m3: [3, 1] });
  });

  test("two matches claiming one slot: the later board gets a free one", () => {
    const result = assignKoSlots([
      row("a", 1, "p1", "p2", { koBracketSlot: 1, isManual: false }),
      row("b", 2, "p3", "p4", { koBracketSlot: 1 }),
    ]);
    expect(slotsOf(result)).toEqual({ a: [1, 1], b: [2, 1] });
  });
});

describe("assignKoSlots — refusals that keep advancement sound", () => {
  test("a player in two different matches", () => {
    expect(assignKoSlots([row("a", 1, "p1", "p2"), row("b", 2, "p1", "p3")])).toEqual({
      error: { code: "koPlayerInTwoMatches", playerId: "p1" },
    });
  });

  test("a player with a bye and a game", () => {
    expect(assignKoSlots([row("a", 1, "p1", null), row("b", 2, "p1", "p3")])).toEqual({
      error: { code: "koPlayerInTwoMatches", playerId: "p1" },
    });
  });

  test("two bye rows for one player", () => {
    expect(assignKoSlots([row("a", 1, "p1", null), row("b", 2, "p1", null)])).toEqual({
      error: { code: "koPlayerInTwoMatches", playerId: "p1" },
    });
  });

  test("more games in a match than the tournament plays per match", () => {
    expect(
      assignKoSlots([row("a", 1, "p1", "p2"), row("b", 2, "p2", "p1"), row("c", 3, "p1", "p2")], {
        gamesPerMatch: 2,
      }),
    ).toEqual({ error: { code: "koTooManyGames", playerId: "p1" } });
  });

  test("an empty round is fine (nothing assigned yet)", () => {
    expect(assignKoSlots([])).toEqual({ assignments: new Map(), slotCount: 0 });
  });
});

describe("isEditableKoBracketType", () => {
  test("the knockout brackets, not the placement bracket or a plain round", () => {
    for (const t of ["WINNER", "LOSER", "THIRD_PLACE", "GRAND_FINAL", "GRAND_FINAL_RESET"]) {
      expect(isEditableKoBracketType(t)).toBe(true);
    }
    expect(isEditableKoBracketType("PLACEMENT")).toBe(false);
    expect(isEditableKoBracketType(null)).toBe(false);
  });
});
