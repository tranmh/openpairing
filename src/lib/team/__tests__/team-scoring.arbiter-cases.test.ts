/**
 * Arbiter cases for what a team match and a team bye are worth: board points
 * vs match points under the three scoring systems (`pairingsAccordingTo`),
 * the bye's match points (`matchPointsForBye`) and the outcome the Swiss
 * team engine counts for it.
 *
 * Rules: GAME_POINTS_1_HALF_0 = a match is worth its board points;
 * MATCH_POINTS_2_1_0 = 2 / 1 / 0 for a won / drawn / lost match;
 * GAME_POINTS_3_1_0 = 3 / 1 / 0 (src/lib/team/bye-points.ts). A board
 * result counts 1 / ½ / 0, a double forfeit or an unplayed board 0 for both.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  isValidTeamByeMatchPoints,
  matchPointValues,
  teamByeEngineScore,
  teamByeMatchPointChoices,
  type TeamScoring,
} from "../bye-points";
import { computeTeamScore, teamRoundsToPastGames } from "@/lib/pairing/converter";
import { boardWhiteIsHome, calculateTeamMatchScore } from "@/lib/pairing/team-score";

const SYSTEMS: TeamScoring[] = ["GAME_POINTS_1_HALF_0", "MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0"];

describe("matchPointValues", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", { win: 2, draw: 1, loss: 0 }],
    ["GAME_POINTS_3_1_0", { win: 3, draw: 1, loss: 0 }],
    ["GAME_POINTS_1_HALF_0", null],
  ] as const)("%s → %j", (s, v) => {
    expect(matchPointValues(s)).toEqual(v);
  });

  it("an unknown scoring string counts as board points (null)", () => {
    expect(matchPointValues("SOMETHING_ELSE" as TeamScoring)).toBeNull();
  });
});

describe("teamByeMatchPointChoices", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", 4, [0, 1, 2]],
    ["MATCH_POINTS_2_1_0", 1, [0, 1, 2]],
    ["MATCH_POINTS_2_1_0", 99, [0, 1, 2]],
    ["GAME_POINTS_3_1_0", 4, [0, 1, 3]],
    ["GAME_POINTS_3_1_0", 12, [0, 1, 3]],
    ["GAME_POINTS_1_HALF_0", 1, [0, 1]],
    ["GAME_POINTS_1_HALF_0", 6, [0, 1, 2, 3, 4, 5, 6]],
    ["GAME_POINTS_1_HALF_0", 0, [0]],
    ["GAME_POINTS_1_HALF_0", -2, [0]],
    ["GAME_POINTS_1_HALF_0", 3.7, [0, 1, 2, 3]],
  ] as const)("%s with %d boards → %j", (s, boards, expected) => {
    expect(teamByeMatchPointChoices(s, boards)).toEqual(expected);
  });
});

describe("isValidTeamByeMatchPoints", () => {
  it.each([
    [2, "MATCH_POINTS_2_1_0", 4, true],
    [3, "MATCH_POINTS_2_1_0", 4, false],
    [3, "GAME_POINTS_3_1_0", 4, true],
    [2, "GAME_POINTS_3_1_0", 4, false],
    [1, "GAME_POINTS_3_1_0", 4, true],
    [4, "GAME_POINTS_1_HALF_0", 4, true],
    [5, "GAME_POINTS_1_HALF_0", 4, false],
    [0.5, "GAME_POINTS_1_HALF_0", 4, false],
    [-1, "MATCH_POINTS_2_1_0", 4, false],
    [0, "GAME_POINTS_1_HALF_0", 0, true],
  ] as const)("%d under %s with %d boards → %s", (v, s, boards, expected) => {
    expect(isValidTeamByeMatchPoints(v, s, boards)).toBe(expected);
  });
});

describe("teamByeEngineScore", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", 0, 4, 0],
    ["MATCH_POINTS_2_1_0", 1, 4, 0.5],
    ["MATCH_POINTS_2_1_0", 2, 4, 1],
    ["MATCH_POINTS_2_1_0", 3, 4, 1],
    ["GAME_POINTS_3_1_0", 0, 4, 0],
    ["GAME_POINTS_3_1_0", 1, 4, 0.5],
    ["GAME_POINTS_3_1_0", 2, 4, 0.5],
    ["GAME_POINTS_3_1_0", 3, 4, 1],
    ["GAME_POINTS_1_HALF_0", 0, 4, 0],
    ["GAME_POINTS_1_HALF_0", 1, 4, 0],
    ["GAME_POINTS_1_HALF_0", 2, 4, 0.5],
    ["GAME_POINTS_1_HALF_0", 3, 4, 1],
    ["GAME_POINTS_1_HALF_0", 4, 4, 1],
    ["GAME_POINTS_1_HALF_0", 2, 5, 0],
    ["GAME_POINTS_1_HALF_0", 3, 5, 1],
    ["GAME_POINTS_1_HALF_0", 3, 6, 0.5],
    ["GAME_POINTS_1_HALF_0", 1, 1, 1],
    ["GAME_POINTS_1_HALF_0", 0, 1, 0],
    ["GAME_POINTS_1_HALF_0", 0, 0, 0],
  ] as const)("%s, %d points for the bye, %d boards → %d", (s, value, boards, expected) => {
    expect(teamByeEngineScore({ pairingsAccordingTo: s, matchPointsForBye: value, boardCount: boards })).toBe(expected);
  });

  it("an unknown scoring string is read as board points", () => {
    expect(teamByeEngineScore({ pairingsAccordingTo: "LEGACY", matchPointsForBye: 3, boardCount: 4 })).toBe(1);
  });

  it("is monotone: more points for the bye never count as a worse outcome", () => {
    for (const s of SYSTEMS) {
      for (const boards of [1, 2, 3, 4, 6, 8]) {
        let prev = -1;
        for (const value of teamByeMatchPointChoices(s, boards)) {
          const score = teamByeEngineScore({ pairingsAccordingTo: s, matchPointsForBye: value, boardCount: boards });
          expect(score).toBeGreaterThanOrEqual(prev);
          prev = score;
        }
      }
    }
  });

  it("the lowest choice is a lost match and the highest a won one under every system", () => {
    for (const s of SYSTEMS) {
      const choices = teamByeMatchPointChoices(s, 4);
      const at = (v: number) => teamByeEngineScore({ pairingsAccordingTo: s, matchPointsForBye: v, boardCount: 4 });
      expect(at(choices[0])).toBe(0);
      expect(at(choices[choices.length - 1])).toBe(1);
    }
  });
});

describe("computeTeamScore (match points of the home team)", () => {
  it.each([
    ["GAME_POINTS_1_HALF_0", 2.5, 1.5, 2.5],
    ["GAME_POINTS_1_HALF_0", 0, 4, 0],
    ["GAME_POINTS_1_HALF_0", 3, 0, 3],
    ["MATCH_POINTS_2_1_0", 2.5, 1.5, 2],
    ["MATCH_POINTS_2_1_0", 2, 2, 1],
    ["MATCH_POINTS_2_1_0", 1.5, 2.5, 0],
    ["MATCH_POINTS_2_1_0", 0.5, 0, 2],
    ["MATCH_POINTS_2_1_0", 4, 0, 2],
    ["GAME_POINTS_3_1_0", 2.5, 1.5, 3],
    ["GAME_POINTS_3_1_0", 3, 3, 1],
    ["GAME_POINTS_3_1_0", 1, 5, 0],
    ["GAME_POINTS_3_1_0", 3.5, 3, 3],
  ] as const)("%s %d–%d → %d", (s, h, a, expected) => {
    expect(computeTeamScore(h, a, s)).toBe(expected);
  });

  it("2/1/0: both teams' match points add up to 2 in every decided match", () => {
    for (const [h, a] of [[4, 0], [3, 1], [2, 2], [1.5, 2.5], [0, 4], [0.5, 0.5]]) {
      expect(computeTeamScore(h, a, "MATCH_POINTS_2_1_0") + computeTeamScore(a, h, "MATCH_POINTS_2_1_0")).toBe(2);
    }
  });

  it("3/1/0: a decisive match gives 3 in all, a drawn match 2", () => {
    expect(computeTeamScore(3, 1, "GAME_POINTS_3_1_0") + computeTeamScore(1, 3, "GAME_POINTS_3_1_0")).toBe(3);
    expect(computeTeamScore(2, 2, "GAME_POINTS_3_1_0") * 2).toBe(2);
  });

  it("1-½-0: the two teams share exactly the board points played", () => {
    expect(computeTeamScore(2.5, 1.5, "GAME_POINTS_1_HALF_0") + computeTeamScore(1.5, 2.5, "GAME_POINTS_1_HALF_0")).toBe(4);
  });

  it("a narrow win by half a board point is worth as much as a 4-0 under match points", () => {
    expect(computeTeamScore(2.5, 1.5, "MATCH_POINTS_2_1_0")).toBe(computeTeamScore(4, 0, "MATCH_POINTS_2_1_0"));
  });
});

type Board = { whitePlayerId: string; blackPlayerId: string | null; whiteIsHome?: boolean | null; result: GameResult };
const b = (white: string, black: string | null, whiteIsHome: boolean | null, result: GameResult): Board => ({
  whitePlayerId: white,
  blackPlayerId: black,
  whiteIsHome,
  result,
});

describe("calculateTeamMatchScore — board points of a match", () => {
  it("alternating colours, mixed results: 2½–1½ for the home team", () => {
    const boards = [
      b("h1", "a1", true, "WHITE_WIN"),
      b("a2", "h2", false, "DRAW"),
      b("h3", "a3", true, "BLACK_WIN"),
      b("a4", "h4", false, "BLACK_WIN"),
    ];
    expect(calculateTeamMatchScore(boards, new Set())).toEqual({ homeScore: 2.5, awayScore: 1.5 });
  });

  it("a forfeit won by Black sitting for home goes to home", () => {
    const boards = [b("h1", "a1", true, "WHITE_WIN_FORFEIT"), b("a2", "h2", false, "BLACK_WIN_FORFEIT")];
    expect(calculateTeamMatchScore(boards, new Set())).toEqual({ homeScore: 2, awayScore: 0 });
  });

  it("double forfeits on every board: 0–0", () => {
    const boards = [b("h1", "a1", true, "DOUBLE_FORFEIT"), b("a2", "h2", false, "DOUBLE_FORFEIT")];
    expect(calculateTeamMatchScore(boards, new Set())).toEqual({ homeScore: 0, awayScore: 0 });
  });

  it("a match in progress counts only the boards already decided", () => {
    const boards = [
      b("h1", "a1", true, "WHITE_WIN"),
      b("a2", "h2", false, "NOT_PLAYED"),
      b("h3", "a3", true, "NOT_PLAYED"),
      b("a4", "h4", false, "DRAW"),
    ];
    expect(calculateTeamMatchScore(boards, new Set())).toEqual({ homeScore: 1.5, awayScore: 0.5 });
  });

  it("a forfeit draw (DRAW_FORFEIT) is ½ to each team", () => {
    expect(calculateTeamMatchScore([b("a1", "h1", false, "DRAW_FORFEIT")], new Set())).toEqual({ homeScore: 0.5, awayScore: 0.5 });
  });

  it("the forfeit row of a short home team (away White, no Black) scores for the away team", () => {
    expect(calculateTeamMatchScore([b("a4", null, false, "WHITE_WIN_FORFEIT")], new Set())).toEqual({ homeScore: 0, awayScore: 1 });
  });

  it("a team bye on 4 boards at a full point each: 4 for the home team", () => {
    const boards = ["p1", "p2", "p3", "p4"].map((p) => b(p, null, true, "BYE"));
    expect(calculateTeamMatchScore(boards, new Set()).homeScore).toBe(4);
  });

  it("decided boards share exactly one point each (double forfeit and unplayed excluded)", () => {
    const results: GameResult[] = ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DRAW_FORFEIT"];
    const boards = results.map((r, i) => b(`w${i}`, `b${i}`, i % 2 === 0, r));
    const { homeScore, awayScore } = calculateTeamMatchScore(boards, new Set());
    expect(homeScore + awayScore).toBe(results.length);
  });

  it("without a recorded side, the rosters decide (old rows)", () => {
    const boards = [b("a1", "h1", null, "WHITE_WIN"), b("h2", "a2", null, "WHITE_WIN")];
    expect(calculateTeamMatchScore(boards, new Set(["h1", "h2"]), new Set(["a1", "a2"]))).toEqual({ homeScore: 1, awayScore: 1 });
  });

  it("the recorded side wins over a later roster change (player moved to the other team)", () => {
    const boards = [b("x", "a1", true, "WHITE_WIN")];
    // x now appears on the away roster: the point stays with the home team.
    expect(calculateTeamMatchScore(boards, new Set(), new Set(["x", "a1"]))).toEqual({ homeScore: 1, awayScore: 0 });
  });
});

describe("boardWhiteIsHome", () => {
  it("no recorded side, no roster knows either player: away (not a bye)", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "?", blackPlayerId: "??" }, new Set())).toBe(false);
  });

  it("no recorded side, a bye board nobody knows: home", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "?", blackPlayerId: null }, new Set(), new Set(), true)).toBe(true);
  });

  it("no recorded side, Black on the home roster: White is away", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "?", blackPlayerId: "h" }, new Set(["h"]))).toBe(false);
  });

  it("no recorded side, Black on the away roster: White is home", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "?", blackPlayerId: "a" }, new Set(), new Set(["a"]))).toBe(true);
  });

  it("a recorded false is kept even when White is on the home roster", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "h", blackPlayerId: "a", whiteIsHome: false }, new Set(["h"]))).toBe(false);
  });
});

describe("teamRoundsToPastGames (the Swiss team engine's history)", () => {
  const tp = (h: string, a: string | null, hs: number, as: number) => ({ homeTeamId: h, awayTeamId: a, homeScore: hs, awayScore: as });

  it.each([
    [3, 1, 1],
    [2.5, 1.5, 1],
    [2, 2, 0.5],
    [1, 3, 0],
  ])("a %d–%d match is the home team's %d", (hs, as, expected) => {
    expect(teamRoundsToPastGames([{ teamPairings: [tp("A", "B", hs, as)] }], 1)[0][0].result).toBe(expected);
  });

  it.each([0, 0.5, 1])("a bye counts as the outcome given (%d), whatever its board points", (byeScore) => {
    const [[g]] = teamRoundsToPastGames([{ teamPairings: [tp("A", null, 4, 0)] }], byeScore);
    expect(g).toEqual({ white: "A", black: "", result: byeScore });
  });

  it("keeps rounds and matches in order", () => {
    const h = teamRoundsToPastGames(
      [
        { teamPairings: [tp("A", "B", 3, 1), tp("C", "D", 2, 2)] },
        { teamPairings: [tp("D", "A", 0, 4), tp("B", null, 4, 0)] },
      ],
      0,
    );
    expect(h.map((r) => r.map((g) => `${g.white}-${g.black}:${g.result}`))).toEqual([
      ["A-B:1", "C-D:0.5"],
      ["D-A:0", "B-:0"],
    ]);
  });

  it("a match decided by half a board point is a full win for the engine", () => {
    expect(teamRoundsToPastGames([{ teamPairings: [tp("A", "B", 0.5, 0)] }], 0)[0][0].result).toBe(1);
  });
});
