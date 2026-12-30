/**
 * The rules of the brief "Turnierbaum, Partien und Auswertung": every game
 * played, games per round, the final table, the public bracket without ids,
 * bids for Black.
 */
import { describe, expect, it } from "vitest";
import { bidOutcome, clockText, isBidAllowed, parseClock } from "../armageddon-bid";
import { knockoutFinalTable, placeText } from "../final-table";
import { anonymousBracket, bracketView, matchViews, supersededGames, type MatchViewGame, type MatchViewRound } from "../match-view";
import { koGamesOfRound, roundGamesKey, roundKeys } from "../round-games";
import { planRoundGames, type RoundGameRow } from "../round-games-change";

const side = (id: string) => ({ id, name: `Spieler ${id}`, seed: 0 });
let n = 0;
const game = (white: string, black: string | null, result: string, slot = 1, no = 1): MatchViewGame => ({
  id: `g${++n}`, boardNumber: slot, result, koBracketSlot: slot, koMatchNumber: no, white: side(white), black: black === null ? null : side(black),
});
const round = (roundNumber: number, koRoundIndex: number, games: MatchViewGame[], extra: Partial<MatchViewRound> = {}): MatchViewRound => ({
  roundNumber, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, games, ...extra,
});

describe("every game played (koPlayAllGames)", () => {
  /** A leads 3:0, game 4 open. */
  const threeNil = (status = "IN_PROGRESS") =>
    round(1, 0, [game("A", "B", "WHITE_WIN", 1, 1), game("B", "A", "BLACK_WIN", 1, 2), game("A", "B", "WHITE_WIN", 1, 3), game("B", "A", "NOT_PLAYED", 1, 4)], { status });

  it("best of four at 3:0: game 4 is on show only when every game is played; the winner stands either way", () => {
    const [off] = matchViews([threeNil()]);
    const [on] = matchViews([threeNil()], { playAll: true });
    expect([off.cells.length, off.winnerId]).toEqual([3, "A"]);
    expect([on.cells.length, on.winnerId, on.status]).toEqual([4, "A", "decided"]);
  });

  it("a closed round shows no game left unplayed", () => {
    expect(matchViews([threeNil("COMPLETED")], { playAll: true })[0].cells).toHaveLength(3);
  });

  it("a game after the decision is superfluous only while matches end early", () => {
    const r = threeNil();
    (r.games[3] as { result: string }).result = "WHITE_WIN";
    expect(supersededGames([r], r.games[2].id, "WHITE_WIN").map((g) => g.pairingId)).toEqual([r.games[3].id]);
    expect(supersededGames([r], r.games[2].id, "WHITE_WIN", { playAll: true })).toEqual([]);
  });
});

describe("games per round", () => {
  it("keys count from the final; the general number fills the gaps", () => {
    const t = { koGamesPerMatch: 1, koTotalRounds: 4, koRoundGames: { "8": 2, "2": 4, third: 2 } };
    expect([0, 1, 2, 3].map((i) => koGamesOfRound(t, { koBracketType: "WINNER", koRoundIndex: i }))).toEqual([1, 2, 1, 4]);
    expect(koGamesOfRound(t, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 })).toBe(2);
    expect(roundGamesKey("WINNER", 0, null)).toBeNull();
    expect(roundKeys(3, { doubleElimination: false, thirdPlaceMatch: true })).toEqual(["8", "4", "2", "third"]);
  });

  const row = (id: string, no: number, result = "NOT_PLAYED", slot = 1): RoundGameRow => ({
    id, boardNumber: slot, result, koBracketSlot: slot, koMatchNumber: no, whitePlayerId: no % 2 ? "A" : "B", blackPlayerId: no % 2 ? "B" : "A",
  });
  it("more games: the colours go on alternating, on the same board", () => {
    const change = planRoundGames([row("1", 1, "WHITE_WIN"), row("2", 2)], 4);
    expect(change).toMatchObject({ ok: true, removeIds: [], add: [{ koMatchNumber: 3, whitePlayerId: "A", boardNumber: 1 }, { koMatchNumber: 4, whitePlayerId: "B" }] });
  });
  it("fewer games: open ones go, one with a result is never dropped", () => {
    expect(planRoundGames([row("1", 1, "WHITE_WIN"), row("2", 2), row("3", 3), row("4", 4)], 2)).toEqual({ ok: true, add: [], removeIds: ["3", "4"] });
    expect(planRoundGames([row("1", 1), row("2", 2), row("3", 3, "DRAW")], 2)).toEqual({ ok: false, error: "koGamesPlayed" });
  });
  it("a bye stays a bye", () => {
    expect(planRoundGames([{ ...row("1", 1), blackPlayerId: null }], 4)).toEqual({ ok: true, add: [], removeIds: [] });
  });
});

describe("the final table", () => {
  /** Eight in the field, the lower letter wins. */
  const rounds = (thirdPlace: boolean) => [
    round(1, 0, [game("A", "H", "WHITE_WIN", 1), game("D", "E", "WHITE_WIN", 2), game("B", "G", "WHITE_WIN", 3), game("C", "F", "WHITE_WIN", 4)]),
    round(2, 1, [game("A", "D", "WHITE_WIN", 1), game("B", "C", "WHITE_WIN", 2)]),
    round(3, 2, [game("A", "B", "WHITE_WIN", 1)]),
    ...(thirdPlace ? [round(4, 0, [game("C", "D", "WHITE_WIN", 1)], { koBracketType: "THIRD_PLACE" })] : []),
  ];
  const table = (rs: MatchViewRound[], thirdPlaceMatch: boolean) => knockoutFinalTable(rs, { koTotalRounds: 3, doubleElimination: false, thirdPlaceMatch });
  const text = (rs: MatchViewRound[], third: boolean) => table(rs, third)?.map((p) => `${placeText(p)} ${p.id}`);

  it("1 and 2 from the final, 3 and 4 from the match for third place, the rest share 5.–8.", () => {
    const places = text(rounds(true), true)!;
    expect(places.slice(0, 4)).toEqual(["1. A", "2. B", "3. C", "4. D"]);
    expect(places.slice(4).map((p) => p.split(" ")[0])).toEqual(Array(4).fill("5.–8."));
  });
  it("without that match both losers of the semi-finals are third", () => {
    expect(text(rounds(false), false)!.slice(0, 4).map((p) => p.split(" ")[0])).toEqual(["1.", "2.", "3.", "3."]);
  });
  it("not before the last match is decided", () => {
    const open = rounds(true);
    (open[3].games[0] as { result: string }).result = "NOT_PLAYED";
    expect(table(open, true)).toBeNull();
    expect(table(rounds(false), true)).toBeNull();
    expect(table(rounds(false).slice(0, 2), false)).toBeNull();
  });
});

describe("both semi-finals decided", () => {
  it("the losers stand in the match for third place at once, the winners in the final", () => {
    const view = bracketView([round(1, 0, [game("A", "D", "WHITE_WIN", 1), game("B", "C", "BLACK_WIN", 2)])], { koTotalRounds: 2, doubleElimination: false, thirdPlaceMatch: true });
    const last = (kind: string) => view.sections.find((s) => s.kind === kind)!.columns.at(-1)!.matches[0];
    expect([last("WINNER").a?.id, last("WINNER").b?.id]).toEqual(["A", "C"]);
    expect([last("THIRD_PLACE").a?.id, last("THIRD_PLACE").b?.id]).toEqual(["D", "B"]);
  });
  it("after the first one only its loser", () => {
    const view = bracketView([round(1, 0, [game("A", "D", "WHITE_WIN", 1), game("B", "C", "NOT_PLAYED", 2)])], { koTotalRounds: 2, doubleElimination: false, thirdPlaceMatch: true });
    const third = view.sections.find((s) => s.kind === "THIRD_PLACE")!.columns[0].matches[0];
    expect([third.a?.id, third.b]).toEqual(["D", null]);
  });
});

it("the public bracket carries no id of the database and reads the same", () => {
  const view = bracketView([round(1, 0, [game("player-A", "player-D", "WHITE_WIN", 1), game("player-B", "player-C", "DRAW", 2)])], { koTotalRounds: 2, doubleElimination: false, thirdPlaceMatch: false });
  const shown = anonymousBracket(view);
  expect(JSON.stringify(shown).replaceAll("Spieler player-", "")).not.toContain("player-");
  const [m] = shown.sections[0].columns[0].matches;
  expect(m.winnerId).toBe(m.a?.id);
  expect(shown.sections[0].columns[1].matches[0].a?.id).toBe(m.a?.id);
});

describe("bids for Black", () => {
  const bids = (a: number, b: number) => [{ playerId: "A", seconds: a }, { playerId: "B", seconds: b }];
  const lot = () => 1 as const;
  it("the lower bid has Black with its time", () => {
    expect(bidOutcome(bids(240, 200), ["A", "B"], lot)).toEqual({ blackPlayerId: "B", blackSeconds: 200, byLot: false });
  });
  it("equal bids: the lot; one bid: nothing yet", () => {
    expect(bidOutcome(bids(200, 200), ["A", "B"], lot)).toEqual({ blackPlayerId: "B", blackSeconds: 200, byLot: true });
    expect(bidOutcome(bids(200, 200), ["A", "B"], () => 0)?.blackPlayerId).toBe("A");
    expect(bidOutcome([{ playerId: "A", seconds: 1 }], ["A", "B"], lot)).toBeNull();
  });
  it("up to the full time, not above", () => {
    expect([0, 1, 300, 301, 1.5].map((s) => isBidAllowed(s, 300))).toEqual([false, true, true, false, false]);
    expect(["3:45", "4", "4:60", "x", ""].map(parseClock)).toEqual([225, 240, null, null, null]);
    expect(clockText(245)).toBe("4:05");
  });
});
