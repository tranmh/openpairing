/**
 * Edge cases for the team-pairing helpers:
 *  - team-score: bye boards, unknown players
 *  - converter: teamRoundsToPastGames loss branch, teamsToPairingInput
 *    withdrawn flag / rounding / empty rosters
 *  - team-board-generator: rosters shorter than boardCount (current
 *    behavior: truncate — boards past the shorter roster are NOT generated;
 *    see the spec-conformance note in docs/qa/test-audit.md Batch 04)
 */
import { describe, it, expect } from "vitest";
import { calculateTeamMatchScore } from "../team-score";
import { teamsToPairingInput, teamRoundsToPastGames } from "../converter";
import { generateBoardPairings } from "../team-board-generator";

describe("calculateTeamMatchScore — edges", () => {
  it("credits a bye board (null black) fully to the home side", () => {
    const result = calculateTeamMatchScore(
      [{ result: "BYE", whitePlayerId: "h1", blackPlayerId: null }],
      new Set(["h1"])
    );
    expect(result).toEqual({ homeScore: 1, awayScore: 0 });
  });

  it("returns 0-0 for an empty board list", () => {
    expect(calculateTeamMatchScore([], new Set(["h1"]))).toEqual({
      homeScore: 0,
      awayScore: 0,
    });
  });

  it("treats a white player not in homePlayerIds as the away side", () => {
    // Mutation pin: flipping the isHomeWhite branch would award home the win.
    const result = calculateTeamMatchScore(
      [{ result: "WHITE_WIN", whitePlayerId: "someone-else", blackPlayerId: "h1" }],
      new Set(["h1"])
    );
    expect(result).toEqual({ homeScore: 0, awayScore: 1 });
  });
});

describe("teamRoundsToPastGames — loss branch", () => {
  it("maps a home loss to result 0 (mutation pin for the > / === chain)", () => {
    const result = teamRoundsToPastGames([
      {
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 1.5, awayScore: 2.5 },
        ],
      },
    ], 1);
    expect(result).toEqual([[{ white: "t1", black: "t2", result: 0, blackScore: 1 }]]);
  });

  it("returns an empty history for no rounds", () => {
    expect(teamRoundsToPastGames([], 1)).toEqual([]);
  });
});

describe("teamsToPairingInput — edges", () => {
  it("propagates the withdrawn flag onto the virtual player", () => {
    const teams = [
      {
        id: "t1",
        withdrawn: true,
        members: [
          { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
        ],
      },
      {
        id: "t2",
        members: [
          { boardNumber: 1, player: { ratingNational: 1800, ratingInternational: 0 } },
        ],
      },
    ];
    const result = teamsToPairingInput(teams, 1, "NATIONAL_RATING");
    expect(result).toEqual([
      { id: "t1", rating: 2000, withdrawn: true },
      { id: "t2", rating: 1800 },
    ]);
  });

  it("a reserve beyond boardCount moves up when nobody sits above it (the lineup's rule)", () => {
    const teams = [
      {
        id: "t1",
        members: [
          { boardNumber: 5, player: { ratingNational: 2400, ratingInternational: 0 } },
        ],
      },
    ];
    // boardCount 4 → the only member is the one the lineup seats (board 1):
    // the engine rates the team by who plays (seatableMembers).
    expect(teamsToPairingInput(teams, 4, "NATIONAL_RATING")).toEqual([
      { id: "t1", rating: 2400 },
    ]);
  });

  it("rounds the average rating to the nearest integer", () => {
    const teams = [
      {
        id: "t1",
        members: [
          { boardNumber: 1, player: { ratingNational: 2001, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2000, ratingInternational: 0 } },
        ],
      },
    ];
    // (2001 + 2000) / 2 = 2000.5 → rounds to 2001
    expect(teamsToPairingInput(teams, 2, "NATIONAL_RATING")).toEqual([
      { id: "t1", rating: 2001 },
    ]);
  });

  it("substitutes the blanket default for unrated members before averaging", () => {
    const teams = [
      {
        id: "t1",
        members: [
          { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 0, ratingInternational: 0 } },
        ],
      },
    ];
    const result = teamsToPairingInput(teams, 2, "NATIONAL_RATING", {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 1000,
    });
    // (2000 + 1000) / 2
    expect(result).toEqual([{ id: "t1", rating: 1500 }]);
  });
});

describe("generateBoardPairings — uneven rosters (current truncation behavior)", () => {
  const members = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      playerId: `${prefix}${i + 1}`,
      boardNumber: i + 1,
    }));

  it("stops at the shorter roster: no board pairing is generated for the surplus player", () => {
    // Home fields only 3 of 4 boards. Board 4 is NOT generated — the away
    // board-4 player silently gets no game (no forfeit row either). Pinned
    // as current behavior; see Batch 04 spec-conformance notes.
    const result = generateBoardPairings(members("h", 3), members("a", 4), 4, "WHITE", false);
    expect(result).toHaveLength(3);
    expect(result.map((b) => b.boardNumber)).toEqual([1, 2, 3]);
  });

  it("fills boards by roster position, not by declared boardNumber (gaps compress)", () => {
    // Home roster declares boards 1 and 3 (board 2 missing). The generator
    // indexes positionally after sorting, so the board-3 player is seated on
    // output board 2 against the away board-2 player.
    const home = [
      { playerId: "h1", boardNumber: 1 },
      { playerId: "h3", boardNumber: 3 },
    ];
    const result = generateBoardPairings(home, members("a", 2), 2, "WHITE", false);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "a2", blackPlayerId: "h3", whiteIsHome: false },
    ]);
  });

  it("returns an empty list when either roster is empty", () => {
    expect(generateBoardPairings([], members("a", 4), 4, "WHITE", false)).toEqual([]);
    expect(generateBoardPairings(members("h", 4), [], 4, "WHITE", false)).toEqual([]);
  });

  it("boardCount 0 generates nothing", () => {
    expect(generateBoardPairings(members("h", 2), members("a", 2), 0, "WHITE", false)).toEqual(
      []
    );
  });
});
