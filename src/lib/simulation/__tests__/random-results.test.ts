import { describe, expect, test } from "vitest";
import {
  DEFAULT_DRAW_RATE,
  createRng,
  expectedScore,
  fillRandomResults,
  isFillable,
  matchScores,
  type RandomGame,
} from "../random-results";

function games(n: number, extra: Partial<RandomGame> = {}): RandomGame[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `g${i}`,
    whiteRating: 2000,
    blackRating: 2000,
    result: "NOT_PLAYED" as const,
    hasBlack: true,
    ...extra,
  }));
}

function counts(results: { result: string }[]) {
  const c: Record<string, number> = {};
  for (const r of results) c[r.result] = (c[r.result] ?? 0) + 1;
  return c;
}

describe("createRng", () => {
  test("same seed, same sequence; another seed, another sequence; values in [0, 1)", () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const seqA = Array.from({ length: 50 }, () => a());
    const seqB = Array.from({ length: 50 }, () => b());
    const seqC = Array.from({ length: 50 }, () => c());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("fillRandomResults", () => {
  test("deterministic: same seed and input give the same results", () => {
    const input = games(40, { whiteRating: 1800, blackRating: 2100 });
    expect(fillRandomResults(input, { seed: 7 })).toEqual(fillRandomResults(input, { seed: 7 }));
    expect(fillRandomResults(input, { seed: 7 })).not.toEqual(fillRandomResults(input, { seed: 8 }));
  });

  test("does not use Math.random", () => {
    const original = Math.random;
    Math.random = () => {
      throw new Error("Math.random called");
    };
    try {
      expect(() => fillRandomResults(games(10), { seed: 1 })).not.toThrow();
    } finally {
      Math.random = original;
    }
  });

  test("fills only open games; byes and games with a result stay untouched", () => {
    const input: RandomGame[] = [
      { id: "open", whiteRating: 0, blackRating: 0, result: "NOT_PLAYED", hasBlack: true },
      { id: "done", whiteRating: 0, blackRating: 0, result: "DRAW", hasBlack: true },
      { id: "bye", whiteRating: 0, blackRating: 0, result: "BYE", hasBlack: false },
      { id: "byeOpen", whiteRating: 0, blackRating: 0, result: "NOT_PLAYED", hasBlack: false },
      { id: "half", whiteRating: 0, blackRating: 0, result: "HALF_POINT_BYE", hasBlack: true },
    ];
    expect(fillRandomResults(input, { seed: 3 }).map((w) => w.id)).toEqual(["open"]);
  });

  test("overwrite replaces results, never a bye", () => {
    const input: RandomGame[] = [
      { id: "done", whiteRating: 0, blackRating: 0, result: "DRAW", hasBlack: true },
      { id: "bye", whiteRating: 0, blackRating: 0, result: "BYE", hasBlack: false },
      { id: "zero", whiteRating: 0, blackRating: 0, result: "ZERO_POINT_BYE", hasBlack: true },
    ];
    expect(isFillable(input[0], true)).toBe(true);
    expect(fillRandomResults(input, { seed: 3, overwrite: true }).map((w) => w.id)).toEqual(["done"]);
  });

  test("draw rate: about the requested share of draws over many equal games", () => {
    const n = 4000;
    const c = counts(fillRandomResults(games(n), { seed: 11, drawRate: 0.3 }));
    expect(c.DRAW / n).toBeGreaterThan(0.27);
    expect(c.DRAW / n).toBeLessThan(0.33);
    // Equal ratings: white and black win about equally often.
    expect(Math.abs(c.WHITE_WIN - c.BLACK_WIN) / n).toBeLessThan(0.05);
    expect(c.WHITE_WIN_FORFEIT ?? 0).toBe(0);
    expect(DEFAULT_DRAW_RATE).toBeGreaterThan(0);
  });

  test("drawRate 0: no draws; drawRate 1: only draws", () => {
    expect(counts(fillRandomResults(games(300), { seed: 5, drawRate: 0 })).DRAW ?? 0).toBe(0);
    expect(counts(fillRandomResults(games(300), { seed: 5, drawRate: 1 }))).toEqual({ DRAW: 300 });
  });

  test("rating-aware: a 400-point favourite wins most decisive games", () => {
    const n = 3000;
    const c = counts(
      fillRandomResults(games(n, { whiteRating: 2400, blackRating: 2000 }), { seed: 9, drawRate: 0 }),
    );
    expect(expectedScore(2400, 2000)).toBe(0.92);
    expect(c.WHITE_WIN / n).toBeGreaterThan(0.87);
    // Unrated: even chances.
    expect(expectedScore(0, 2000)).toBe(0.5);
  });

  test("white's average score is FIDE's expectation, draws included; a lopsided game leaves less room for draws", () => {
    const n = 20000;
    for (const [white, black, e, draws] of [[2100, 2000, 0.64, 0.3], [2400, 2000, 0.92, 0.16], [2000, 2400, 0.08, 0.16]]) {
      const c = counts(fillRandomResults(games(n, { whiteRating: white, blackRating: black }), { seed: 17, drawRate: 0.3 }));
      expect(Math.abs(((c.WHITE_WIN ?? 0) + (c.DRAW ?? 0) / 2) / n - e)).toBeLessThan(0.01);
      expect(Math.abs((c.DRAW ?? 0) / n - draws)).toBeLessThan(0.01);
    }
  });

  test("stopWhenDecided: a decided best of 4 leaves its last games open, a level one is played out", () => {
    const match = Array.from({ length: 4 }, (_, i) => ({ ...games(1)[0], id: `g${i}`, match: { key: "m", aIsWhite: i % 2 === 0 } }));
    const won: RandomGame[] = [{ ...match[0], result: "WHITE_WIN" }, { ...match[1], result: "BLACK_WIN" }, { ...match[2], result: "WHITE_WIN" }, match[3]];
    expect(fillRandomResults(won, { seed: 1, stopWhenDecided: true })).toEqual([]);
    expect(fillRandomResults(won, { seed: 1 })).toHaveLength(1);
    expect(fillRandomResults(match, { seed: 1, drawRate: 1, stopWhenDecided: true })).toHaveLength(4);
  });

  test("forfeit rate: about that share of forfeit wins, default none", () => {
    const n = 4000;
    const c = counts(fillRandomResults(games(n), { seed: 13, forfeitRate: 0.1 }));
    const forfeits = (c.WHITE_WIN_FORFEIT ?? 0) + (c.BLACK_WIN_FORFEIT ?? 0);
    expect(forfeits / n).toBeGreaterThan(0.08);
    expect(forfeits / n).toBeLessThan(0.12);
  });

  test("knockout: no tied match when avoidTies is set, even with draws only", () => {
    // Two-game matches: A is white in game 1, black in game 2.
    const input: RandomGame[] = [];
    for (let m = 0; m < 200; m++) {
      input.push({ id: `m${m}g1`, whiteRating: 2000, blackRating: 2000, result: "NOT_PLAYED", hasBlack: true, match: { key: `s${m}`, aIsWhite: true } });
      input.push({ id: `m${m}g2`, whiteRating: 2000, blackRating: 2000, result: "NOT_PLAYED", hasBlack: true, match: { key: `s${m}`, aIsWhite: false } });
    }
    for (const drawRate of [0, 0.5, 1]) {
      const writes = fillRandomResults(input, { seed: 21, drawRate, avoidTies: true });
      const after = input.map((g) => ({ ...g, result: writes.find((w) => w.id === g.id)?.result ?? g.result }));
      for (const [, s] of matchScores(after)) expect(s.a).not.toBe(s.b);
    }
  });

  test("knockout: a tie the arbiter asked for (avoidTies false) can happen", () => {
    const input: RandomGame[] = Array.from({ length: 50 }, (_, m) => ({
      id: `m${m}`,
      whiteRating: 2000,
      blackRating: 2000,
      result: "NOT_PLAYED" as const,
      hasBlack: true,
      match: { key: `s${m}`, aIsWhite: true },
    }));
    const writes = fillRandomResults(input, { seed: 2, drawRate: 1, avoidTies: false });
    expect(writes.every((w) => w.result === "DRAW")).toBe(true);
  });

  test("knockout: a game already played counts toward the match; only a filled game is changed", () => {
    const input: RandomGame[] = [
      { id: "g1", whiteRating: 2000, blackRating: 2000, result: "WHITE_WIN", hasBlack: true, match: { key: "s1", aIsWhite: true } },
      { id: "g2", whiteRating: 2000, blackRating: 2000, result: "NOT_PLAYED", hasBlack: true, match: { key: "s1", aIsWhite: false } },
    ];
    for (let seed = 0; seed < 30; seed++) {
      const writes = fillRandomResults(input, { seed, drawRate: 0.9, avoidTies: true });
      expect(writes.map((w) => w.id)).toEqual(["g2"]);
      const after = [input[0], { ...input[1], result: writes[0].result }];
      const s = matchScores(after).get("s1")!;
      expect(s.a).not.toBe(s.b);
    }
  });

  test("team boards: a team knockout match (boards of both teams) is never level", () => {
    // Four boards; A's players are white on boards 1 and 3.
    const input: RandomGame[] = [1, 2, 3, 4].map((b) => ({
      id: `b${b}`,
      whiteRating: 2000,
      blackRating: 2000,
      result: "NOT_PLAYED" as const,
      hasBlack: true,
      match: { key: "slot1", aIsWhite: b % 2 === 1 },
    }));
    for (let seed = 0; seed < 50; seed++) {
      const writes = fillRandomResults(input, { seed, avoidTies: true });
      expect(writes).toHaveLength(4);
      const after = input.map((g) => ({ ...g, result: writes.find((w) => w.id === g.id)!.result }));
      const s = matchScores(after).get("slot1")!;
      expect(s.a + s.b).toBe(4);
      expect(s.a).not.toBe(s.b);
    }
  });

  test("rejects rates outside [0, 1]", () => {
    expect(() => fillRandomResults(games(1), { seed: 1, drawRate: 1.5 })).toThrow();
    expect(() => fillRandomResults(games(1), { seed: 1, forfeitRate: -0.1 })).toThrow();
  });
});
