/**
 * Arbiter cases for the seeded random results of a test copy
 * (docs/plans/arbiter-flexibility.md, Phase 6): the arbiter fills a round
 * with one click and must get the same round again with the same seed,
 * results that follow the Elo expectation, the draw / forfeit share asked
 * for, byes untouched, and no knockout match left level.
 *
 * Expected values are worked out by hand from the Elo formula
 * E = 1 / (1 + 10^((Rb − Ra) / 400)) and the documented rules of
 * random-results.ts, never copied from a run.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  DEFAULT_DRAW_RATE,
  DEFAULT_FORFEIT_RATE,
  createRng,
  expectedScore,
  fillRandomResults,
  isFillable,
  matchScores,
  resultPoints,
  type RandomGame,
} from "../random-results";

const ALL_RESULTS: GameResult[] = [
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
  "NOT_PLAYED",
];

function game(id: string, over: Partial<RandomGame> = {}): RandomGame {
  return { id, whiteRating: 2000, blackRating: 2000, result: "NOT_PLAYED", hasBlack: true, ...over };
}

function many(n: number, over: Partial<RandomGame> = {}): RandomGame[] {
  return Array.from({ length: n }, (_, i) => game(`g${i}`, over));
}

function tally(writes: { result: GameResult }[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const w of writes) c[w.result] = (c[w.result] ?? 0) + 1;
  return c;
}

function applyWrites(games: readonly RandomGame[], writes: { id: string; result: GameResult }[]): RandomGame[] {
  const byId = new Map(writes.map((w) => [w.id, w.result]));
  return games.map((g) => ({ ...g, result: byId.get(g.id) ?? g.result }));
}

/** A two-game knockout match per key: side A white in game 1, black in game 2. */
function twoGameMatches(count: number, over: Partial<RandomGame> = {}): RandomGame[] {
  const out: RandomGame[] = [];
  for (let m = 0; m < count; m++) {
    out.push(game(`m${m}a`, { match: { key: `s${m}`, aIsWhite: true }, ...over }));
    out.push(game(`m${m}b`, { match: { key: `s${m}`, aIsWhite: false }, ...over }));
  }
  return out;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

describe("defaults an arbiter gets without touching the dialog", () => {
  it("draw rate 30 %, no forfeits", () => {
    expect(DEFAULT_DRAW_RATE).toBe(0.3);
    expect(DEFAULT_FORFEIT_RATE).toBe(0);
  });

  it("no forfeit result ever appears when the forfeit rate is left at its default", () => {
    const c = tally(fillRandomResults(many(2000), { seed: 99 }));
    expect(c.WHITE_WIN_FORFEIT ?? 0).toBe(0);
    expect(c.BLACK_WIN_FORFEIT ?? 0).toBe(0);
  });

  it("only WHITE_WIN, BLACK_WIN and DRAW are produced without forfeits (never a bye, never DOUBLE_FORFEIT)", () => {
    const results = new Set(fillRandomResults(many(1000), { seed: 5 }).map((w) => w.result));
    for (const r of results) expect(["WHITE_WIN", "BLACK_WIN", "DRAW"]).toContain(r);
  });
});

// ─── The PRNG ────────────────────────────────────────────────────────────────

describe("createRng (mulberry32)", () => {
  const take = (rng: () => number, n: number) => Array.from({ length: n }, () => rng());

  it("seed 0 is a valid seed and yields values in [0, 1)", () => {
    for (const v of take(createRng(0), 500)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("the seed is taken modulo 2^32: 2^32 repeats seed 0", () => {
    expect(take(createRng(2 ** 32), 20)).toEqual(take(createRng(0), 20));
  });

  it("the largest seed the dialog allows (4294967295) equals seed −1 (two's complement)", () => {
    expect(take(createRng(4294967295), 20)).toEqual(take(createRng(-1), 20));
  });

  it("a fractional seed is truncated: 7.9 repeats seed 7", () => {
    expect(take(createRng(7.9), 20)).toEqual(take(createRng(7), 20));
  });

  it("consecutive seeds give different sequences (no seed collision for 1, 2, 3)", () => {
    const a = take(createRng(1), 10);
    const b = take(createRng(2), 10);
    const c = take(createRng(3), 10);
    expect(a).not.toEqual(b);
    expect(b).not.toEqual(c);
  });

  it("two generators with the same seed are independent objects but identical streams", () => {
    const r1 = createRng(123);
    const r2 = createRng(123);
    r1();
    r1();
    // r2 is not advanced by r1.
    expect(r2()).toBe(createRng(123)());
  });

  it("the stream is roughly uniform: mean of 20 000 draws within 0.5 ± 0.01", () => {
    const xs = take(createRng(2024), 20000);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.01);
  });

  it("each decile gets about a tenth of 20 000 draws", () => {
    const xs = take(createRng(77), 20000);
    const bins = new Array(10).fill(0);
    for (const x of xs) bins[Math.floor(x * 10)]++;
    for (const b of bins) expect(Math.abs(b - 2000)).toBeLessThan(200);
  });
});

// ─── Elo expectation ─────────────────────────────────────────────────────────

describe("expectedScore (Elo)", () => {
  it.each([
    [2000, 2000, 0.5],
    [2400, 2000, 1 / 1.1], // diff 400 → 10^-1
    [2000, 2400, 1 / 11], // diff -400 → 10^1
    [2200, 2000, 1 / (1 + 10 ** -0.5)], // 0.7597…
    [2100, 2000, 1 / (1 + 10 ** -0.25)], // 0.6400…
    [1200, 2800, 1 / (1 + 10 ** 4)], // 1600 points: practically zero
  ])("white %i vs black %i → %f", (w, b, e) => {
    expect(expectedScore(w, b)).toBeCloseTo(e, 10);
  });

  it.each([
    [0, 2000],
    [2000, 0],
    [0, 0],
    [-100, 1800],
    [1800, -1],
    [Number.NaN, 1800],
    [1800, Number.NaN],
  ])("unrated or invalid rating (%s vs %s) → even chances 0.5", (w, b) => {
    expect(expectedScore(w, b)).toBe(0.5);
  });

  it("a rating of 1 counts as rated (only ≤ 0 is unrated)", () => {
    expect(expectedScore(1, 401)).toBeCloseTo(1 / 11, 10);
  });

  it("white's and black's expectations add up to 1 for any pair of rated players", () => {
    const rng = createRng(3);
    for (let i = 0; i < 50; i++) {
      const a = 1000 + Math.floor(rng() * 1800);
      const b = 1000 + Math.floor(rng() * 1800);
      expect(expectedScore(a, b) + expectedScore(b, a)).toBeCloseTo(1, 12);
    }
  });

  it("is strictly increasing in white's rating", () => {
    let last = -1;
    for (let r = 1000; r <= 2800; r += 100) {
      const e = expectedScore(r, 2000);
      expect(e).toBeGreaterThan(last);
      last = e;
    }
  });
});

// ─── Which games are filled ──────────────────────────────────────────────────

describe("isFillable", () => {
  it.each(ALL_RESULTS.map((r) => [r]))("%s without overwrite: only NOT_PLAYED is open", (result) => {
    expect(isFillable(game("g", { result }))).toBe(result === "NOT_PLAYED");
  });

  it.each(ALL_RESULTS.map((r) => [r]))("%s with overwrite: everything but a bye result", (result) => {
    const bye = result === "BYE" || result === "HALF_POINT_BYE" || result === "ZERO_POINT_BYE";
    expect(isFillable(game("g", { result }), true)).toBe(!bye);
  });

  it("a bye row (no black player) is never filled, even NOT_PLAYED with overwrite", () => {
    expect(isFillable(game("g", { hasBlack: false }), true)).toBe(false);
    expect(isFillable(game("g", { hasBlack: false, result: "WHITE_WIN" }), true)).toBe(false);
  });
});

// ─── Points of a result ──────────────────────────────────────────────────────

describe("resultPoints", () => {
  it.each([
    ["WHITE_WIN", 1, 0],
    ["WHITE_WIN_FORFEIT", 1, 0],
    ["BYE", 1, 0],
    ["BLACK_WIN", 0, 1],
    ["BLACK_WIN_FORFEIT", 0, 1],
    ["DRAW", 0.5, 0.5],
    ["DRAW_FORFEIT", 0.5, 0.5],
    ["HALF_POINT_BYE", 0.5, 0],
    ["ZERO_POINT_BYE", 0, 0],
    ["DOUBLE_FORFEIT", 0, 0],
  ] as const)("%s → white %f, black %f", (result, white, black) => {
    expect(resultPoints(result)).toEqual({ white, black });
  });

  it("NOT_PLAYED has no points yet (null, not 0–0)", () => {
    expect(resultPoints("NOT_PLAYED")).toBeNull();
  });

  it("a played game (win / loss / draw, also by forfeit) always hands out exactly one point", () => {
    for (const r of ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DRAW_FORFEIT"] as const) {
      const p = resultPoints(r)!;
      expect(p.white + p.black).toBe(1);
    }
  });
});

// ─── Match scores of a knockout round ────────────────────────────────────────

describe("matchScores", () => {
  it("games without a match key are not scored", () => {
    expect(matchScores([game("a", { result: "WHITE_WIN" })]).size).toBe(0);
  });

  it("side A's points follow its colour: white win in game 1, black win in game 2 → A 2, B 0", () => {
    const s = matchScores([
      game("1", { result: "WHITE_WIN", match: { key: "k", aIsWhite: true } }),
      game("2", { result: "BLACK_WIN", match: { key: "k", aIsWhite: false } }),
    ]).get("k")!;
    expect(s).toEqual({ a: 2, b: 0, open: false });
  });

  it("white wins both games of a two-game match → 1–1 (each side won with white)", () => {
    const s = matchScores([
      game("1", { result: "WHITE_WIN", match: { key: "k", aIsWhite: true } }),
      game("2", { result: "WHITE_WIN", match: { key: "k", aIsWhite: false } }),
    ]).get("k")!;
    expect([s.a, s.b]).toEqual([1, 1]);
  });

  it("an open game marks the match open and adds nothing", () => {
    const s = matchScores([
      game("1", { result: "DRAW", match: { key: "k", aIsWhite: true } }),
      game("2", { result: "NOT_PLAYED", match: { key: "k", aIsWhite: false } }),
    ]).get("k")!;
    expect(s).toEqual({ a: 0.5, b: 0.5, open: true });
  });

  it("a board without a black player (team short of a board) is never open", () => {
    const s = matchScores([game("1", { result: "NOT_PLAYED", hasBlack: false, match: { key: "k", aIsWhite: true } })]).get("k")!;
    expect(s.open).toBe(false);
    expect([s.a, s.b]).toEqual([0, 0]);
  });

  it("a forfeited board of a short team counts for the side that was present", () => {
    // Side B's player is white on this board and wins by forfeit (A could not staff it).
    const s = matchScores([
      game("1", { result: "WHITE_WIN_FORFEIT", hasBlack: false, match: { key: "k", aIsWhite: false } }),
    ]).get("k")!;
    expect([s.a, s.b]).toEqual([0, 1]);
  });

  it("a double forfeit gives neither side a point", () => {
    const s = matchScores([game("1", { result: "DOUBLE_FORFEIT", match: { key: "k", aIsWhite: true } })]).get("k")!;
    expect([s.a, s.b]).toEqual([0, 0]);
  });

  it("separate keys are scored separately", () => {
    const m = matchScores([
      game("1", { result: "WHITE_WIN", match: { key: "x", aIsWhite: true } }),
      game("2", { result: "WHITE_WIN", match: { key: "y", aIsWhite: false } }),
    ]);
    expect(m.get("x")).toEqual({ a: 1, b: 0, open: false });
    expect(m.get("y")).toEqual({ a: 0, b: 1, open: false });
  });
});

// ─── Filling a round ─────────────────────────────────────────────────────────

describe("fillRandomResults: what is written", () => {
  it("an empty round writes nothing", () => {
    expect(fillRandomResults([], { seed: 1 })).toEqual([]);
  });

  it("a round of only byes writes nothing (one player, one bye)", () => {
    expect(fillRandomResults([game("bye", { hasBlack: false, result: "BYE" })], { seed: 1 })).toEqual([]);
  });

  it("writes come back in input order and name only the filled games", () => {
    const input = [game("c"), game("bye", { hasBlack: false, result: "BYE" }), game("a"), game("done", { result: "DRAW" }), game("b")];
    expect(fillRandomResults(input, { seed: 4 }).map((w) => w.id)).toEqual(["c", "a", "b"]);
  });

  it("does not mutate the arbiter's input rows", () => {
    const input = many(5);
    const snapshot = JSON.parse(JSON.stringify(input));
    fillRandomResults(input, { seed: 4, avoidTies: true });
    expect(input).toEqual(snapshot);
  });

  it("every filled game gets a result, never NOT_PLAYED", () => {
    for (const w of fillRandomResults(many(300), { seed: 8, forfeitRate: 0.2 })) expect(w.result).not.toBe("NOT_PLAYED");
  });

  it("overwrite refills entered results but never touches a requested half-point bye or a zero-point bye", () => {
    const input = [
      game("win", { result: "WHITE_WIN" }),
      game("half", { result: "HALF_POINT_BYE", hasBlack: false }),
      game("zero", { result: "ZERO_POINT_BYE", hasBlack: false }),
      game("ff", { result: "DOUBLE_FORFEIT" }),
    ];
    expect(fillRandomResults(input, { seed: 2, overwrite: true }).map((w) => w.id)).toEqual(["win", "ff"]);
  });

  it("without overwrite a DOUBLE_FORFEIT the arbiter entered stays", () => {
    expect(fillRandomResults([game("ff", { result: "DOUBLE_FORFEIT" })], { seed: 2 })).toEqual([]);
  });
});

describe("fillRandomResults: reproducible per seed", () => {
  it("same seed, same round → identical writes (100 games, forfeits on)", () => {
    const input = many(100, { whiteRating: 1900, blackRating: 2050 });
    const opts = { seed: 31337, drawRate: 0.25, forfeitRate: 0.05 };
    expect(fillRandomResults(input, opts)).toEqual(fillRandomResults(input, opts));
  });

  it("a bye in front of the round does not shift the results of the games after it", () => {
    const games = many(30);
    const withBye = [game("bye", { hasBlack: false, result: "BYE" }), ...games];
    expect(fillRandomResults(withBye, { seed: 9 })).toEqual(fillRandomResults(games, { seed: 9 }));
  });

  it("a game already entered in front does not shift the results of the open games", () => {
    const games = many(30);
    const withDone = [game("done", { result: "DRAW" }), ...games];
    expect(fillRandomResults(withDone, { seed: 9 })).toEqual(fillRandomResults(games, { seed: 9 }));
  });

  it("one game's ratings do not change the next games' results (three draws per game, always)", () => {
    const base = many(20);
    const changed = [game("g0", { whiteRating: 2800, blackRating: 1000 }), ...base.slice(1)];
    const a = fillRandomResults(base, { seed: 12, forfeitRate: 0.3 }).slice(1);
    const b = fillRandomResults(changed, { seed: 12, forfeitRate: 0.3 }).slice(1);
    expect(b).toEqual(a);
  });

  it("the draw rate changes which games are drawn but a 0 % and a 100 % round are both reproducible", () => {
    const input = many(50);
    expect(fillRandomResults(input, { seed: 1, drawRate: 0 })).toEqual(fillRandomResults(input, { seed: 1, drawRate: 0 }));
    expect(fillRandomResults(input, { seed: 1, drawRate: 1 })).toEqual(fillRandomResults(input, { seed: 1, drawRate: 1 }));
  });

  it("raising the draw rate only turns decisive games into draws, never a draw into a win", () => {
    const input = many(400, { whiteRating: 2100, blackRating: 1900 });
    const low = fillRandomResults(input, { seed: 44, drawRate: 0.2 });
    const high = fillRandomResults(input, { seed: 44, drawRate: 0.6 });
    low.forEach((w, i) => {
      if (w.result === "DRAW") expect(high[i].result).toBe("DRAW");
      else if (high[i].result !== "DRAW") expect(high[i].result).toBe(w.result);
    });
  });
});

describe("fillRandomResults: rates", () => {
  it.each([0, 0.1, 0.5, 0.9])("draw rate %f → about that share of draws over 5000 games", (drawRate) => {
    const n = 5000;
    const c = tally(fillRandomResults(many(n), { seed: 1000 + drawRate * 10, drawRate }));
    expect(Math.abs((c.DRAW ?? 0) / n - drawRate)).toBeLessThan(0.03);
  });

  it("forfeit rate 1 → every game is a forfeit win, never a draw (forfeit beats draw)", () => {
    const c = tally(fillRandomResults(many(400), { seed: 3, drawRate: 1, forfeitRate: 1 }));
    expect((c.WHITE_WIN_FORFEIT ?? 0) + (c.BLACK_WIN_FORFEIT ?? 0)).toBe(400);
  });

  it("forfeit rate 0.2 with draw rate 0.3: ~20 % forfeits, ~24 % draws (0.8 × 0.3), the rest decisive", () => {
    const n = 6000;
    const c = tally(fillRandomResults(many(n), { seed: 55, drawRate: 0.3, forfeitRate: 0.2 }));
    const forfeits = ((c.WHITE_WIN_FORFEIT ?? 0) + (c.BLACK_WIN_FORFEIT ?? 0)) / n;
    expect(Math.abs(forfeits - 0.2)).toBeLessThan(0.03);
    expect(Math.abs((c.DRAW ?? 0) / n - 0.24)).toBeLessThan(0.03);
  });

  it("forfeits follow the Elo expectation too: a 400-point favourite wins ~91 % of the forfeits", () => {
    const n = 3000;
    const c = tally(fillRandomResults(many(n, { whiteRating: 2400, blackRating: 2000 }), { seed: 66, forfeitRate: 1 }));
    expect(Math.abs((c.WHITE_WIN_FORFEIT ?? 0) / n - 1 / 1.1)).toBeLessThan(0.03);
  });

  it("decisive games of a 200-point favourite with white: white wins ~76 % (E = 0.7597)", () => {
    const n = 5000;
    const c = tally(fillRandomResults(many(n, { whiteRating: 2200, blackRating: 2000 }), { seed: 71, drawRate: 0 }));
    expect(Math.abs((c.WHITE_WIN ?? 0) / n - 1 / (1 + 10 ** -0.5))).toBeLessThan(0.03);
  });

  it("the favourite with black wins most decisive games (black 2400 vs white 2000: white wins ~9 %)", () => {
    const n = 3000;
    const c = tally(fillRandomResults(many(n, { whiteRating: 2000, blackRating: 2400 }), { seed: 72, drawRate: 0 }));
    expect(Math.abs((c.WHITE_WIN ?? 0) / n - 1 / 11)).toBeLessThan(0.03);
  });

  it("two unrated players: even chances", () => {
    const n = 4000;
    const c = tally(fillRandomResults(many(n, { whiteRating: 0, blackRating: 0 }), { seed: 73, drawRate: 0 }));
    expect(Math.abs((c.WHITE_WIN ?? 0) / n - 0.5)).toBeLessThan(0.03);
  });

  it("an unrated player against a 2700: still even chances (no estimate is invented)", () => {
    const n = 4000;
    const c = tally(fillRandomResults(many(n, { whiteRating: 0, blackRating: 2700 }), { seed: 74, drawRate: 0 }));
    expect(Math.abs((c.WHITE_WIN ?? 0) / n - 0.5)).toBeLessThan(0.03);
  });

  it.each([
    ["drawRate", { drawRate: 1.0001 }],
    ["drawRate", { drawRate: -0.0001 }],
    ["drawRate", { drawRate: Number.NaN }],
    ["forfeitRate", { forfeitRate: 2 }],
    ["forfeitRate", { forfeitRate: Number.NaN }],
    ["forfeitRate", { forfeitRate: Number.POSITIVE_INFINITY }],
  ])("%s out of [0, 1] (%o) is refused with a RangeError naming it", (name, opts) => {
    expect(() => fillRandomResults(many(1), { seed: 1, ...opts })).toThrow(RangeError);
    expect(() => fillRandomResults(many(1), { seed: 1, ...opts })).toThrow(name);
  });

  it("the rates are checked even when nothing is open (no silent acceptance of a bad request)", () => {
    expect(() => fillRandomResults([], { seed: 1, drawRate: 5 })).toThrow(RangeError);
  });

  it("rates of exactly 0 and 1 are accepted", () => {
    expect(() => fillRandomResults(many(2), { seed: 1, drawRate: 0, forfeitRate: 1 })).not.toThrow();
    expect(() => fillRandomResults(many(2), { seed: 1, drawRate: 1, forfeitRate: 0 })).not.toThrow();
  });
});

// ─── Knockout: no level match ────────────────────────────────────────────────

describe("fillRandomResults: knockout matches with avoidTies", () => {
  it("a single-game match with draws only becomes a decisive game", () => {
    for (let seed = 0; seed < 30; seed++) {
      const [w] = fillRandomResults([game("g", { match: { key: "k", aIsWhite: true } })], { seed, drawRate: 1, avoidTies: true });
      expect(["WHITE_WIN", "BLACK_WIN"]).toContain(w.result);
    }
  });

  it("the replacement win follows Elo: a 3000 vs 1000 single game drawn by the roll goes to the favourite", () => {
    for (let seed = 0; seed < 30; seed++) {
      const [w] = fillRandomResults(
        [game("g", { whiteRating: 3000, blackRating: 1000, match: { key: "k", aIsWhite: true } })],
        { seed, drawRate: 1, avoidTies: true },
      );
      expect(w.result).toBe("WHITE_WIN");
    }
  });

  it("two-game matches, draws only: game 1 stays a draw, game 2 (the last filled) decides by 1.5–0.5", () => {
    const input = twoGameMatches(20);
    const writes = fillRandomResults(input, { seed: 8, drawRate: 1, avoidTies: true });
    const after = applyWrites(input, writes);
    for (let m = 0; m < 20; m++) {
      expect(after[2 * m].result).toBe("DRAW");
      expect(["WHITE_WIN", "BLACK_WIN"]).toContain(after[2 * m + 1].result);
      const s = matchScores(after).get(`s${m}`)!;
      expect(Math.abs(s.a - s.b)).toBe(1);
      expect(s.a + s.b).toBe(2);
    }
  });

  it("a 1–1 split by two wins: the last game becomes a draw, the score difference is one point", () => {
    // Draw rate 0 and equal ratings: some matches end 1–1 (both won with white).
    const input = twoGameMatches(60);
    const writes = fillRandomResults(input, { seed: 15, drawRate: 0, avoidTies: true });
    const after = applyWrites(input, writes);
    let changed = 0;
    for (let m = 0; m < 60; m++) {
      const s = matchScores(after).get(`s${m}`)!;
      expect(s.a).not.toBe(s.b);
      if (after[2 * m + 1].result === "DRAW") {
        changed++;
        expect(Math.abs(s.a - s.b)).toBe(1);
      }
    }
    // About half the matches split 1–1; at least one must have been resolved.
    expect(changed).toBeGreaterThan(0);
  });

  it("side A who won game 1 with white never loses the match (a 1–1 split is turned into 1.5–0.5)", () => {
    const input = [
      game("g1", { result: "WHITE_WIN", match: { key: "k", aIsWhite: true } }),
      game("g2", { match: { key: "k", aIsWhite: false } }),
    ];
    for (let seed = 0; seed < 40; seed++) {
      const after = applyWrites(input, fillRandomResults(input, { seed, drawRate: 0, avoidTies: true }));
      const s = matchScores(after).get("k")!;
      expect(s.a).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("a game the arbiter entered is never changed to break a tie; only the filled one is", () => {
    const input = [
      game("g1", { result: "DRAW", match: { key: "k", aIsWhite: true } }),
      game("g2", { match: { key: "k", aIsWhite: false } }),
    ];
    for (let seed = 0; seed < 20; seed++) {
      const writes = fillRandomResults(input, { seed, drawRate: 1, avoidTies: true });
      expect(writes.map((w) => w.id)).toEqual(["g2"]);
      expect(writes[0].result).not.toBe("DRAW");
    }
  });

  it("a match played to a level score by the arbiter before is left alone (the arbiter's tie stays)", () => {
    const input = [
      game("g1", { result: "DRAW", match: { key: "k", aIsWhite: true } }),
      game("g2", { result: "DRAW", match: { key: "k", aIsWhite: false } }),
      game("other", { match: { key: "j", aIsWhite: true } }),
    ];
    const writes = fillRandomResults(input, { seed: 3, drawRate: 1, avoidTies: true });
    expect(writes.map((w) => w.id)).toEqual(["other"]);
  });

  it("a double forfeit before plus a drawn filled game (0.5–0.5) is resolved by the filled game", () => {
    const input = [
      game("g1", { result: "DOUBLE_FORFEIT", match: { key: "k", aIsWhite: true } }),
      game("g2", { match: { key: "k", aIsWhite: false } }),
    ];
    const writes = fillRandomResults(input, { seed: 6, drawRate: 1, avoidTies: true });
    expect(["WHITE_WIN", "BLACK_WIN"]).toContain(writes[0].result);
  });

  it("avoidTies false: a drawn knockout match stays level (the arbiter wants to test the tiebreak flow)", () => {
    const input = twoGameMatches(5);
    const after = applyWrites(input, fillRandomResults(input, { seed: 2, drawRate: 1, avoidTies: false }));
    for (let m = 0; m < 5; m++) expect(matchScores(after).get(`s${m}`)).toMatchObject({ a: 1, b: 1 });
  });

  it("avoidTies has no effect on games outside a match (a Swiss round stays all draws at 100 %)", () => {
    const writes = fillRandomResults(many(10), { seed: 2, drawRate: 1, avoidTies: true });
    expect(writes.every((w) => w.result === "DRAW")).toBe(true);
  });

  it("overwrite + avoidTies: an entered level match is refilled and comes out decided", () => {
    const input = [
      game("g1", { result: "DRAW", match: { key: "k", aIsWhite: true } }),
      game("g2", { result: "DRAW", match: { key: "k", aIsWhite: false } }),
    ];
    for (let seed = 0; seed < 20; seed++) {
      const after = applyWrites(input, fillRandomResults(input, { seed, overwrite: true, avoidTies: true }));
      const s = matchScores(after).get("k")!;
      expect(s.a).not.toBe(s.b);
    }
  });

  it("a team match on 4 boards drawn everywhere (2–2) is decided on the last board: three draws and one win", () => {
    const input = [1, 2, 3, 4].map((b) => game(`b${b}`, { match: { key: "T", aIsWhite: b % 2 === 1 } }));
    const writes = fillRandomResults(input, { seed: 10, drawRate: 1, avoidTies: true });
    expect(writes.slice(0, 3).map((w) => w.result)).toEqual(["DRAW", "DRAW", "DRAW"]);
    expect(["WHITE_WIN", "BLACK_WIN"]).toContain(writes[3].result);
    const s = matchScores(applyWrites(input, writes)).get("T")!;
    expect(Math.abs(s.a - s.b)).toBe(1);
  });

  it("a team match whose short side lost one board by forfeit is counted with that board", () => {
    // Board 4: side A could not staff it; B (white there) won by forfeit before the fill.
    const input = [
      game("b1", { match: { key: "T", aIsWhite: true } }),
      game("b2", { match: { key: "T", aIsWhite: false } }),
      game("b3", { match: { key: "T", aIsWhite: true } }),
      game("b4", { result: "WHITE_WIN_FORFEIT", hasBlack: false, match: { key: "T", aIsWhite: false } }),
    ];
    for (let seed = 0; seed < 40; seed++) {
      const writes = fillRandomResults(input, { seed, drawRate: 0.5, avoidTies: true });
      expect(writes.map((w) => w.id)).toEqual(["b1", "b2", "b3"]);
      const s = matchScores(applyWrites(input, writes)).get("T")!;
      expect(s.a + s.b).toBe(4);
      expect(s.a).not.toBe(s.b);
    }
  });

  it("several matches in one round are each decided independently (100 two-game matches, 3 seeds)", () => {
    const input = twoGameMatches(100);
    for (const seed of [1, 2, 3]) {
      const after = applyWrites(input, fillRandomResults(input, { seed, avoidTies: true }));
      for (const [, s] of matchScores(after)) expect(s.a).not.toBe(s.b);
    }
  });

  it("with avoidTies the round is still reproducible per seed", () => {
    const input = twoGameMatches(30);
    expect(fillRandomResults(input, { seed: 5, avoidTies: true })).toEqual(fillRandomResults(input, { seed: 5, avoidTies: true }));
  });
});
