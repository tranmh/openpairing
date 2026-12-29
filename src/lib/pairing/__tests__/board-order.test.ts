import { describe, it, expect } from "vitest";
import { teamScoringRule } from "@/lib/team/bye-points";
import {
  orderPairingsForDisplay,
  cumulativeDisplayScores,
  cumulativeTeamDisplayScores,
} from "../board-order";

interface TestPairing {
  white: string;
  black: string;
}
interface TestBye {
  player: string;
}
type Entry = TestPairing | TestBye;

const isBye = (p: Entry): p is TestBye =>
  (p as TestBye).player !== undefined;

const idsOf = (p: Entry): string[] =>
  isBye(p) ? [(p as TestBye).player] : [(p as TestPairing).white, (p as TestPairing).black];

type ScoreMap = Record<string, number>;
type RankMap = Record<string, number>;

function makeOpts(
  scores: ScoreMap,
  ranks: RankMap
) {
  return {
    idsOf,
    scoreOf: (id: string) => scores[id] ?? 0,
    rankOf: (id: string) => ranks[id] ?? Number.MAX_SAFE_INTEGER,
    isBye,
  };
}

describe("orderPairingsForDisplay", () => {
  it("puts the highest-scoring pairing on board 1", () => {
    const pairings: TestPairing[] = [
      { white: "c", black: "d" }, // scores 2, 2
      { white: "a", black: "b" }, // scores 4, 3
      { white: "e", black: "f" }, // scores 1, 0
    ];
    const scores = { a: 4, b: 3, c: 2, d: 2, e: 1, f: 0 };
    const ranks = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    expect(ordered.map((p) => [p.white, p.black])).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ]);
  });

  it("breaks score ties by better (lower) starting rank", () => {
    const pairings: TestPairing[] = [
      { white: "c", black: "d" }, // max score 5, min rank 30
      { white: "a", black: "b" }, // max score 5, min rank 10
    ];
    const scores = { a: 5, b: 4, c: 5, d: 4 };
    const ranks = { a: 10, b: 11, c: 30, d: 31 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    expect(ordered.map((p) => [p.white, p.black])).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("pushes byes to the last board even with a high score", () => {
    const pairings: Entry[] = [
      { player: "a" } as TestBye, // bye, score 6 (high) but should be last
      { white: "b", black: "c" }, // score 3
      { white: "d", black: "e" }, // score 1
    ];
    const scores = { a: 6, b: 3, c: 2, d: 1, e: 0 };
    const ranks = { a: 1, b: 2, c: 3, d: 4, e: 5 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    expect(ordered.map(idsOf)).toEqual([["b", "c"], ["d", "e"], ["a"]]);
  });

  it("orders multiple byes after all real pairings, byes among themselves by rank", () => {
    const pairings: Entry[] = [
      { player: "z" } as TestBye, // rank 9
      { white: "a", black: "b" },
      { player: "y" } as TestBye, // rank 3
    ];
    const scores = { a: 2, b: 1, y: 0, z: 0 };
    const ranks = { a: 1, b: 2, y: 3, z: 9 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    expect(ordered.map(idsOf)).toEqual([["a", "b"], ["y"], ["z"]]);
  });

  it("falls back to starting rank order when all scores are 0 (round 1)", () => {
    const pairings: TestPairing[] = [
      { white: "e", black: "f" }, // ranks 5, 10
      { white: "a", black: "f2" }, // ranks 1, 6
      { white: "c", black: "h" }, // ranks 3, 8
    ];
    const scores = {}; // all default to 0
    const ranks = { a: 1, c: 3, e: 5, f2: 6, h: 8, f: 10 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    // min rank per pairing: {a,f2}=1, {c,h}=3, {e,f}=5
    expect(ordered.map((p) => [p.white, p.black])).toEqual([
      ["a", "f2"],
      ["c", "h"],
      ["e", "f"],
    ]);
  });

  it("is a pure function — does not mutate the input array", () => {
    const pairings: TestPairing[] = [
      { white: "c", black: "d" },
      { white: "a", black: "b" },
    ];
    const snapshot = [...pairings];
    const scores = { a: 4, b: 3, c: 2, d: 2 };
    const ranks = { a: 1, b: 2, c: 3, d: 4 };
    orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    expect(pairings).toEqual(snapshot);
  });

  it("regression: a 3-point pairing gets a lower board number than a 1-point pairing", () => {
    // Reproduces the arbiter-reported bug where players with 1 point were
    // seated above players with 3 points because the score source omitted a
    // prior round that was not yet COMPLETED. Here we feed the CORRECT scores
    // (as produced by cumulativeDisplayScores) and assert the ordering.
    const pairings: TestPairing[] = [
      { white: "low1", black: "low2" }, // both on 1 point
      { white: "high1", black: "high2" }, // both on 3 points
    ];
    const scores = { high1: 3, high2: 3, low1: 1, low2: 1 };
    const ranks = { high1: 8, high2: 9, low1: 1, low2: 2 };
    const ordered = orderPairingsForDisplay(pairings, makeOpts(scores, ranks));
    // Despite the 1-point pairing having far better starting ranks, the
    // 3-point pairing must be seated first (board 1).
    expect(ordered.map((p) => [p.white, p.black])).toEqual([
      ["high1", "high2"],
      ["low1", "low2"],
    ]);
  });

  it("works without an isBye option (treats everything as a real pairing)", () => {
    const pairings: TestPairing[] = [
      { white: "c", black: "d" },
      { white: "a", black: "b" },
    ];
    const scores: ScoreMap = { a: 4, b: 3, c: 2, d: 2 };
    const ranks: RankMap = { a: 1, b: 2, c: 3, d: 4 };
    const ordered = orderPairingsForDisplay(pairings, {
      idsOf,
      scoreOf: (id: string) => scores[id] ?? 0,
      rankOf: (id: string) => ranks[id] ?? Number.MAX_SAFE_INTEGER,
    });
    expect(ordered.map((p) => [p.white, p.black])).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});

describe("cumulativeDisplayScores", () => {
  it("counts decided results from rounds regardless of round status", () => {
    // Two prior rounds with results entered. The key point: this helper does
    // not look at round.status — it just sums decided pairing results. The
    // caller is responsible for passing in every prior round with results,
    // including ones not yet COMPLETED.
    const rounds = [
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
          { whitePlayerId: "c", blackPlayerId: "d", result: "DRAW" },
        ],
      },
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "c", result: "BLACK_WIN" },
          { whitePlayerId: "b", blackPlayerId: "d", result: "WHITE_WIN" },
        ],
      },
    ];
    const scores = cumulativeDisplayScores(rounds);
    expect(scores.get("a")).toBe(1); // win + loss
    expect(scores.get("b")).toBe(1); // loss + win
    expect(scores.get("c")).toBe(1.5); // draw + win
    expect(scores.get("d")).toBe(0.5); // draw + loss
  });

  it("credits a bye to the white player only (no black opponent)", () => {
    const rounds = [
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: null, result: "BYE" },
          { whitePlayerId: "b", blackPlayerId: null, result: "HALF_POINT_BYE" },
        ],
      },
    ];
    const scores = cumulativeDisplayScores(rounds);
    expect(scores.get("a")).toBe(1);
    expect(scores.get("b")).toBe(0.5);
  });

  it("ignores undecided (NOT_PLAYED / null / empty) results", () => {
    const rounds = [
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "NOT_PLAYED" },
          { whitePlayerId: "c", blackPlayerId: "d", result: null },
          { whitePlayerId: "e", blackPlayerId: "f", result: "" },
          { whitePlayerId: "g", blackPlayerId: "h", result: "WHITE_WIN" },
        ],
      },
    ];
    const scores = cumulativeDisplayScores(rounds);
    // Undecided games contribute nothing — players are absent from the map.
    expect(scores.has("a")).toBe(false);
    expect(scores.has("c")).toBe(false);
    expect(scores.has("e")).toBe(false);
    expect(scores.get("g")).toBe(1);
    expect(scores.get("h")).toBe(0);
  });

  it("proves the bug: omitting a non-COMPLETED round flips seating", () => {
    // R1 COMPLETED, R2 PAIRED-with-results. If only the COMPLETED round is
    // counted, the leader after R2 looks like a 1-point player.
    const completedOnly = [
      {
        pairings: [
          { whitePlayerId: "leader", blackPlayerId: "x", result: "BLACK_WIN" },
          { whitePlayerId: "other", blackPlayerId: "y", result: "WHITE_WIN" },
        ],
      },
    ];
    const allWithResults = [
      ...completedOnly,
      {
        pairings: [
          { whitePlayerId: "leader", blackPlayerId: "z", result: "WHITE_WIN" },
          { whitePlayerId: "other", blackPlayerId: "w", result: "BLACK_WIN" },
        ],
      },
    ];
    const buggy = cumulativeDisplayScores(completedOnly);
    const fixed = cumulativeDisplayScores(allWithResults);
    // Buggy view: leader 0, other 1 — wrong seating.
    expect(buggy.get("leader") ?? 0).toBe(0);
    expect(buggy.get("other") ?? 0).toBe(1);
    // Fixed view: leader 1, other 1 — leader's R2 win now counts.
    expect(fixed.get("leader")).toBe(1);
    expect(fixed.get("other")).toBe(1);
  });
});

describe("cumulativeTeamDisplayScores", () => {
  it("the division's \"buli\" outcome (review finding 13): 4:4 on eight boards is a draw for both, 4.5:3 with a board open a win only for the team above half", () => {
    const rule = teamScoringRule({ pairingsAccordingTo: "MATCH_POINTS_2_1_0", boardCount: 8, leagueOutcomeHalfBoards: true });
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 4, awayScore: 4 },
          { homeTeamId: "C", awayTeamId: "D", homeScore: 4.5, awayScore: 3 },
          { homeTeamId: "E", awayTeamId: "F", homeScore: 3.5, awayScore: 3 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B", "C", "D", "E", "F"], 1, rule);
    expect(Object.fromEntries(s)).toEqual({ A: 0.5, B: 0.5, C: 1, D: 0, E: 0, F: 0 });
    // Without the rule E beats F.
    expect(cumulativeTeamDisplayScores(rounds, ["E", "F"]).get("E")).toBe(1);
  });

  it("credits a home win, draw, and loss correctly", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 5, awayScore: 3 },
          { homeTeamId: "C", awayTeamId: "D", homeScore: 4, awayScore: 4 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B", "C", "D"]);
    expect(s.get("A")).toBe(1); // win
    expect(s.get("B")).toBe(0); // loss
    expect(s.get("C")).toBe(0.5); // draw
    expect(s.get("D")).toBe(0.5); // draw
  });

  it("credits an away match win", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 6 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B"]);
    expect(s.get("A")).toBe(0);
    expect(s.get("B")).toBe(1);
  });

  it("credits a home-side bye", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: null, homeScore: 0, awayScore: 0 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A"]);
    expect(s.get("A")).toBe(1);
  });

  it("credits an away-side bye (regression: was previously dropped)", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: null, awayTeamId: "B", homeScore: 0, awayScore: 0 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["B"]);
    expect(s.get("B")).toBe(1);
  });

  it("awards nothing for an undecided (0-0) real match", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 0, awayScore: 0 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B"]);
    expect(s.get("A")).toBe(0);
    expect(s.get("B")).toBe(0);
  });

  it("accumulates across multiple rounds incl. an away bye", () => {
    const rounds = [
      {
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 5, awayScore: 3 },
        ],
      },
      {
        teamPairings: [
          { homeTeamId: null, awayTeamId: "A", homeScore: 0, awayScore: 0 },
        ],
      },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B"]);
    expect(s.get("A")).toBe(2); // R1 win + R2 away bye
    expect(s.get("B")).toBe(0);
  });
});
