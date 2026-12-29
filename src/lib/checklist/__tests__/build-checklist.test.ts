/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { buildChecklist, type ChecklistPlayer, type ChecklistRound } from "../build-checklist";

function player(id: string, name: string, startingRank: number, rating = 1800): ChecklistPlayer {
  return { id, name, rating, startingRank };
}

function round(
  roundNumber: number,
  pairings: {
    whiteId: string;
    whiteName?: string;
    blackId: string | null;
    blackName?: string;
    result: string;
  }[],
): ChecklistRound {
  return {
    roundNumber,
    pairings: pairings.map((p) => ({
      whitePlayerId: p.whiteId,
      blackPlayerId: p.blackId,
      result: p.result as never,
      whitePlayer: { id: p.whiteId, name: p.whiteName ?? p.whiteId },
      blackPlayer: p.blackId ? { id: p.blackId, name: p.blackName ?? p.blackId } : null,
    })),
  };
}

describe("buildChecklist — empty inputs", () => {
  it("returns [] for no players and no rounds", () => {
    expect(buildChecklist([], [])).toEqual([]);
  });

  it("returns an entry with empty history/opponents and score 0 for a player with no rounds", () => {
    const [entry] = buildChecklist([player("p1", "Alice", 1)], []);
    expect(entry).toMatchObject({
      playerId: "p1",
      name: "Alice",
      rating: 1800,
      startingRank: 1,
      score: 0,
      colorHistory: [],
      opponents: [],
      floatStatus: null,
    });
  });

  it("pushes null history/opponent for a round the player wasn't paired in", () => {
    const rounds = [round(1, [{ whiteId: "other1", blackId: "other2", result: "DRAW" }])];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.colorHistory).toEqual([null]);
    expect(entry.opponents).toEqual([null]);
    expect(entry.score).toBe(0);
  });
});

describe("buildChecklist — white-perspective scoring and history", () => {
  it("accumulates score and colorHistory across rounds as white", () => {
    const rounds = [
      round(1, [{ whiteId: "p1", blackId: "p2", blackName: "Bob", result: "WHITE_WIN" }]),
      round(2, [{ whiteId: "p1", blackId: "p3", blackName: "Cara", result: "DRAW" }]),
    ];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.colorHistory).toEqual(["W", "W"]);
    expect(entry.score).toBe(1.5);
    expect(entry.opponents).toEqual([
      { name: "Bob", result: "1" },
      { name: "Cara", result: "0.5" },
    ]);
  });

  it("falls back to '?' for a missing black player name on a white-perspective row", () => {
    const rounds = [
      {
        roundNumber: 1,
        pairings: [
          {
            whitePlayerId: "p1",
            blackPlayerId: "p2",
            result: "WHITE_WIN" as never,
            whitePlayer: { id: "p1", name: "Alice" },
            blackPlayer: null, // corrupt/incomplete join data, blackPlayerId set but no record
          },
        ],
      },
    ];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.opponents).toEqual([{ name: "?", result: "1" }]);
  });
});

describe("buildChecklist — black-perspective scoring (regression: dceced2)", () => {
  // Table-driven: every GameResult a *non-bye* pairing (blackPlayerId set) can carry,
  // and what a black-seated player should score. DOUBLE_FORFEIT and NOT_PLAYED must
  // give black 0 — a prior bug used an inversion (`pointsForWhite === 1 ? 0 : 1`) that
  // incorrectly gave black 1 point when white scored 0 for these two results.
  const cases: { result: string; expectedScore: number; expectedResultStr: string }[] = [
    { result: "WHITE_WIN", expectedScore: 0, expectedResultStr: "0" },
    { result: "WHITE_WIN_FORFEIT", expectedScore: 0, expectedResultStr: "0" },
    { result: "BLACK_WIN", expectedScore: 1, expectedResultStr: "1" },
    { result: "BLACK_WIN_FORFEIT", expectedScore: 1, expectedResultStr: "1" },
    { result: "DRAW", expectedScore: 0.5, expectedResultStr: "0.5" },
    { result: "DOUBLE_FORFEIT", expectedScore: 0, expectedResultStr: "0" },
    { result: "NOT_PLAYED", expectedScore: 0, expectedResultStr: "0" },
  ];

  for (const { result, expectedScore, expectedResultStr } of cases) {
    it(`scores black correctly for ${result}`, () => {
      const rounds = [
        round(1, [{ whiteId: "opp", whiteName: "Opp", blackId: "p1", result }]),
      ];
      const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
      expect(entry.colorHistory).toEqual(["B"]);
      expect(entry.score).toBe(expectedScore);
      expect(entry.opponents).toEqual([{ name: "Opp", result: expectedResultStr }]);
    });
  }
});

describe("buildChecklist — bye handling", () => {
  const byeCases: { result: string; expectedScore: number; expectedResultStr: string }[] = [
    { result: "BYE", expectedScore: 1, expectedResultStr: "1" },
    { result: "HALF_POINT_BYE", expectedScore: 0.5, expectedResultStr: "0.5" },
    { result: "ZERO_POINT_BYE", expectedScore: 0, expectedResultStr: "0" },
  ];

  for (const { result, expectedScore, expectedResultStr } of byeCases) {
    it(`records a "bye" opponent and ${result} score`, () => {
      const rounds = [round(1, [{ whiteId: "p1", blackId: null, result }])];
      const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
      expect(entry.colorHistory).toEqual(["bye"]);
      expect(entry.opponents).toEqual([{ name: "bye", result: expectedResultStr }]);
      expect(entry.score).toBe(expectedScore);
    });
  }
});

describe("buildChecklist — float status", () => {
  it("is null when there are no rounds", () => {
    const [entry] = buildChecklist([player("p1", "Alice", 1)], []);
    expect(entry.floatStatus).toBeNull();
  });

  it("is null when the last round was a bye", () => {
    const rounds = [
      round(1, [{ whiteId: "p1", blackId: "p2", result: "WHITE_WIN" }]),
      round(2, [{ whiteId: "p1", blackId: null, result: "BYE" }]),
    ];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.floatStatus).toBeNull();
  });

  it("is null when the player wasn't paired in the last round", () => {
    const rounds = [
      round(1, [{ whiteId: "p1", blackId: "p2", result: "WHITE_WIN" }]),
      round(2, [{ whiteId: "other1", blackId: "other2", result: "DRAW" }]),
    ];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.floatStatus).toBeNull();
  });

  it("is null after only one round ever played (both scores before are 0)", () => {
    const rounds = [round(1, [{ whiteId: "p1", blackId: "p2", result: "WHITE_WIN" }])];
    const [entry] = buildChecklist([player("p1", "Alice", 1)], rounds);
    expect(entry.floatStatus).toBeNull();
  });

  it('is "down" when the player had more points than the opponent before the last round', () => {
    const rounds = [
      // Round 1: p1 beats p3 (p1: 1, p2: 0)
      round(1, [
        { whiteId: "p1", blackId: "p3", result: "WHITE_WIN" },
        { whiteId: "p2", blackId: "p4", result: "BLACK_WIN" },
      ]),
      // Round 2: p1 (1pt) paired against p2 (0pt) — p1 floated down
      round(2, [{ whiteId: "p1", blackId: "p2", result: "DRAW" }]),
    ];
    const players = [player("p1", "Alice", 1), player("p2", "Bob", 2)];
    const entries = buildChecklist(players, rounds);
    const p1 = entries.find((e) => e.playerId === "p1")!;
    expect(p1.floatStatus).toBe("down");
  });

  it('is "up" when the player had fewer points than the opponent before the last round', () => {
    const rounds = [
      round(1, [
        { whiteId: "p1", blackId: "p3", result: "WHITE_WIN" },
        { whiteId: "p2", blackId: "p4", result: "BLACK_WIN" },
      ]),
      round(2, [{ whiteId: "p2", blackId: "p1", result: "DRAW" }]),
    ];
    const players = [player("p1", "Alice", 1), player("p2", "Bob", 2)];
    const entries = buildChecklist(players, rounds);
    const p2 = entries.find((e) => e.playerId === "p2")!;
    expect(p2.floatStatus).toBe("up");
  });

  it("is null when both players had equal scores before the last round", () => {
    const rounds = [
      round(1, [
        { whiteId: "p1", blackId: "p3", result: "DRAW" },
        { whiteId: "p2", blackId: "p4", result: "DRAW" },
      ]),
      round(2, [{ whiteId: "p1", blackId: "p2", result: "WHITE_WIN" }]),
    ];
    const players = [player("p1", "Alice", 1), player("p2", "Bob", 2)];
    const entries = buildChecklist(players, rounds);
    const p1 = entries.find((e) => e.playerId === "p1")!;
    expect(p1.floatStatus).toBeNull();
  });
});

describe("buildChecklist — sorting and multi-player output", () => {
  it("sorts the returned entries by startingRank ascending, regardless of input order", () => {
    const players = [player("p3", "Cara", 3), player("p1", "Alice", 1), player("p2", "Bob", 2)];
    const entries = buildChecklist(players, []);
    expect(entries.map((e) => e.playerId)).toEqual(["p1", "p2", "p3"]);
  });

  it("computes independent histories for each player in the same round set", () => {
    const rounds = [round(1, [{ whiteId: "p1", blackId: "p2", result: "WHITE_WIN" }])];
    const players = [player("p1", "Alice", 1), player("p2", "Bob", 2)];
    const entries = buildChecklist(players, rounds);
    const p1 = entries.find((e) => e.playerId === "p1")!;
    const p2 = entries.find((e) => e.playerId === "p2")!;
    expect(p1.score).toBe(1);
    expect(p1.colorHistory).toEqual(["W"]);
    expect(p2.score).toBe(0);
    expect(p2.colorHistory).toEqual(["B"]);
  });
});
