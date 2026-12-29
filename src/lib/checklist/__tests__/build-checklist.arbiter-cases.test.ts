import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { buildChecklist, type ChecklistPlayer, type ChecklistRound } from "../build-checklist";

/**
 * The arbiter's control sheet (Kontrollblatt): per player the colours, the
 * opponents with the points scored against each, the running score and the
 * float of the last round. Scores follow the FIDE result table: win 1,
 * draw ½, loss 0; a forfeit win 1 / loss 0; double forfeit 0 for both; a
 * full-point bye 1, half-point bye ½, zero-point bye 0.
 */

const players: ChecklistPlayer[] = [
  { id: "a", name: "Ärzte, Anna", rating: 2100, startingRank: 1 },
  { id: "b", name: "van Berg, Bart", rating: 2000, startingRank: 2 },
  { id: "c", name: "Çelik, Can", rating: 1900, startingRank: 3 },
  { id: "d", name: "Иванов, Дмитрий", rating: 1800, startingRank: 4 },
  { id: "e", name: "Ek, Eva", rating: 0, startingRank: 5 },
];
const name = (id: string) => players.find((p) => p.id === id)!.name;

function game(w: string, b: string | null, result: GameResult) {
  return {
    whitePlayerId: w,
    blackPlayerId: b,
    result,
    whitePlayer: { id: w, name: name(w) },
    blackPlayer: b ? { id: b, name: name(b) } : null,
  };
}
const round = (roundNumber: number, ...pairings: ReturnType<typeof game>[]): ChecklistRound => ({ roundNumber, pairings });
const entry = (rows: ReturnType<typeof buildChecklist>, id: string) => rows.find((r) => r.playerId === id)!;

describe("one game, both sides of the sheet", () => {
  it.each<[GameResult, number, number]>([
    ["WHITE_WIN", 1, 0],
    ["BLACK_WIN", 0, 1],
    ["DRAW", 0.5, 0.5],
    ["WHITE_WIN_FORFEIT", 1, 0],
    ["BLACK_WIN_FORFEIT", 0, 1],
    ["DOUBLE_FORFEIT", 0, 0],
    ["DRAW_FORFEIT", 0.5, 0.5],
    ["NOT_PLAYED", 0, 0],
  ])("%s: white %d, black %d", (result, w, b) => {
    const rows = buildChecklist(players.slice(0, 2), [round(1, game("a", "b", result))]);
    expect(entry(rows, "a").score).toBe(w);
    expect(entry(rows, "b").score).toBe(b);
    expect(entry(rows, "a").opponents[0]).toEqual({ name: name("b"), result: String(w) });
    expect(entry(rows, "b").opponents[0]).toEqual({ name: name("a"), result: String(b) });
    expect(entry(rows, "a").colorHistory).toEqual(["W"]);
    expect(entry(rows, "b").colorHistory).toEqual(["B"]);
  });
});

describe("byes", () => {
  it.each<[GameResult, number]>([
    ["BYE", 1],
    ["HALF_POINT_BYE", 0.5],
    ["ZERO_POINT_BYE", 0],
  ])("%s is worth %d and shows as a bye", (result, pts) => {
    const rows = buildChecklist([players[0]], [round(1, game("a", null, result))]);
    expect(entry(rows, "a")).toMatchObject({ score: pts, colorHistory: ["bye"], opponents: [{ name: "bye", result: String(pts) }] });
  });

  it("a bye in round 1 (1 point) makes the next opponent float: player down, opponent up", () => {
    const rows = buildChecklist(players.slice(0, 3), [
      round(1, game("a", "b", "BLACK_WIN"), game("c", null, "BYE")),
      round(2, game("c", "a", "DRAW")),
    ]);
    expect(entry(rows, "c").floatStatus).toBe("down");
    expect(entry(rows, "a").floatStatus).toBe("up");
  });

  it("a half-point bye taken in the last round has no float", () => {
    const rows = buildChecklist(players.slice(0, 2), [round(1, game("a", "b", "WHITE_WIN")), round(2, game("b", null, "HALF_POINT_BYE"))]);
    expect(entry(rows, "b").floatStatus).toBeNull();
    expect(entry(rows, "b").score).toBe(0.5);
  });
});

describe("withdrawals and late entries", () => {
  const rounds = [
    round(1, game("a", "b", "WHITE_WIN"), game("c", "d", "DRAW")),
    round(2, game("b", "c", "BLACK_WIN"), game("d", "a", "BLACK_WIN")),
    round(3, game("a", "c", "DRAW"), game("e", "b", "WHITE_WIN")),
  ];
  const rows = buildChecklist(players, rounds);

  it("a player withdrawn after round 2 has an empty last column and keeps the points", () => {
    expect(entry(rows, "d").colorHistory).toEqual(["B", "W", null]);
    expect(entry(rows, "d").opponents[2]).toBeNull();
    expect(entry(rows, "d").score).toBe(0.5);
  });

  it("a late entrant from round 3 has empty first columns", () => {
    expect(entry(rows, "e").colorHistory).toEqual([null, null, "W"]);
    expect(entry(rows, "e").score).toBe(1);
  });

  it("the late entrant's float compares with 0 points before: b (0) vs e (0) → none", () => {
    expect(entry(rows, "e").floatStatus).toBeNull();
    expect(entry(rows, "b").floatStatus).toBeNull();
  });

  it("running scores by hand: a 2.5, b 0, c 2, d 0.5, e 1", () => {
    expect(rows.map((r) => [r.playerId, r.score])).toEqual([
      ["a", 2.5],
      ["b", 0],
      ["c", 2],
      ["d", 0.5],
      ["e", 1],
    ]);
  });

  it("invariant: points of all players = played rounds' points (1 per decided or drawn game)", () => {
    const total = rows.reduce((s, r) => s + r.score, 0);
    expect(total).toBe(6); // six games, each worth one point in total
  });

  it("the sheet is in starting-rank order whatever order the players are given", () => {
    expect(buildChecklist([...players].reverse(), rounds).map((r) => r.playerId)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("names with umlauts, particles and Cyrillic are shown as entered", () => {
    expect(entry(rows, "c").opponents.map((o) => o?.name)).toEqual([name("d"), name("b"), name("a")]);
  });
});

describe("floats in the last round", () => {
  it("leader meets a player with fewer points: leader down, other up", () => {
    const rows = buildChecklist(players.slice(0, 4), [
      round(1, game("a", "b", "WHITE_WIN"), game("c", "d", "WHITE_WIN")),
      round(2, game("a", "c", "DRAW"), game("b", "d", "DRAW")),
      round(3, game("a", "b", "DRAW"), game("c", "d", "DRAW")),
    ]);
    // Before round 3: a 1.5, b 0.5, c 1.5, d 0.5.
    expect(entry(rows, "a").floatStatus).toBe("down");
    expect(entry(rows, "b").floatStatus).toBe("up");
    expect(entry(rows, "c").floatStatus).toBe("down");
    expect(entry(rows, "d").floatStatus).toBe("up");
  });

  it("a forfeit win counts for the score before the last round", () => {
    const rows = buildChecklist(players.slice(0, 4), [
      round(1, game("a", "b", "BLACK_WIN_FORFEIT"), game("c", "d", "DOUBLE_FORFEIT")),
      round(2, game("b", "c", "DRAW")),
    ]);
    expect(entry(rows, "b").floatStatus).toBe("down");
    expect(entry(rows, "c").floatStatus).toBe("up");
  });

  it("a double forfeit in the last round still marks floats (both sides were paired)", () => {
    const rows = buildChecklist(players.slice(0, 4), [
      round(1, game("a", "b", "WHITE_WIN"), game("c", "d", "DRAW")),
      round(2, game("a", "c", "DOUBLE_FORFEIT")),
    ]);
    expect(entry(rows, "a").floatStatus).toBe("down");
    expect(entry(rows, "c").floatStatus).toBe("up");
  });

  it("a round with no pairings at all (round created, not yet paired) gives no floats", () => {
    const rows = buildChecklist(players.slice(0, 2), [round(1, game("a", "b", "WHITE_WIN")), round(2)]);
    expect(rows.every((r) => r.floatStatus === null)).toBe(true);
    expect(entry(rows, "a").colorHistory).toEqual(["W", null]);
  });
});
