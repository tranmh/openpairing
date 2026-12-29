import { describe, it, expect } from "vitest";
import {
  buildBracketMatches,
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

describe("buildBracketMatches", () => {
  describe.each(CONFIGS)("$name", ({ a, b, c }) => {
    it("a bye: completed, its entrant wins, no score", () => {
      expect(buildBracketMatches([game("g1", 1, 1, a, null, "BYE")], "PAIRED", 1)).toEqual([
        {
          key: "slot:1",
          slotNumber: 1,
          player1: { id: a.id, name: a.name, seed: 1 },
          player2: null,
          score1: null,
          score2: null,
          winnerId: a.id,
          status: "completed",
          live: false,
        },
      ]);
    });

    it("an unplayed match: pending in a PAIRED round, in progress otherwise, no score", () => {
      const rows = [game("g1", 1, 1, a, b)];
      expect(buildBracketMatches(rows, "PAIRED", 1)[0]).toMatchObject({ status: "pending", score1: null, score2: null, winnerId: null });
      expect(buildBracketMatches(rows, "IN_PROGRESS", 1)[0]).toMatchObject({ status: "in_progress", score1: null, score2: null, winnerId: null });
    });

    it("a decided match: completed, the winner, the score per entrant", () => {
      expect(buildBracketMatches([game("g1", 1, 1, a, b, "BLACK_WIN")], "IN_PROGRESS", 1)[0]).toMatchObject({
        status: "completed",
        score1: 0,
        score2: 1,
        winnerId: b.id,
      });
    });

    it("a two-game match scores per entrant across the colours; decided early, the rest is moot", () => {
      // Game 2 swaps the colours: the score stays anchored on game 1's entrants.
      const rows = [game("g1", 1, 1, a, b, "WHITE_WIN"), game("g2", 1, 2, b, a, "BLACK_WIN")];
      expect(buildBracketMatches(rows, "IN_PROGRESS", 2)[0]).toMatchObject({
        player1: { id: a.id },
        player2: { id: b.id },
        score1: 2,
        score2: 0,
        winnerId: a.id,
        status: "completed",
      });
      const early = [game("g1", 1, 1, a, b, "WHITE_WIN"), game("g2", 1, 2, b, a)];
      expect(buildBracketMatches(early, "IN_PROGRESS", 3)[0]).toMatchObject({ score1: 1, score2: 0, winnerId: null, status: "in_progress" });
    });

    it("a game played in an open match shows the running score; game 1 anchors the entrants whatever the row order", () => {
      const rows = [game("g2", 1, 2, b, a, "NOT_PLAYED"), game("g1", 1, 1, a, b, "DRAW")];
      expect(buildBracketMatches(rows, "IN_PROGRESS", 2)[0]).toMatchObject({
        player1: { id: a.id },
        score1: 0.5,
        score2: 0.5,
        winnerId: null,
        status: "in_progress",
      });
    });

    it("matches by slot in slot order (a row without a slot: its board); live when a game is", () => {
      const rows = [
        game("g3", 3, 1, c, null, "BYE"),
        game("g1", 1, 1, a, b, "NOT_PLAYED", { broadcastGame: { id: "bg", status: "LIVE" } }),
        game("g9", null, null, b, c, "NOT_PLAYED", { boardNumber: 2 }),
      ];
      const matches = buildBracketMatches(rows, "IN_PROGRESS", 1);
      expect(matches.map((m) => [m.slotNumber, m.live])).toEqual([
        [1, true],
        [2, false],
        [3, false],
      ]);
    });
  });

  it("double elimination: a grand final and its reset are matches like any other (both grand-final modes)", () => {
    const a = entrant("p1", "Anna", 1);
    const b = entrant("p2", "Bert", 2);
    // SINGLE_FINAL: the grand final decides; BRACKET_RESET: the reset is paired after it.
    expect(buildBracketMatches([game("gf", 1, 1, a, b, "BLACK_WIN")], "COMPLETED", 1)[0]).toMatchObject({ winnerId: b.id, status: "completed" });
    expect(buildBracketMatches([game("gr", 1, 1, b, a)], "PAIRED", 1)[0]).toMatchObject({ winnerId: null, status: "pending" });
  });

  it("no games: no matches", () => {
    expect(buildBracketMatches([], "PAIRED", 1)).toEqual([]);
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
