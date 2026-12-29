import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import {
  calculatePoints,
  calculateVictories,
  calculateGamesAsBlack,
  calculateManuallyInput,
  calculateRatingAvgOpponents,
} from "../simple";
import { calculateProgressiveScore } from "../progressive";
import { calculateDirectEncounter } from "../direct-encounter";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * First direct coverage for calculatePoints / calculateVictories /
 * calculateGamesAsBlack / calculateManuallyInput, plus untested edges of
 * calculateProgressiveScore (pointsAdd seed, unpaired rounds) and
 * calculateDirectEncounter (missing/singleton groups).
 */

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(
  id: string,
  rank: number,
  overrides: Partial<PlayerData> = {},
): PlayerData {
  return {
    id,
    name: id,
    ratingNational: 2000 - rank * 100,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
    ...overrides,
  };
}

describe("calculatePoints", () => {
  it("returns the context score including pointsAdd", () => {
    const players = [
      makePlayer("p1", 1, { pointsAdd: 1.5 }),
      makePlayer("p2", 2),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(calculatePoints(ctx, "p1")).toBe(2.5);
    expect(calculatePoints(ctx, "p2")).toBe(0);
  });

  it("returns 0 for an unknown player id", () => {
    const ctx = buildContext([makePlayer("p1", 1)], [], SETTINGS);
    expect(calculatePoints(ctx, "ghost")).toBe(0);
  });
});

describe("calculateVictories (GREATER_NUMBER_OF_VICTORIES)", () => {
  const players = [
    makePlayer("p1", 1),
    makePlayer("p2", 2),
    makePlayer("p3", 3),
    makePlayer("p4", 4),
  ];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        // over-the-board win as white → counts
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        // over-the-board win as black → counts
        { whitePlayerId: "p3", blackPlayerId: "p1", result: "BLACK_WIN" },
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        // forfeit win → does NOT count (non-forfeit wins only)
        { whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN_FORFEIT" },
      ],
    },
    {
      roundNumber: 4,
      pairings: [
        // full-point bye → does NOT count as a victory
        { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
      ],
    },
    {
      roundNumber: 5,
      pairings: [
        // draw → does NOT count
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
      ],
    },
  ];
  const ctx = buildContext(players, rounds, SETTINGS);

  it("counts only over-the-board wins (white + black), not forfeits/byes/draws", () => {
    expect(calculateVictories(ctx, "p1")).toBe(2);
  });

  it("does not credit the player for the opponent's wins", () => {
    expect(calculateVictories(ctx, "p2")).toBe(0);
    expect(calculateVictories(ctx, "p3")).toBe(0);
  });

  it("returns 0 with no rounds", () => {
    const empty = buildContext([makePlayer("p1", 1)], [], SETTINGS);
    expect(calculateVictories(empty, "p1")).toBe(0);
  });
});

describe("calculateGamesAsBlack (MOST_GAMES_AS_BLACK)", () => {
  it("counts games with the black pieces; byes and white games do not count", () => {
    const players = [makePlayer("p1", 1), makePlayer("p2", 2)];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p1", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p1", result: "BLACK_WIN" },
        ],
      },
      {
        roundNumber: 4,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(calculateGamesAsBlack(ctx, "p1")).toBe(2);
    expect(calculateGamesAsBlack(ctx, "p2")).toBe(1);
  });
});

describe("calculateManuallyInput (MANUALLY_INPUT)", () => {
  it("returns the player's rankCorrection value, including negatives", () => {
    const players = [
      makePlayer("p1", 1, { rankCorrection: 5 }),
      makePlayer("p2", 2, { rankCorrection: -2 }),
      makePlayer("p3", 3, { rankCorrection: null }),
    ];
    const ctx = buildContext(players, [], SETTINGS);
    expect(calculateManuallyInput(ctx, "p1")).toBe(5);
    expect(calculateManuallyInput(ctx, "p2")).toBe(-2);
    expect(calculateManuallyInput(ctx, "p3")).toBe(0);
  });

  it("returns 0 for an unknown player id", () => {
    const ctx = buildContext([], [], SETTINGS);
    expect(calculateManuallyInput(ctx, "ghost")).toBe(0);
  });
});

describe("calculateRatingAvgOpponents rounding", () => {
  it("rounds .5 averages up (Math.round semantics)", () => {
    const players = [
      makePlayer("p1", 1, { ratingNational: 1800 }),
      makePlayer("p2", 2, { ratingNational: 1501 }),
      makePlayer("p3", 3, { ratingNational: 1502 }),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // (1501 + 1502) / 2 = 1501.5 → 1502
    expect(calculateRatingAvgOpponents(ctx, "p1")).toBe(1502);
  });
});

describe("calculateProgressiveScore edges", () => {
  it("counts pointsAdd once, in the score after the last round", () => {
    const players = [
      makePlayer("p1", 1, { pointsAdd: 1 }),
      makePlayer("p2", 2),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // cumulative after R1 = 1; after R2 = 2 + 1 (added, belongs to no round) = 3 → progressive 4
    expect(calculateProgressiveScore(ctx, "p1")).toBe(4);
  });

  it("an unpaired round still accrues the current cumulative score", () => {
    const players = [
      makePlayer("p1", 1),
      makePlayer("p2", 2),
      makePlayer("p3", 3),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p3", blackPlayerId: "p1", result: "BLACK_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          // p3 not paired this round
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p3", blackPlayerId: "p2", result: "WHITE_WIN" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p3 cumulative: R1 0, R2 0 (unpaired, still counted), R3 1 → 1
    expect(calculateProgressiveScore(ctx, "p3")).toBe(1);
    // p1 cumulative: 1, 1.5, 1.5 (unpaired R3) → 4
    expect(calculateProgressiveScore(ctx, "p1")).toBe(4);
  });

  it("returns 0 with no rounds even when pointsAdd is set", () => {
    const players = [makePlayer("p1", 1, { pointsAdd: 2 })];
    const ctx = buildContext(players, [], SETTINGS);
    expect(calculateProgressiveScore(ctx, "p1")).toBe(0);
  });
});

describe("calculateDirectEncounter degenerate groups", () => {
  const players = [makePlayer("p1", 1), makePlayer("p2", 2)];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
    },
  ];
  const ctx = buildContext(players, rounds, SETTINGS);

  it("returns 0 without params (no group)", () => {
    expect(calculateDirectEncounter(ctx, "p1")).toBe(0);
  });

  it("returns 0 for a singleton group", () => {
    expect(
      calculateDirectEncounter(ctx, "p1", { groupPlayerIds: ["p1"] }),
    ).toBe(0);
  });

  it("counts only games against the tied group", () => {
    expect(
      calculateDirectEncounter(ctx, "p1", { groupPlayerIds: ["p1", "p2"] }),
    ).toBe(1);
  });
});
