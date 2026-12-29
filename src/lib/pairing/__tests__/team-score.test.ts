import { describe, it, expect } from "vitest";
import { boardWhiteIsHome, calculateTeamMatchScore } from "../team-score";

describe("calculateTeamMatchScore", () => {
  it("returns correct score when home plays white and wins", () => {
    const result = calculateTeamMatchScore(
      [
        { result: "WHITE_WIN", whitePlayerId: "h1", blackPlayerId: "a1" },
        { result: "DRAW", whitePlayerId: "a2", blackPlayerId: "h2" },
        { result: "BLACK_WIN", whitePlayerId: "h3", blackPlayerId: "a3" },
        { result: "WHITE_WIN", whitePlayerId: "a4", blackPlayerId: "h4" },
      ],
      new Set(["h1", "h2", "h3", "h4"])
    );
    // Board 1: h1 is white, WHITE_WIN → home=1, away=0
    // Board 2: h2 is black, DRAW → home=0.5, away=0.5
    // Board 3: h3 is white, BLACK_WIN → home=0, away=1
    // Board 4: h4 is black, WHITE_WIN → home=0, away=1
    // Total: home=1.5, away=2.5
    expect(result).toEqual({ homeScore: 1.5, awayScore: 2.5 });
  });

  it("returns correct score when all boards are draws", () => {
    const result = calculateTeamMatchScore(
      [
        { result: "DRAW", whitePlayerId: "h1", blackPlayerId: "a1" },
        { result: "DRAW", whitePlayerId: "a2", blackPlayerId: "h2" },
      ],
      new Set(["h1", "h2"])
    );
    expect(result).toEqual({ homeScore: 1, awayScore: 1 });
  });

  it("credits a forfeit draw (DRAW_FORFEIT) ½ board point to each team", () => {
    const result = calculateTeamMatchScore(
      [
        { result: "DRAW_FORFEIT", whitePlayerId: "h1", blackPlayerId: "a1" },
        { result: "WHITE_WIN", whitePlayerId: "a2", blackPlayerId: "h2" },
      ],
      new Set(["h1", "h2"])
    );
    expect(result).toEqual({ homeScore: 0.5, awayScore: 1.5 });
  });

  it("handles forfeits correctly", () => {
    const result = calculateTeamMatchScore(
      [
        {
          result: "WHITE_WIN_FORFEIT",
          whitePlayerId: "h1",
          blackPlayerId: "a1",
        },
        {
          result: "BLACK_WIN_FORFEIT",
          whitePlayerId: "h2",
          blackPlayerId: "a2",
        },
        {
          result: "DOUBLE_FORFEIT",
          whitePlayerId: "a3",
          blackPlayerId: "h3",
        },
      ],
      new Set(["h1", "h2", "h3"])
    );
    // h1 white forfeit win = 1, h2 white forfeit loss = 0, h3 is black in double forfeit = 0
    expect(result).toEqual({ homeScore: 1, awayScore: 1 });
  });

  it("handles NOT_PLAYED as 0-0", () => {
    const result = calculateTeamMatchScore(
      [{ result: "NOT_PLAYED", whitePlayerId: "h1", blackPlayerId: "a1" }],
      new Set(["h1"])
    );
    expect(result).toEqual({ homeScore: 0, awayScore: 0 });
  });
});

// altbach-day FINDING-15: a roster change after a played board must not move
// its point to the other team.
describe("boardWhiteIsHome", () => {
  const home = new Set(["h1", "h2"]);
  const away = new Set(["a1", "a2"]);

  it("the side recorded on the board wins over the rosters", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "a1", blackPlayerId: "h1", whiteIsHome: true }, home, away)).toBe(true);
    expect(boardWhiteIsHome({ whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: false }, home, away)).toBe(false);
  });

  it("without a recorded side: white on a roster, else black on a roster", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "h1", blackPlayerId: "a1" }, home, away)).toBe(true);
    expect(boardWhiteIsHome({ whitePlayerId: "a1", blackPlayerId: "h1", whiteIsHome: null }, home, away)).toBe(false);
    // White taken off the home roster: the away player on black still tells the side.
    expect(boardWhiteIsHome({ whitePlayerId: "gone", blackPlayerId: "a2" }, home, away)).toBe(true);
    expect(boardWhiteIsHome({ whitePlayerId: "gone", blackPlayerId: "h2" }, home, away)).toBe(false);
  });

  it("a board no roster knows: away, unless the match is a bye", () => {
    expect(boardWhiteIsHome({ whitePlayerId: "x", blackPlayerId: null }, home, away)).toBe(false);
    expect(boardWhiteIsHome({ whitePlayerId: "x", blackPlayerId: null }, home, away, true)).toBe(true);
  });
});

describe("calculateTeamMatchScore with recorded sides (FINDING-15)", () => {
  it("a home player removed from the roster after winning keeps the point with the home team", () => {
    const boards = [
      { result: "WHITE_WIN" as const, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { result: "DRAW" as const, whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
    ];
    // h1 is no longer on the home roster.
    expect(calculateTeamMatchScore(boards, new Set(["h2"]), new Set(["a1", "a2"]))).toEqual({ homeScore: 1.5, awayScore: 0.5 });
    // h1 moved to the away team: still home's point.
    expect(calculateTeamMatchScore(boards, new Set(["h2"]), new Set(["h1", "a1", "a2"]))).toEqual({ homeScore: 1.5, awayScore: 0.5 });
  });

  it("a forfeit board of the away team counts for the away team", () => {
    const boards = [{ result: "WHITE_WIN_FORFEIT" as const, whitePlayerId: "a4", blackPlayerId: null, whiteIsHome: false }];
    expect(calculateTeamMatchScore(boards, new Set(), new Set())).toEqual({ homeScore: 0, awayScore: 1 });
  });
});
