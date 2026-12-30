// Arbiter cases: the result labels every printed report and the Excel export
// show (src/lib/reports/format.ts) and the report type catalogue.
//
// Expected values come from the convention documented in format.ts and the
// crosstable notation of SwissChess / FIDE crosstables: "1" win, "0" loss,
// "½" draw, "+" / "-" forfeit win / loss, a bye is shown as the points it
// gives, an unplayed game as an empty cell.
import { describe, expect, it } from "vitest";
import {
  REPORT_TYPES,
  formatResult,
  formatResultCompact,
  formatScore,
  formatTiebreak,
} from "../format";

const HALF = "½";

describe("formatResult — the result column of the results / pairings report", () => {
  it.each([
    ["WHITE_WIN", "1 - 0"],
    ["BLACK_WIN", "0 - 1"],
    ["DRAW", `${HALF} - ${HALF}`],
    ["WHITE_WIN_FORFEIT", "+ - -"],
    ["BLACK_WIN_FORFEIT", "- - +"],
    ["DOUBLE_FORFEIT", "- - -"],
    ["DRAW_FORFEIT", `${HALF}ff - ${HALF}ff`],
    ["BYE", "1 - bye"],
    ["HALF_POINT_BYE", `${HALF} - bye`],
    ["ZERO_POINT_BYE", "0 - bye"],
    ["NOT_PLAYED", ""],
  ])("%s prints %j", (result, label) => {
    expect(formatResult(result)).toBe(label);
  });

  it.each([
    ["lower-case result code (not a GameResult)", "white_win"],
    ["empty string", ""],
    ["a prototype key", "toString"],
    ["a prototype key (constructor)", "constructor"],
    ["a padded code", " WHITE_WIN"],
  ])("an unknown code (%s) prints an empty cell, never a crash or [object]", (_label, code) => {
    expect(formatResult(code)).toBe("");
  });

  it("a white win and a black win are mirror images of each other", () => {
    expect(formatResult("WHITE_WIN").split(" - ").reverse().join(" - ")).toBe(
      formatResult("BLACK_WIN"),
    );
    expect(formatResult("WHITE_WIN_FORFEIT").split(" - ").reverse().join(" - ")).toBe(
      formatResult("BLACK_WIN_FORFEIT"),
    );
  });
});

describe("formatResultCompact — one crosstable cell, from each side", () => {
  // [result, white sees, black sees]
  it.each([
    ["WHITE_WIN", "1", "0"],
    ["BLACK_WIN", "0", "1"],
    ["DRAW", HALF, HALF],
    ["WHITE_WIN_FORFEIT", "+", "-"],
    ["BLACK_WIN_FORFEIT", "-", "+"],
    ["DOUBLE_FORFEIT", "-", "-"],
    ["DRAW_FORFEIT", `${HALF}ff`, `${HALF}ff`],
    ["BYE", "1", "1"],
    ["HALF_POINT_BYE", HALF, HALF],
    ["ZERO_POINT_BYE", "0", "0"],
    ["NOT_PLAYED", "", ""],
  ])("%s: white %j, black %j", (result, white, black) => {
    expect(formatResultCompact(result, "white")).toBe(white);
    expect(formatResultCompact(result, "black")).toBe(black);
  });

  it.each(["toString", "hasOwnProperty", "__proto__", "", "UNKNOWN"])(
    "unknown code %j is an empty cell from both sides",
    (code) => {
      expect(formatResultCompact(code, "white")).toBe("");
      expect(formatResultCompact(code, "black")).toBe("");
    },
  );

  it("never shows a win on both sides of one decisive game", () => {
    for (const r of ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]) {
      const w = formatResultCompact(r, "white");
      const b = formatResultCompact(r, "black");
      const wins = [w, b].filter((s) => s === "1" || s === "+");
      expect(wins, r).toHaveLength(1);
    }
  });

  it("the compact symbol of a forfeit is never the over-the-board digit (no game was played)", () => {
    for (const r of ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT"]) {
      for (const side of ["white", "black"] as const) {
        expect(["1", "0"]).not.toContain(formatResultCompact(r, side));
      }
    }
  });
});

describe("formatScore — the points column", () => {
  it.each([
    [0, "0"],
    [0.5, "0.5"],
    [1, "1"],
    [4.5, "4.5"],
    [9, "9"],
    [10.5, "10.5"],
    [499, "499"],
    // 3-1-0 scoring (GAME_POINTS_3_1_0): whole numbers in the 20s
    [27, "27"],
    // 2-1-0 match points
    [14, "14"],
    // a manual points deduction (Player.pointsAdd) can bring a total below 0
    [-1, "-1"],
    [-0.5, "-0.5"],
    [-2.5, "-2.5"],
  ])("%d → %j", (value, label) => {
    expect(formatScore(value)).toBe(label);
  });

  it("a total built from 0.1-steps (float noise) still prints one decimal", () => {
    expect(formatScore(0.1 + 0.2)).toBe("0.3");
  });
});

describe("formatTiebreak — always two decimals", () => {
  it.each([
    [0, "0.00"],
    [12, "12.00"],
    [12.5, "12.50"],
    [6.25, "6.25"],
    [6.75, "6.75"],
    [100.5, "100.50"],
    // Average rating of opponents (ARO) is a large whole-ish number
    [2134.333333, "2134.33"],
    [1999.996, "2000.00"],
  ])("%d → %j", (value, label) => {
    expect(formatTiebreak(value)).toBe(label);
  });
});

describe("REPORT_TYPES — the catalogue of printable reports", () => {
  const keys = REPORT_TYPES.map((r) => r.key);

  it("has 23 report types with unique keys and labels", () => {
    expect(keys).toHaveLength(23);
    expect(new Set(keys).size).toBe(23);
    expect(new Set(REPORT_TYPES.map((r) => r.label)).size).toBe(23);
  });

  it("only the per-round reports ask for a round (pairings, results, standings, standings 2-col, game and match protocols)", () => {
    expect(REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key).sort()).toEqual(
      ["game-protocols", "match-protocols", "pairings", "results", "standings", "standings-2col"],
    );
  });

  it.each([
    "crosstable",
    "progress",
    "statistics",
    "starting-rank",
    "alphabetical",
    "prize-list",
    "rating-report",
    "it3",
  ] as const)("whole-tournament report %s never asks for a round", (key) => {
    expect(REPORT_TYPES.find((r) => r.key === key)?.roundSpecific).toBe(false);
  });

  it("the start lists come first, in the order an arbiter prints them before round 1", () => {
    expect(keys.slice(0, 4)).toEqual(["starting-rank", "alphabetical", "pairings", "results"]);
  });

  it("every key is kebab-case (used verbatim in ?type= and the bulk reports= parameter)", () => {
    for (const key of keys) expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("no key contains ':' or ',' (the bulk parameter's separators)", () => {
    for (const key of keys) {
      expect(key).not.toContain(":");
      expect(key).not.toContain(",");
    }
  });
});
