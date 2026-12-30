/**
 * Arbiter cases: the knockout bracket view (KNOCKOUT single / double
 * elimination, KNOCKOUT_TEAM). Worked by hand. When a match is decided:
 * src/lib/knockout/__tests__/match-view.test.ts.
 */
import { describe, expect, it } from "vitest";
import { countRoundOneSlots, hydrateTiedMatches, type KoPairingData } from "../ko-bracket-logic";

const pl = (id: string, seed = 1) => ({ id, name: `Name ${id}`, startingRank: seed });

function g(
  id: string,
  slot: number | null,
  game: number | null,
  white: string,
  black: string | null,
  result = "NOT_PLAYED",
  board = 1,
): KoPairingData {
  return {
    id,
    boardNumber: board,
    result,
    koBracketSlot: slot,
    koMatchNumber: game,
    whitePlayer: pl(white),
    blackPlayer: black ? pl(black) : null,
  };
}

describe("countRoundOneSlots — brackets with byes", () => {
  it.each([
    // entrants, bracket size → matches, byes (bye slots = size - entrants, matches = entrants - matches... worked out)
    [3, 4, 1, 1],
    [5, 8, 1, 3],
    [6, 8, 2, 2],
    [7, 8, 3, 1],
    [9, 16, 1, 7],
  ])("%i entrants in a bracket of %i: %i match slots, %i bye slots", (entrants, size, matches, byes) => {
    const rows: KoPairingData[] = [];
    let p = 1;
    for (let s = 1; s <= matches; s++) rows.push(g(`m${s}`, s, 1, `p${p++}`, `p${p++}`));
    for (let s = matches + 1; s <= matches + byes; s++) rows.push(g(`b${s}`, s, 1, `p${p++}`, null, "BYE"));
    expect(p - 1).toBe(entrants);
    expect(matches + byes).toBe(size / 2);
    expect(countRoundOneSlots(rows)).toEqual({ matchSlots: matches, byeSlots: byes });
  });

  it("a match of three games counts once", () => {
    expect(
      countRoundOneSlots([g("a", 1, 1, "A", "B"), g("b", 1, 2, "B", "A"), g("c", 1, 3, "A", "B")]),
    ).toEqual({ matchSlots: 1, byeSlots: 0 });
  });
});

describe("hydrateTiedMatches", () => {
  it("names come from the round's games, umlauts and all", () => {
    const row = g("a", 2, 1, "A", "B");
    row.whitePlayer!.name = "Jürgen Weiß";
    row.blackPlayer!.name = "Ærøskøbing";
    expect(hydrateTiedMatches([{ slotNumber: 2, whitePlayerId: "A", blackPlayerId: "B" }], [row])).toEqual([
      { slotNumber: 2, whitePlayerId: "A", blackPlayerId: "B", whitePlayerName: "Jürgen Weiß", blackPlayerName: "Ærøskøbing" },
    ]);
  });

  it("several tied matches keep the server's order", () => {
    const out = hydrateTiedMatches(
      [
        { slotNumber: 4, whitePlayerId: "G", blackPlayerId: "H" },
        { slotNumber: 1, whitePlayerId: "A", blackPlayerId: "B" },
      ],
      [g("a", 1, 1, "A", "B"), g("g", 4, 1, "G", "H")],
    );
    expect(out.map((m) => m.slotNumber)).toEqual([4, 1]);
  });

  it("no tied matches: empty", () => {
    expect(hydrateTiedMatches([], [g("a", 1, 1, "A", "B")])).toEqual([]);
  });
});

// D4 Q8: a row without a bracket slot (a game added by hand) is a match of its
// own; its board number never merges it into the match of the slot with that
// number.
