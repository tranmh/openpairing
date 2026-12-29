/**
 * Arbiter's view of the engine input built from the database: the points each
 * stored result is worth, the rating each player is seeded with, byes, the
 * announced-bye rows and the team virtual players. Expectations follow the
 * FIDE scoring (1 / ½ / 0, forfeits as decided, double forfeit 0 – 0) and the
 * sortingDisplay / unrated-policy rules documented in the source.
 */
import { describe, it, expect } from "vitest";
import type { GameResult, SortingDisplay } from "@/generated/prisma/client";
import {
  buildExcludedRoundPairings,
  computeTeamScore,
  effectiveByePoints,
  gameResultToBlackScore,
  gameResultToScore,
  getByeResult,
  getPlayerRating,
  playersToPairingInput,
  roundsToPastGames,
  teamRoundsToPastGames,
  teamsToPairingInput,
} from "../converter";

const ALL_RESULTS: GameResult[] = [
  "NOT_PLAYED",
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "BYE",
  "HALF_POINT_BYE",
  "ZERO_POINT_BYE",
];

describe("points per stored result (white | black)", () => {
  it.each<[GameResult, number, number]>([
    ["WHITE_WIN", 1, 0],
    ["BLACK_WIN", 0, 1],
    ["DRAW", 0.5, 0.5],
    ["WHITE_WIN_FORFEIT", 1, 0],
    ["BLACK_WIN_FORFEIT", 0, 1],
    ["DOUBLE_FORFEIT", 0, 0],
    ["DRAW_FORFEIT", 0.5, 0.5],
    ["NOT_PLAYED", 0, 0],
    ["BYE", 1, 0],
    ["HALF_POINT_BYE", 0.5, 0],
    ["ZERO_POINT_BYE", 0, 0],
  ])("%s → white %s, black %s", (r, w, b) => {
    expect(gameResultToScore(r)).toBe(w);
    expect(gameResultToBlackScore(r)).toBe(b);
  });

  it("no single game is worth more than one point in total", () => {
    for (const r of ALL_RESULTS) {
      expect(gameResultToScore(r) + gameResultToBlackScore(r)).toBeLessThanOrEqual(1);
    }
  });

  it("an unknown result value scores 0 for both (never crashes the pairing)", () => {
    const r = "SOMETHING_NEW" as GameResult;
    expect(gameResultToScore(r)).toBe(0);
    expect(gameResultToBlackScore(r)).toBe(0);
  });
});

describe("roundsToPastGames", () => {
  it("a bye row becomes a game with an empty black id and the bye value for white", () => {
    expect(
      roundsToPastGames([
        { pairings: [{ whitePlayerId: "a", blackPlayerId: null, result: "HALF_POINT_BYE" }] },
      ]),
    ).toEqual([[{ white: "a", black: "", result: 0.5, blackScore: 0 }]]);
  });

  it("keeps round order and board order", () => {
    const out = roundsToPastGames([
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
          { whitePlayerId: "c", blackPlayerId: "d", result: "BLACK_WIN" },
        ],
      },
      { pairings: [{ whitePlayerId: "d", blackPlayerId: "a", result: "DRAW" }] },
    ]);
    expect(out.map((r) => r.map((g) => g.white))).toEqual([["a", "c"], ["d"]]);
  });

  it("a round without any pairing is an empty round, not dropped (round count stays right)", () => {
    expect(roundsToPastGames([{ pairings: [] }, { pairings: [] }])).toEqual([[], []]);
  });

  it("a double forfeit is carried with an explicit blackScore 0 (non-zero-sum)", () => {
    const [[g]] = roundsToPastGames([
      { pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "DOUBLE_FORFEIT" }] },
    ]);
    expect(g.result).toBe(0);
    expect(g.blackScore).toBe(0);
  });
});

describe("getPlayerRating — which rating seeds the player", () => {
  it.each<[SortingDisplay, number, number, number]>([
    ["NATIONAL_RATING", 1800, 1900, 1800],
    ["NATIONAL_RATING", 0, 1900, 0],
    ["NATIONAL_RATING_ONLY", 0, 1900, 0],
    ["INTERNATIONAL_RATING", 1800, 1900, 1900],
    ["INTERNATIONAL_RATING", 1800, 0, 0],
    ["INTERNATIONAL_RATING_ONLY", 1800, 0, 0],
    ["INT_THEN_NAT_RATING", 1800, 1900, 1900],
    ["INT_THEN_NAT_RATING", 1800, 0, 1800],
    ["INT_THEN_NAT_RATING", 0, 0, 0],
    ["NAT_THEN_INT_RATING", 1800, 1900, 1800],
    ["NAT_THEN_INT_RATING", 0, 1900, 1900],
    ["NAT_THEN_INT_RATING", 0, 0, 0],
    ["RATING_MAX", 1800, 1900, 1900],
    ["RATING_MAX", 2100, 1900, 2100],
    ["RATING_MAX", 0, 0, 0],
  ])("%s with DWZ %i / Elo %i → %i", (sd, nat, int, expected) => {
    expect(getPlayerRating(nat, int, sd)).toBe(expected);
  });

  it("an unknown setting falls back to national-then-international", () => {
    expect(getPlayerRating(0, 2000, "BOGUS" as SortingDisplay)).toBe(2000);
    expect(getPlayerRating(1500, 2000, "BOGUS" as SortingDisplay)).toBe(1500);
  });
});

describe("playersToPairingInput", () => {
  const base = { ratingNational: 1600, ratingInternational: 1700 };

  it("keeps the starting order of the list it is given", () => {
    const out = playersToPairingInput(
      [
        { id: "z", ...base },
        { id: "a", ...base },
        { id: "m", ...base },
      ],
      "NATIONAL_RATING",
    );
    expect(out.map((p) => p.id)).toEqual(["z", "a", "m"]);
  });

  it("uses the round-1 snapshot, not the live rating that changed mid-event", () => {
    const [p] = playersToPairingInput(
      [{ id: "a", ratingNational: 1750, ratingInternational: 0, ratingNationalAtStart: 1600 }],
      "NATIONAL_RATING",
    );
    expect(p.rating).toBe(1600);
  });

  it("a snapshot of 0 (unrated at the start) lets a newly assigned rating count", () => {
    const [p] = playersToPairingInput(
      [{ id: "a", ratingNational: 1400, ratingInternational: 0, ratingNationalAtStart: 0 }],
      "NATIONAL_RATING",
    );
    expect(p.rating).toBe(1400);
  });

  it("BLANKET_DEFAULT replaces an unrated 0 with the configured default", () => {
    const [p] = playersToPairingInput(
      [{ id: "a", ratingNational: 0, ratingInternational: 0 }],
      "NAT_THEN_INT_RATING",
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1000 },
    );
    expect(p.rating).toBe(1000);
  });

  it("BLANKET_DEFAULT does not touch a rated player", () => {
    const [p] = playersToPairingInput(
      [{ id: "a", ratingNational: 900, ratingInternational: 0 }],
      "NAT_THEN_INT_RATING",
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1000 },
    );
    expect(p.rating).toBe(900);
  });

  it("SORT_TO_END leaves the unrated player at 0", () => {
    const [p] = playersToPairingInput(
      [{ id: "a", ratingNational: 0, ratingInternational: 0 }],
      "NAT_THEN_INT_RATING",
      { unratedHandling: "SORT_TO_END", unratedDefaultRating: 1000 },
    );
    expect(p.rating).toBe(0);
  });

  it("active: false marks the player withdrawn; active true / missing does not", () => {
    const out = playersToPairingInput(
      [
        { id: "a", ...base, active: false },
        { id: "b", ...base, active: true },
        { id: "c", ...base },
      ],
      "NATIONAL_RATING",
    );
    expect(out.map((p) => p.withdrawn ?? false)).toEqual([true, false, false]);
  });

  it("an empty field gives an empty engine input", () => {
    expect(playersToPairingInput([], "NATIONAL_RATING")).toEqual([]);
  });
});

describe("byes", () => {
  it.each([
    [1, "BYE"],
    [1.5, "BYE"],
    [0.5, "HALF_POINT_BYE"],
    [0.75, "HALF_POINT_BYE"],
    [0.49, "ZERO_POINT_BYE"],
    [0, "ZERO_POINT_BYE"],
    [-1, "ZERO_POINT_BYE"],
  ])("pointsForBye %s → %s", (pts, expected) => {
    expect(getByeResult(pts)).toBe(expected);
  });

  it.each([
    [1, "GAME_POINTS_1_HALF_0", 1],
    [0.5, "GAME_POINTS_1_HALF_0", 0.5],
    [1, "GAME_POINTS_3_1_0", 3],
    [0.5, "GAME_POINTS_3_1_0", 1],
    [1, "MATCH_POINTS_2_1_0", 2],
    [0, "GAME_POINTS_3_1_0", 0],
    [1, null, 1],
  ] as const)("a bye of %s under %s is worth %s in the standings", (v, sys, expected) => {
    expect(effectiveByePoints(v, sys)).toBe(expected);
  });

  it("announced byes get consecutive boards after the last game board", () => {
    const rows = buildExcludedRoundPairings({
      excludedPlayerIds: ["x", "y", "z"],
      startBoardNumber: 8,
      byeResult: "HALF_POINT_BYE",
      roundId: "r3",
    });
    expect(rows).toEqual([
      { boardNumber: 8, whitePlayerId: "x", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r3" },
      { boardNumber: 9, whitePlayerId: "y", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r3" },
      { boardNumber: 10, whitePlayerId: "z", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r3" },
    ]);
  });

  it("no announced byes → no rows", () => {
    expect(
      buildExcludedRoundPairings({ excludedPlayerIds: [], startBoardNumber: 1, byeResult: "BYE", roundId: "r" }),
    ).toEqual([]);
  });

  it("an announced zero-point bye keeps its zero result", () => {
    const [row] = buildExcludedRoundPairings({
      excludedPlayerIds: ["x"],
      startBoardNumber: 1,
      byeResult: "ZERO_POINT_BYE",
      roundId: "r",
    });
    expect(row.result).toBe("ZERO_POINT_BYE");
  });
});

describe("computeTeamScore — home team's match points", () => {
  it.each([
    [2.5, 1.5, "GAME_POINTS_1_HALF_0", 2.5],
    [2.5, 1.5, "MATCH_POINTS_2_1_0", 2],
    [2, 2, "MATCH_POINTS_2_1_0", 1],
    [1.5, 2.5, "MATCH_POINTS_2_1_0", 0],
    [3, 1, "GAME_POINTS_3_1_0", 3],
    [2, 2, "GAME_POINTS_3_1_0", 1],
    [0, 4, "GAME_POINTS_3_1_0", 0],
    [0, 0, "MATCH_POINTS_2_1_0", 0], // 0–0 (all boards double forfeit) is lost by both teams
  ] as const)("%s : %s under %s → %s", (h, a, sys, expected) => {
    expect(computeTeamScore(h, a, sys)).toBe(expected);
  });
});

describe("teamsToPairingInput — team as a virtual player", () => {
  const m = (board: number, nat: number) => ({
    boardNumber: board,
    player: { ratingNational: nat, ratingInternational: 0 },
  });

  it("averages only the boards that play (reserves beyond boardCount ignored)", () => {
    const [t] = teamsToPairingInput(
      [{ id: "T", members: [m(1, 2000), m(2, 1800), m(3, 1000), m(4, 1000), m(5, 2600)] }],
      4,
      "NATIONAL_RATING",
    );
    expect(t.rating).toBe(1450); // (2000+1800+1000+1000)/4
  });

  it("rounds the average half up", () => {
    const [t] = teamsToPairingInput(
      [{ id: "T", members: [m(1, 2001), m(2, 2000)] }],
      2,
      "NATIONAL_RATING",
    );
    expect(t.rating).toBe(2001); // 2000.5 → 2001
  });

  it("a team with no rostered player is rated 0 instead of NaN", () => {
    const [t] = teamsToPairingInput([{ id: "T", members: [] }], 4, "NATIONAL_RATING");
    expect(t.rating).toBe(0);
  });

  it("a short team (2 of 4 boards) averages over its 2 players", () => {
    const [t] = teamsToPairingInput(
      [{ id: "T", members: [m(1, 1900), m(2, 1700)] }],
      4,
      "NATIONAL_RATING",
    );
    expect(t.rating).toBe(1800);
  });

  it("an unrated member counts with the blanket default", () => {
    const [t] = teamsToPairingInput(
      [{ id: "T", members: [m(1, 2000), m(2, 0)] }],
      2,
      "NATIONAL_RATING",
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1000 },
    );
    expect(t.rating).toBe(1500);
  });

  it("a withdrawn team is flagged", () => {
    const [t] = teamsToPairingInput([{ id: "T", withdrawn: true, members: [] }], 4, "NATIONAL_RATING");
    expect(t.withdrawn).toBe(true);
  });
});

describe("teamRoundsToPastGames", () => {
  it("won / drawn / lost matches → 1 / 0.5 / 0 from the home side", () => {
    const [r] = teamRoundsToPastGames(
      [
        {
          teamPairings: [
            { homeTeamId: "A", awayTeamId: "B", homeScore: 3, awayScore: 1 },
            { homeTeamId: "C", awayTeamId: "D", homeScore: 2, awayScore: 2 },
            { homeTeamId: "E", awayTeamId: "F", homeScore: 0.5, awayScore: 3.5 },
          ],
        },
      ],
      1,
    );
    expect(r.map((g) => g.result)).toEqual([1, 0.5, 0]);
  });

  it("a bye uses the configured bye score whatever the board points", () => {
    const [r] = teamRoundsToPastGames(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: null, homeScore: 4, awayScore: 0 }] }],
      0.5,
    );
    expect(r).toEqual([{ white: "A", black: "", result: 0.5 }]);
  });

  it("a match won by half a board point is a win", () => {
    const [[g]] = teamRoundsToPastGames(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 2.5 }] }],
      1,
    );
    expect(g.result).toBe(0);
  });
});

// D2 / D3 for teams: a match a team did not come to reaches the engine as
// unplayed (C.04.2 Art. 3.4 / 3.5: no colour, the teams may meet again),
// like an individual forfeit.
describe("teamRoundsToPastGames — a match not come to is unplayed", () => {
  const played = { result: "WHITE_WIN", blackPlayerId: "x", whiteIsHome: true };
  const forfeitWonByHome = { result: "WHITE_WIN_FORFEIT", blackPlayerId: "x", whiteIsHome: true };
  const emptySeat = { result: "WHITE_WIN_FORFEIT", blackPlayerId: null, whiteIsHome: true };
  const one = (boardPairings: { result: string; blackPlayerId: string | null; whiteIsHome: boolean }[], homeScore = 2, awayScore = 0) =>
    teamRoundsToPastGames(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore, awayScore, boardPairings }] }],
      1,
    )[0][0];

  it("both teams at the board: played (no marker)", () => {
    expect(one([played, played]).unplayed).toBeUndefined();
  });

  it("B did not come (every board won by forfeit by A, B seated no one): unplayed, A's win kept", () => {
    const g = one([forfeitWonByHome, forfeitWonByHome]);
    expect(g).toMatchObject({ result: 1, blackScore: 0, unplayed: true });
  });

  it("B did not come, its boards empty seats: unplayed", () => {
    expect(one([emptySeat, emptySeat]).unplayed).toBe(true);
  });

  it("one board forfeited, one played: the teams met (no marker)", () => {
    expect(one([played, forfeitWonByHome]).unplayed).toBeUndefined();
  });

  it("0–0 without board rows (neither team came): unplayed, lost by both (D3)", () => {
    expect(one([], 0, 0)).toMatchObject({ result: 0, blackScore: 0, unplayed: true });
  });

  it("no boardPairings passed: no marker (callers without board rows)", () => {
    const [[g]] = teamRoundsToPastGames(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 0, awayScore: 0 }] }],
      1,
    );
    expect(g.unplayed).toBeUndefined();
  });
});
