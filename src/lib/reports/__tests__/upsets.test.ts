import { describe, expect, it } from "vitest";
import { upsetsOf, type UpsetGame, type UpsetPlayer } from "../upsets";

const p = (id: string, dwz: number, elo = 0, start: Partial<UpsetPlayer> = {}): UpsetPlayer => ({
  id, name: id, ratingNational: dwz, ratingInternational: elo, ratingNationalAtStart: null, ratingInternationalAtStart: null, ...start,
});
const g = (white: UpsetPlayer | null, black: UpsetPlayer | null, result: string, roundNumber = 1, board = 1): UpsetGame => ({
  id: `${roundNumber}/${board}`, roundNumber, round: String(roundNumber), board, result, white, black,
});

describe("upsetsOf", () => {
  it("games the lower rated won, the biggest difference first", () => {
    const list = upsetsOf([
      g(p("a", 1500), p("b", 1700), "WHITE_WIN", 1, 1),
      g(p("c", 2000), p("d", 1400), "BLACK_WIN", 2, 1),
      g(p("e", 1900), p("f", 1500), "WHITE_WIN", 2, 2),
      g(p("g", 1900), p("h", 1500), "DRAW", 2, 3),
    ]);
    expect(list.map((u) => [u.winner.name, u.difference, u.round])).toEqual([["d", 600, "2"], ["a", 200, "1"]]);
    expect(list[0].winner.white).toBe(false);
  });
  it("forfeits, byes and incomplete ratings are left out", () => {
    expect(upsetsOf([
      g(p("a", 1500), p("b", 1700), "WHITE_WIN_FORFEIT"),
      g(p("a", 1500), null, "WHITE_WIN"),
      g(p("a", 0), p("b", 1700), "WHITE_WIN"),
      g(p("a", 1500, 0), p("b", 0, 2000), "WHITE_WIN"),
    ])).toEqual([]);
  });
  it("the ratings of the start count, not a later correction", () => {
    const [u] = upsetsOf([g(p("a", 1900, 0, { ratingNationalAtStart: 1500 }), p("b", 1700), "WHITE_WIN")]);
    expect([u.winner.rating, u.difference]).toEqual([1500, 200]);
  });
  it("DWZ against DWZ; Elo where both have only that; an Elo tournament the other way round", () => {
    const pair = [g(p("a", 1500, 1600), p("b", 1700, 2000), "WHITE_WIN")];
    expect(upsetsOf(pair)[0]).toMatchObject({ kind: "DWZ", difference: 200 });
    expect(upsetsOf(pair, "ELO")[0]).toMatchObject({ kind: "ELO", difference: 400 });
    expect(upsetsOf([g(p("a", 0, 1600), p("b", 1700, 2000), "WHITE_WIN")])[0]).toMatchObject({ kind: "ELO", difference: 400 });
  });
});
