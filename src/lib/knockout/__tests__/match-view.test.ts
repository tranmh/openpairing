/**
 * The one view of a knockout's matches. The first test is the example of the
 * brief: a best of four at 2:2, the drawn Armageddon won by Black.
 */
import { describe, expect, it } from "vitest";
import { bracketView, matchViews, nextOpenCell, type MatchViewGame, type MatchViewRound } from "../match-view";
import { advancePlayers } from "../advancement";
import { aggregateAcrossTiebreakChain } from "../tiebreak-chain";

const side = (id: string) => ({ id, name: `Spieler ${id}`, seed: 0 });
let n = 0;
const game = (white: string, black: string | null, result: string, slot = 1, no = 1, board = 1): MatchViewGame => ({
  id: `g${++n}`,
  boardNumber: board,
  result,
  koBracketSlot: slot,
  koMatchNumber: no,
  white: side(white),
  black: black === null ? null : side(black),
});
const round = (roundNumber: number, games: MatchViewGame[], extra: Partial<MatchViewRound> = {}): MatchViewRound => ({
  roundNumber,
  status: "IN_PROGRESS",
  koBracketType: "WINNER",
  koRoundIndex: 0,
  koTiebreakStage: null,
  koParentRoundNumber: null,
  koManualResolutions: null,
  games,
  ...extra,
});
const armageddon = (games: MatchViewGame[]) => round(2, games, { koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 1 });

/** A: 1 (W) 0 (S) ½ (W) ½ (S). */
const BEST_OF_FOUR = () => [
  game("A", "B", "WHITE_WIN", 1, 1),
  game("B", "A", "WHITE_WIN", 1, 2),
  game("A", "B", "DRAW", 1, 3),
  game("B", "A", "DRAW", 1, 4),
];

describe("matchViews", () => {
  it("the example: A has Black in a drawn Armageddon and wins 3 : 2½", () => {
    const [m] = matchViews([round(1, BEST_OF_FOUR()), armageddon([game("B", "A", "DRAW")])]);
    expect(m.cells.map((c) => [c.a, c.aIsWhite ? "W" : "S"])).toEqual([[1, "W"], [0, "S"], [0.5, "W"], [0.5, "S"], [1, "S"]]);
    expect(m.cells.map((c) => c.b)).toEqual([0, 1, 0.5, 0.5, 0.5]);
    expect(m.cells[4].stage).toBe("ARMAGEDDON");
    expect([m.totalA, m.totalB, m.winnerId, m.status]).toEqual([3, 2.5, "A", "decided"]);
  });

  it("the other colours: Black is B, a draw takes B through", () => {
    const [m] = matchViews([round(1, BEST_OF_FOUR()), armageddon([game("A", "B", "DRAW")])]);
    expect([m.totalA, m.totalB, m.winnerId]).toEqual([2.5, 3, "B"]);
  });

  it("a decisive Armageddon counts 1:0", () => {
    const [m] = matchViews([round(1, BEST_OF_FOUR()), armageddon([game("B", "A", "WHITE_WIN")])]);
    expect([m.totalA, m.totalB, m.winnerId]).toEqual([2, 3, "B"]);
  });

  it("2:2 without a tiebreak is level", () => {
    const [m] = matchViews([round(1, BEST_OF_FOUR())]);
    expect([m.totalA, m.totalB, m.winnerId, m.status]).toEqual([2, 2, null, "level"]);
  });

  it("decided early: the games not needed are left out", () => {
    const [m] = matchViews([
      round(1, [
        game("A", "B", "WHITE_WIN", 1, 1),
        game("B", "A", "BLACK_WIN", 1, 2),
        game("A", "B", "DRAW", 1, 3),
        game("B", "A", "NOT_PLAYED", 1, 4),
      ]),
    ]);
    expect(m.cells).toHaveLength(3);
    expect([m.winnerId, nextOpenCell(m)]).toEqual(["A", null]);
  });

  it("names the next open game", () => {
    const [m] = matchViews([round(1, [game("A", "B", "DRAW", 1, 1), game("B", "A", "NOT_PLAYED", 1, 2)])]);
    expect([m.status, nextOpenCell(m)?.aIsWhite]).toEqual(["running", false]);
  });

  it("one board per match, none for a bye", () => {
    const views = matchViews([
      round(1, [game("C", null, "BYE", 2, 1, 9), game("A", "B", "NOT_PLAYED", 1, 1, 7), game("B", "A", "NOT_PLAYED", 1, 2, 7)]),
    ]);
    expect(views.map((m) => [m.board, m.bye])).toEqual([[7, false], [null, true]]);
  });
});

describe("advancement agrees with the view", () => {
  it.each([
    ["B", "A", "DRAW", "A"],
    ["A", "B", "DRAW", "B"],
    ["B", "A", "DOUBLE_FORFEIT", "A"],
    ["A", "B", "DOUBLE_FORFEIT", "B"],
    ["B", "A", "WHITE_WIN", "B"],
  ])("Armageddon %s – %s, %s: %s goes through", (white, black, result, winner) => {
    const rounds = [round(1, BEST_OF_FOUR()), armageddon([game(white, black, result)])];
    const results = aggregateAcrossTiebreakChain(
      rounds.map((r) => ({
        ...r,
        pairings: r.games.map((g) => ({ whitePlayerId: g.white!.id, blackPlayerId: g.black!.id, result: g.result, koBracketSlot: g.koBracketSlot, koMatchNumber: g.koMatchNumber })),
      })),
    );
    expect(advancePlayers(results, { armageddon: true }).winners).toEqual([winner]);
    expect(matchViews(rounds)[0].winnerId).toBe(winner);
  });
});

describe("bracketView", () => {
  const OPTIONS = { koTotalRounds: 3, doubleElimination: false, thirdPlaceMatch: false };
  const quarterFinals = () =>
    round(1, [
      game("A", "B", "WHITE_WIN", 1, 1, 1),
      game("C", "D", "NOT_PLAYED", 2, 1, 2),
      game("E", null, "BYE", 3, 1, 3),
      game("F", "G", "BLACK_WIN", 4, 1, 4),
    ]);

  it("fills the rounds to come: winners at once, the rest empty", () => {
    const { sections } = bracketView([quarterFinals()], OPTIONS);
    expect(sections.map((s) => s.kind)).toEqual(["WINNER"]);
    const [quarter, semi, final] = sections[0].columns;
    expect(quarter.next).toEqual([0, 0, 1, 1]);
    expect(semi.matches.map((m) => [m.a?.id ?? null, m.b?.id ?? null, m.status])).toEqual([
      ["A", null, "empty"],
      ["E", "G", "empty"],
    ]);
    expect(semi.next).toEqual([0, 0]);
    expect(final.matches.map((m) => [m.a, m.b])).toEqual([[null, null]]);
  });

  it("a paired next round replaces the preview; lines follow the winners", () => {
    const { sections } = bracketView(
      [quarterFinals(), round(2, [game("A", "C", "NOT_PLAYED", 1), game("G", "E", "NOT_PLAYED", 2)], { koRoundIndex: 1 })],
      OPTIONS,
    );
    const [quarter, semi] = sections[0].columns;
    expect(semi.roundNumbers).toEqual([2]);
    // C – D is still open here (reopened): no line to a round already paired.
    expect(quarter.next).toEqual([0, null, 1, 1]);
  });

  it("the third-place match gets the semi-final losers", () => {
    const { sections } = bracketView(
      [round(1, [game("A", "B", "WHITE_WIN", 1), game("C", "D", "NOT_PLAYED", 2)])],
      { koTotalRounds: 2, doubleElimination: false, thirdPlaceMatch: true },
    );
    const third = sections.find((s) => s.kind === "THIRD_PLACE")!.columns[0].matches[0];
    expect([third.a?.id, third.b]).toEqual(["B", null]);
  });

  it("double elimination: the grand final waits for the lower bracket's winner", () => {
    const { sections } = bracketView([round(1, [game("A", "D", "WHITE_WIN", 1), game("B", "C", "WHITE_WIN", 2)]), round(2, [game("A", "B", "WHITE_WIN", 1)], { koRoundIndex: 1 })], {
      koTotalRounds: 2,
      doubleElimination: true,
      thirdPlaceMatch: false,
    });
    const gf = sections.find((s) => s.kind === "GRAND_FINAL")!.columns[0].matches[0];
    expect([gf.a?.id, gf.b, gf.from?.[1]]).toEqual(["A", null, { outcome: "winner", bracket: "LOSER", round: 2, match: null }]);
  });

  it("no rounds: no sections", () => {
    expect(bracketView([], OPTIONS).sections).toEqual([]);
  });
});

describe("two matches of one round, only one in an Armageddon", () => {
  const rounds = [
    round(1, [game("A", "B", "DRAW", 1), game("C", "D", "DRAW", 2)]),
    armageddon([game("B", "A", "DRAW", 1)]),
  ];

  it("the other one stays level", () => {
    expect(matchViews(rounds).map((m) => [m.winnerId, m.status])).toEqual([["A", "decided"], [null, "level"]]);
  });
});
