/**
 * Arbiter cases: the knockout bracket view (KNOCKOUT single / double
 * elimination, KNOCKOUT_TEAM). A match is decided once one side's lead
 * exceeds the games remaining; a level match after all games is tied (the
 * arbiter resolves it); a bye advances its entrant. Worked by hand.
 */
import { describe, expect, it } from "vitest";
import { buildBracketMatches, countRoundOneSlots, hydrateTiedMatches, type KoPairingData } from "../ko-bracket-logic";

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

describe("buildBracketMatches", () => {
  it("a one-game match drawn: tied — completed, no winner, 0.5–0.5 shown", () => {
    const [m] = buildBracketMatches([g("a", 1, 1, "A", "B", "DRAW")], "IN_PROGRESS", 1);
    expect(m).toMatchObject({ status: "completed", winnerId: null, score1: 0.5, score2: 0.5 });
  });

  it("a two-game match 1–1: tied, no winner", () => {
    const [m] = buildBracketMatches([g("a", 1, 1, "A", "B", "WHITE_WIN"), g("b", 1, 2, "B", "A", "WHITE_WIN")], "IN_PROGRESS", 2);
    expect(m).toMatchObject({ winnerId: null, score1: 1, score2: 1, status: "completed" });
  });

  it("a two-game match: B wins game 1 with black and draws game 2: B wins 1.5–0.5", () => {
    const [m] = buildBracketMatches([g("a", 1, 1, "A", "B", "BLACK_WIN"), g("b", 1, 2, "B", "A", "DRAW")], "IN_PROGRESS", 2);
    expect(m).toMatchObject({ winnerId: "B", score1: 0.5, score2: 1.5, status: "completed" });
  });

  it("a forfeit win decides a one-game match", () => {
    const [m] = buildBracketMatches([g("a", 1, 1, "A", "B", "WHITE_WIN_FORFEIT")], "IN_PROGRESS", 1);
    expect(m.winnerId).toBe("A");
  });

  it("a double forfeit in a one-game match leaves nobody winning: tied 0–0", () => {
    const [m] = buildBracketMatches([g("a", 1, 1, "A", "B", "DOUBLE_FORFEIT")], "IN_PROGRESS", 1);
    expect(m).toMatchObject({ winnerId: null, score1: 0, score2: 0, status: "completed" });
  });

  it("a four-game match at 2–0 after two games is still open (two games can level it)", () => {
    const [m] = buildBracketMatches(
      [
        g("a", 1, 1, "A", "B", "WHITE_WIN"),
        g("b", 1, 2, "B", "A", "BLACK_WIN"),
        g("c", 1, 3, "A", "B"),
        g("d", 1, 4, "B", "A"),
      ],
      "IN_PROGRESS",
      4,
    );
    expect(m).toMatchObject({ status: "in_progress", winnerId: null, score1: 2, score2: 0 });
  });

  it("a four-game match at 2.5–0.5 after three games is decided (one game cannot level it)", () => {
    const [m] = buildBracketMatches(
      [
        g("a", 1, 1, "A", "B", "WHITE_WIN"),
        g("b", 1, 2, "B", "A", "BLACK_WIN"),
        g("c", 1, 3, "A", "B", "DRAW"),
        g("d", 1, 4, "B", "A"),
      ],
      "IN_PROGRESS",
      4,
    );
    expect(m).toMatchObject({ status: "completed", winnerId: "A", score1: 2.5, score2: 0.5 });
  });

  it("a bye: completed, its entrant wins, no score shown even in a PAIRED round", () => {
    const [m] = buildBracketMatches([g("a", 3, 1, "A", null, "BYE")], "PAIRED", 1);
    expect(m).toMatchObject({ slotNumber: 3, winnerId: "A", status: "completed", score1: null, score2: null, player2: null });
  });

  it("an unplayed match in a PAIRED round is pending, in a COMPLETED round (stale) in progress", () => {
    expect(buildBracketMatches([g("a", 1, 1, "A", "B")], "PAIRED", 1)[0].status).toBe("pending");
    expect(buildBracketMatches([g("a", 1, 1, "A", "B")], "COMPLETED", 1)[0].status).toBe("in_progress");
  });

  it("the seed shown is the entrant's starting rank", () => {
    const row = g("a", 1, 1, "A", "B");
    row.whitePlayer = pl("A", 1);
    row.blackPlayer = pl("B", 16);
    const [m] = buildBracketMatches([row], "PAIRED", 1);
    expect([m.player1!.seed, m.player2!.seed]).toEqual([1, 16]);
  });

  it("game 1 has no koMatchNumber (legacy rows): the first row anchors the players", () => {
    const [m] = buildBracketMatches([g("a", 1, null, "A", "B", "BLACK_WIN")], "IN_PROGRESS", 1);
    expect(m).toMatchObject({ winnerId: "B", score1: 0, score2: 1 });
    expect(m.player1!.id).toBe("A");
  });

  it("a live broadcast on one game marks its match live, not the others", () => {
    const a = g("a", 1, 1, "A", "B");
    a.broadcastGame = { id: "x", status: "LIVE" };
    const b = g("b", 2, 1, "C", "D");
    b.broadcastGame = { id: "y", status: "FINISHED" };
    expect(buildBracketMatches([a, b], "IN_PROGRESS", 1).map((m) => m.live)).toEqual([true, false]);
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
describe("buildBracketMatches — rows without a slot", () => {
  it("a slotless game on board 2 next to slot 2's match: two matches, unique keys", () => {
    const out = buildBracketMatches(
      [
        g("s1", 1, 1, "A", "B", "WHITE_WIN", 1),
        g("s2", 2, 1, "C", "D", "BLACK_WIN", 2),
        g("x", null, null, "E", "F", "NOT_PLAYED", 2),
      ],
      "IN_PROGRESS",
      1,
    );
    expect(out.map((m) => [m.key, m.slotNumber, m.player1?.id, m.winnerId])).toEqual([
      ["slot:1", 1, "A", "A"],
      ["slot:2", 2, "C", "D"],
      ["board:2", 2, "E", null],
    ]);
    expect(new Set(out.map((m) => m.key)).size).toBe(3);
  });

  it("two slotless games on different boards stay two matches", () => {
    const out = buildBracketMatches(
      [g("x", null, null, "A", "B", "DRAW", 1), g("y", null, null, "C", "D", "NOT_PLAYED", 2)],
      "IN_PROGRESS",
      1,
    );
    expect(out.map((m) => m.key)).toEqual(["board:1", "board:2"]);
  });
});
