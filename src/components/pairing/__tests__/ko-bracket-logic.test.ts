import { describe, it, expect } from "vitest";
import {
  countRoundOneSlots,
  hydrateTiedMatches,
  type KoPairingData,
} from "../ko-bracket-logic";

/**
 * KnockoutView's pure decisions (ko-bracket-logic.ts) for every knockout
 * configuration: KNOCKOUT single elimination, KNOCKOUT double elimination
 * with a single grand final and with a bracket reset, KNOCKOUT_TEAM (teams
 * in the players' place).
 */

const entrant = (id: string, name: string, startingRank: number) => ({ id, name, startingRank });

function game(
  id: string,
  slot: number | null,
  match: number | null,
  white: ReturnType<typeof entrant> | null,
  black: ReturnType<typeof entrant> | null,
  result = "NOT_PLAYED",
  extra: Partial<KoPairingData> = {},
): KoPairingData {
  return {
    id,
    boardNumber: (slot ?? 0) * 10 + (match ?? 0),
    result,
    koBracketSlot: slot,
    koMatchNumber: match,
    whitePlayer: white,
    blackPlayer: black,
    ...extra,
  };
}

const CONFIGS = [
  {
    name: "KNOCKOUT single elimination",
    a: entrant("p1", "Anna", 1),
    b: entrant("p2", "Bert", 2),
    c: entrant("p3", "Cleo", 3),
  },
  {
    name: "KNOCKOUT double elimination, single grand final",
    a: entrant("p1", "Anna", 1),
    b: entrant("p2", "Bert", 2),
    c: entrant("p3", "Cleo", 3),
  },
  {
    name: "KNOCKOUT double elimination, bracket reset",
    a: entrant("p1", "Anna", 1),
    b: entrant("p2", "Bert", 2),
    c: entrant("p3", "Cleo", 3),
  },
  {
    name: "KNOCKOUT_TEAM single elimination",
    a: entrant("t1", "SK Altbach", 1),
    b: entrant("t2", "SF Esslingen", 2),
    c: entrant("t3", "SC Plochingen", 3),
  },
] as const;

describe("countRoundOneSlots", () => {
  it("no round 1 games: no slots", () => {
    expect(countRoundOneSlots([])).toEqual({ matchSlots: 0, byeSlots: 0 });
  });

  it.each(CONFIGS)("$name: a slot with a black entrant is a match, one with only null-blacks a bye", ({ a, b, c }) => {
    const rows = [
      game("g1", 1, 1, a, b),
      game("g2", 2, 1, c, null, "BYE"),
      game("g3", 3, 1, b, null, "BYE"),
    ];
    expect(countRoundOneSlots(rows)).toEqual({ matchSlots: 1, byeSlots: 2 });
  });

  it("the games of one match count once; a row without a slot is not counted", () => {
    const a = entrant("p1", "Anna", 1);
    const b = entrant("p2", "Bert", 2);
    const rows = [game("g1", 1, 1, a, b), game("g2", 1, 2, b, a), game("g3", null, null, a, b)];
    expect(countRoundOneSlots(rows)).toEqual({ matchSlots: 1, byeSlots: 0 });
  });

  it("a slot with a bye row and a game is a match slot, whatever their order", () => {
    const a = entrant("p1", "Anna", 1);
    const b = entrant("p2", "Bert", 2);
    expect(countRoundOneSlots([game("g1", 1, 1, a, null), game("g2", 1, 2, a, b)])).toEqual({ matchSlots: 1, byeSlots: 0 });
    expect(countRoundOneSlots([game("g2", 1, 2, a, b), game("g1", 1, 1, a, null)])).toEqual({ matchSlots: 1, byeSlots: 0 });
  });
});

describe("hydrateTiedMatches", () => {
  it.each(CONFIGS)("$name: names from the round's games, an unknown id keeps the id", ({ a, b, c }) => {
    const rows = [game("g1", 1, 1, a, b, "DRAW"), game("g2", 2, 1, c, null, "BYE")];
    expect(
      hydrateTiedMatches(
        [
          { slotNumber: 1, whitePlayerId: a.id, blackPlayerId: b.id },
          { slotNumber: 2, whitePlayerId: c.id, blackPlayerId: "x9" },
        ],
        rows,
      ),
    ).toEqual([
      { slotNumber: 1, whitePlayerId: a.id, blackPlayerId: b.id, whitePlayerName: a.name, blackPlayerName: b.name },
      { slotNumber: 2, whitePlayerId: c.id, blackPlayerId: "x9", whitePlayerName: c.name, blackPlayerName: "x9" },
    ]);
  });

  it("without the round's games every name is its id", () => {
    expect(hydrateTiedMatches([{ slotNumber: 4, whitePlayerId: "p1", blackPlayerId: "p2" }], [])).toEqual([
      { slotNumber: 4, whitePlayerId: "p1", blackPlayerId: "p2", whitePlayerName: "p1", blackPlayerName: "p2" },
    ]);
  });

  it("a team match's Berlin count (D3.5) is kept; a malformed one is dropped", () => {
    expect(
      hydrateTiedMatches(
        [
          { slotNumber: 1, whitePlayerId: "t1", blackPlayerId: "t4", berlin: { white: 6, black: 4 } },
          { slotNumber: 2, whitePlayerId: "t2", blackPlayerId: "t3", berlin: { white: "6", black: 4 } },
        ],
        [],
      ),
    ).toEqual([
      { slotNumber: 1, whitePlayerId: "t1", blackPlayerId: "t4", whitePlayerName: "t1", blackPlayerName: "t4", berlin: { white: 6, black: 4 } },
      { slotNumber: 2, whitePlayerId: "t2", blackPlayerId: "t3", whitePlayerName: "t2", blackPlayerName: "t3" },
    ]);
  });
});
