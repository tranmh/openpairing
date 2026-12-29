import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import {
  getPlayerScore,
  getScoreForBlack,
  getScoreForWhite,
  isForfeit,
  isNonForfeitWin,
  pointsForOutcome,
} from "../score";

/**
 * What every result entered by the arbiter is worth to white and to black,
 * under each of the three points systems (win / draw / loss):
 *   1 / ½ / 0, 2 / 1 / 0 (match points), 3 / 1 / 0.
 */
const SCALES: [PairingsAccordingTo, number, number][] = [
  ["GAME_POINTS_1_HALF_0", 1, 0.5],
  ["MATCH_POINTS_2_1_0", 2, 1],
  ["GAME_POINTS_3_1_0", 3, 1],
];

// [result, white outcome, black outcome] — W win, D draw, L loss
const TABLE: [GameResult, "W" | "D" | "L", "W" | "D" | "L"][] = [
  ["WHITE_WIN", "W", "L"],
  ["BLACK_WIN", "L", "W"],
  ["DRAW", "D", "D"],
  ["WHITE_WIN_FORFEIT", "W", "L"],
  ["BLACK_WIN_FORFEIT", "L", "W"],
  ["DOUBLE_FORFEIT", "L", "L"],
  ["DRAW_FORFEIT", "D", "D"],
  ["BYE", "W", "L"],
  ["HALF_POINT_BYE", "D", "D"],
  ["ZERO_POINT_BYE", "L", "L"],
  ["NOT_PLAYED", "L", "L"],
];

const ROWS = SCALES.flatMap(([scale, win, draw]) =>
  TABLE.map(([result, w, b]) => {
    const v = (o: "W" | "D" | "L") => (o === "W" ? win : o === "D" ? draw : 0);
    return [scale, result, v(w), v(b)] as const;
  }),
);

describe("score — every result under every points system", () => {
  it.each(ROWS)("%s: %s gives white %d, black %d", (scale, result, white, black) => {
    expect(getScoreForWhite(result, scale)).toBe(white);
    expect(getScoreForBlack(result, scale)).toBe(black);
    expect(getPlayerScore(result, true, scale)).toBe(white);
    expect(getPlayerScore(result, false, scale)).toBe(black);
  });

  it.each([null, undefined])("a missing points system (%s) falls back to 1 / ½ / 0", (scale) => {
    expect(getScoreForWhite("WHITE_WIN", scale)).toBe(1);
    expect(getScoreForBlack("DRAW", scale)).toBe(0.5);
    expect(pointsForOutcome("draw", scale)).toBe(0.5);
  });

  it("a double forfeit is not zero-sum: neither side scores on any scale", () => {
    for (const [scale] of SCALES) {
      expect(getScoreForWhite("DOUBLE_FORFEIT", scale) + getScoreForBlack("DOUBLE_FORFEIT", scale)).toBe(0);
    }
  });

  it("a played game always hands out exactly one win's worth under 1/½/0", () => {
    for (const r of ["WHITE_WIN", "BLACK_WIN", "DRAW"] as GameResult[]) {
      expect(getScoreForWhite(r) + getScoreForBlack(r)).toBe(1);
    }
  });

  it("3/1/0 makes two draws worth less than one win", () => {
    const s: PairingsAccordingTo = "GAME_POINTS_3_1_0";
    expect(2 * getScoreForWhite("DRAW", s)).toBeLessThan(getScoreForWhite("WHITE_WIN", s));
  });
});

describe("isForfeit — results not played over the board", () => {
  it.each<[GameResult, boolean]>([
    ["WHITE_WIN", false],
    ["BLACK_WIN", false],
    ["DRAW", false],
    ["WHITE_WIN_FORFEIT", true],
    ["BLACK_WIN_FORFEIT", true],
    ["DOUBLE_FORFEIT", true],
    ["DRAW_FORFEIT", true],
    ["BYE", false],
    ["HALF_POINT_BYE", false],
    ["ZERO_POINT_BYE", false],
  ])("%s → %s", (result, expected) => {
    expect(isForfeit(result)).toBe(expected);
  });
});

describe("isNonForfeitWin — a win at the board for the given colour", () => {
  it.each<[GameResult, boolean, boolean]>([
    ["WHITE_WIN", true, true],
    ["WHITE_WIN", false, false],
    ["BLACK_WIN", false, true],
    ["BLACK_WIN", true, false],
    ["WHITE_WIN_FORFEIT", true, false],
    ["BLACK_WIN_FORFEIT", false, false],
    ["BYE", true, false],
    ["DRAW", true, false],
  ])("%s as white=%s → %s", (result, isWhite, expected) => {
    expect(isNonForfeitWin(result, isWhite)).toBe(expected);
  });
});
