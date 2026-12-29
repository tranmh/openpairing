import { calculateBuchholz, calculateBuchholzSum, getVirtualScore } from "../buchholz";
import { tiebreakRegistry } from "../registry";
import {
  T1_ROUNDS,
  T2_ROUNDS,
  T3_ROUNDS,
  bye,
  ctxOf,
  g,
  player,
  randomRoundRobin,
} from "./arbiter-tb-helpers";

/**
 * Buchholz and its cut / median variants (FIDE C.07 art. 8.1, 14): the sum of
 * the opponents' final scores; an unplayed round follows C.07 art. 16
 * (effective 1 March 2026, unplayed-rounds.ts): a dummy opponent with the
 * player's own score, but at most draw × rounds for a bye or a round not
 * paired and at most the scheduled opponent's score for a forfeit; a
 * requested bye in the final rounds counts as a draw in the opponents'
 * Buchholz; a cut takes a voluntary unplayed round first. Every expected
 * value is worked out by hand from the crosstables in arbiter-tb-helpers.ts.
 */

const T1 = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);

describe("Buchholz — T1, four players who all met (A 2.5, B 1.5, C 1.5, D 0.5)", () => {
  it.each([
    ["A", 3.5],
    ["B", 4.5],
    ["C", 4.5],
    ["D", 5.5],
  ])("full Buchholz of %s is %d", (id, v) => {
    expect(calculateBuchholz(T1, id)).toBe(v);
  });

  it.each([
    ["A", 3],
    ["B", 4],
    ["C", 4],
    ["D", 4],
  ])("Buchholz Cut 1 of %s is %d (lowest opponent dropped)", (id, v) => {
    expect(calculateBuchholz(T1, id, { cutWorst: 1 })).toBe(v);
    expect(tiebreakRegistry.BUCHHOLZ_CUT1!(T1, id)).toBe(v);
  });

  it.each([
    ["A", 1.5],
    ["B", 2.5],
    ["C", 2.5],
    ["D", 2.5],
  ])("Buchholz Cut 2 of %s is %d", (id, v) => {
    expect(calculateBuchholz(T1, id, { cutWorst: 2 })).toBe(v);
  });

  it.each([
    ["A", 1.5],
    ["B", 1.5],
    ["C", 1.5],
    ["D", 1.5],
  ])("Median Buchholz (best and worst dropped) of %s is %d", (id, v) => {
    expect(calculateBuchholz(T1, id, { cutBest: 1, cutWorst: 1 })).toBe(v);
  });

  it.each([
    ["A", 2],
    ["B", 2],
    ["C", 2],
    ["D", 3],
  ])("Buchholz without the best opponent of %s is %d", (id, v) => {
    expect(calculateBuchholz(T1, id, { cutBest: 1 })).toBe(v);
  });

  it("the BUCHHOLZ_CUT1 entry lets the configured parameters override the cut", () => {
    expect(tiebreakRegistry.BUCHHOLZ_CUT1!(T1, "B", { cutWorst: 2 })).toBe(2.5);
  });

  it.each([
    [{ cutWorst: 3 }],
    [{ cutWorst: 5 }],
    [{ cutBest: 4 }],
    [{ cutBest: 2, cutWorst: 2 }],
  ])("cutting every round or more (%j) leaves 0, never a negative sum", (params) => {
    expect(calculateBuchholz(T1, "A", params)).toBe(0);
  });

  it("the three players tied on 1.5 are separated by nobody — B and C tie on every cut", () => {
    for (const params of [{}, { cutWorst: 1 }, { cutBest: 1, cutWorst: 1 }]) {
      expect(calculateBuchholz(T1, "B", params)).toBe(calculateBuchholz(T1, "C", params));
    }
  });
});

describe("Buchholz — points systems", () => {
  it.each([
    ["A", 7],
    ["B", 9],
    ["C", 9],
    ["D", 11],
  ])("2/1/0: T1 Buchholz of %s is %d (twice the 1/½/0 value)", (id, v) => {
    expect(calculateBuchholz(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "MATCH_POINTS_2_1_0" }), id)).toBe(v);
  });

  // 3/1/0: A 7, B 4, C 3, D 1 — not proportional to 1/½/0
  it.each([
    ["A", 8],
    ["B", 11],
    ["C", 12],
    ["D", 14],
  ])("3/1/0: T1 Buchholz of %s is %d", (id, v) => {
    expect(calculateBuchholz(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" }), id)).toBe(v);
  });

  it("3/1/0 separates B and C, who tie under 1/½/0", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" });
    expect(calculateBuchholz(ctx, "C")).toBeGreaterThan(calculateBuchholz(ctx, "B"));
  });
});

describe("Buchholz — a bye is a dummy with the player's own score, at most draw × rounds (C.07 16.4)", () => {
  const T2 = ctxOf(["A", "B", "C"], T2_ROUNDS);

  it.each([
    ["A", 4.5], // B 1.5 + C 1.5 + bye: own 3 capped at ½ × 3 rounds = 1.5
    ["B", 6], // A 3 + bye 1.5 + C 1.5
    ["C", 6], // bye 1.5 + A 3 + B 1.5
  ])("T2 (one bye a round): full Buchholz of %s is %d", (id, v) => {
    expect(calculateBuchholz(T2, id)).toBe(v);
  });

  it.each([
    ["A", 3], // 1.5, 1.5, 1.5 — a full-point bye is no voluntary unplayed round, the lowest goes
    ["B", 4.5],
    ["C", 4.5],
  ])("T2: Cut 1 of %s is %d", (id, v) => {
    expect(calculateBuchholz(T2, id, { cutWorst: 1 })).toBe(v);
  });

  it("cutting the best value drops the bye's virtual opponent when it is the highest", () => {
    // A: B 1.5, C 1.5, bye 1.5 (capped) → without the best = 3
    expect(calculateBuchholz(T2, "A", { cutBest: 1 })).toBe(3);
  });

  it("a half-point bye and a round not paired (late entry) are both virtual opponents", () => {
    // R1: A-B 1-0, C-D 1-0 (E not yet entered); R2: E-A 0-1, C-B ½, D half-point bye
    // A 2, B 0.5, C 1.5, D 0.5, E 0
    const ctx = ctxOf(["A", "B", "C", "D", "E"], [
      [g("A", "B", "1-0"), g("C", "D", "1-0")],
      [g("E", "A", "0-1"), g("C", "B", "="), bye("D", "HALF_POINT_BYE")],
    ]);
    expect(calculateBuchholz(ctx, "E")).toBe(2); // virtual 0 + A 2
    expect(calculateBuchholz(ctx, "D")).toBe(2); // C 1.5 + virtual 0.5
    expect(calculateBuchholz(ctx, "A")).toBe(0.5); // B 0.5 + E 0
    expect(calculateBuchholz(ctx, "A", { cutWorst: 1 })).toBe(0.5);
  });

  it("a zero-point bye is a virtual opponent too (the player's own score, not 0)", () => {
    // R1: A-B 1-0, C zero-point bye; R2: C-A ½, B bye → A 1.5, B 1, C 0.5
    const ctx = ctxOf(["A", "B", "C"], [
      [g("A", "B", "1-0"), bye("C", "ZERO_POINT_BYE")],
      [g("C", "A", "="), bye("B")],
    ]);
    expect(calculateBuchholz(ctx, "C")).toBe(2); // virtual 0.5 + A 1.5
    expect(calculateBuchholz(ctx, "B")).toBe(2.5); // A 1.5 + virtual 1
  });
});

describe("Buchholz — forfeits are not games (C.07 16.4.1: dummy capped by the scheduled opponent)", () => {
  const T3 = ctxOf(["A", "B", "C", "D"], T3_ROUNDS);

  it.each([
    ["A", 1.5], // forfeit win: own 2 capped at B's 0.5 + C 1
    ["B", 1], // forfeit loss: own 0.5 (A has 2) + D 0.5
    ["C", 2.5], // D 0.5 + A 2
    ["D", 1.5], // C 1 + B 0.5
  ])("T3: full Buchholz of %s is %d", (id, v) => {
    expect(calculateBuchholz(T3, id)).toBe(v);
  });

  it.each([
    ["A", 1], // 0.5, 1 → the lowest (0.5) goes
    ["B", 0.5], // the forfeit loss is a voluntary unplayed round: it is cut (16.5)
    ["C", 2],
    ["D", 1],
  ])("T3: Cut 1 of %s is %d", (id, v) => {
    expect(calculateBuchholz(T3, id, { cutWorst: 1 })).toBe(v);
  });

  it.each([
    [{ unplayedAs: "own_score" }, 3],
    [{ unplayedAs: "fixed", fixedValue: 0 }, 1],
    [{ unplayedAs: "fixed", fixedValue: 0.5 }, 1.5],
    [{ unplayedAs: "fixed" }, 1],
  ])("the 'unplayed as' setting %j gives the forfeit winner A %d", (params, v) => {
    expect(calculateBuchholz(T3, "A", params)).toBe(v);
  });

  it("a double forfeit is a forfeit loss for both: each dummy capped by the other's score", () => {
    // R1: A-B --, C-D 1-0; R2: A-C 1-0, B-D ½ → A 1, B 0.5, C 1, D 0.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "--"), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ]);
    expect(calculateBuchholz(ctx, "A")).toBe(1.5); // min(1, B 0.5) + C 1
    expect(calculateBuchholz(ctx, "B")).toBe(1); // min(0.5, A 1) + D 0.5
  });

  it("a forfeit draw (kampfloses Remis) is a dummy capped by the scheduled opponent, not a game", () => {
    // R1: A-B =f, C-D 1-0; R2: A-C 1-0, B-D ½ → A 1.5, B 1, C 1, D 0.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "=f"), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ]);
    expect(calculateBuchholz(ctx, "A")).toBe(2); // min(1.5, B 1) + C 1
    expect(calculateBuchholz(ctx, "B")).toBe(1.5); // min(1, A 1.5) + D 0.5
    expect(calculateBuchholz(ctx, "D")).toBe(2); // C 1 + B 1: both real games
  });

  it("the forfeit loser's score in the opponent's Buchholz is untouched — C still counts A's 2", () => {
    expect(calculateBuchholz(T3, "C")).toBe(2.5);
  });
});

describe("Buchholz — withdrawn players, empty and odd tables", () => {
  it("a player withdrawn after round 1 counts with the score they kept", () => {
    // R1: A-D 1-0, B-C ½; R2 (D withdrawn): A-B ½, C bye → A 1.5, B 1, C 1.5, D 0
    const ctx = ctxOf(
      ["A", "B", "C", player("D", 0, { active: false })],
      [
        [g("A", "D", "1-0"), g("B", "C", "=")],
        [g("A", "B", "="), bye("C")],
      ],
    );
    // D's round 2 (not paired after the withdrawal) is a zero-point bye in
    // the last round: in the opponents' Buchholz it counts as a draw (16.3.2).
    expect(calculateBuchholz(ctx, "A")).toBe(1.5); // D 0 + ½ + B 1
    expect(calculateBuchholz(ctx, "B")).toBe(3); // C 1.5 + A 1.5
    expect(calculateBuchholz(ctx, "C")).toBe(2); // B 1 + bye: own 1.5 capped at ½ × 2 = 1
    expect(calculateBuchholz(ctx, "D")).toBe(1.5); // A 1.5 + not paired → dummy with own 0
  });

  it("a registered player who never played has Buchholz 0", () => {
    const ctx = ctxOf(["A", "B", "C", "D", "E"], T3_ROUNDS);
    expect(calculateBuchholz(ctx, "E")).toBe(0);
    expect(calculateBuchholz(ctx, "E", { cutWorst: 1 })).toBe(0);
  });

  it("a player who never played but got points added: a dummy with that score per round, at most draw × rounds", () => {
    const ctx = ctxOf(["A", "B", "C", "D", player("E", 0, { pointsAdd: 1 })], T3_ROUNDS);
    expect(calculateBuchholz(ctx, "E")).toBe(2);
  });

  it("points the arbiter added to an opponent raise that opponent's contribution", () => {
    const ctx = ctxOf(["A", "B", "C", player("D", 0, { pointsAdd: 2 })], T3_ROUNDS);
    expect(calculateBuchholz(ctx, "C")).toBe(4.5); // D 2.5 + A 2
    expect(calculateBuchholz(ctx, "B")).toBe(3); // virtual 0.5 + D 2.5
  });

  it("before round 1 (no rounds) everybody has Buchholz 0", () => {
    const ctx = ctxOf(["A", "B"], []);
    expect(calculateBuchholz(ctx, "A")).toBe(0);
    expect(calculateBuchholz(ctx, "A", { cutBest: 1, cutWorst: 1 })).toBe(0);
  });

  it("an opponent outside the table (not in the roster) counts 0", () => {
    const ctx = ctxOf(["A"], [[g("A", "X", "1-0")]]);
    expect(calculateBuchholz(ctx, "A")).toBe(0);
  });

  it("two players, one game: each has the other's score", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")]]);
    expect(calculateBuchholz(ctx, "A")).toBe(0);
    expect(calculateBuchholz(ctx, "B")).toBe(1);
  });

  it("getVirtualScore: own score by default, the fixed value when configured", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T3_ROUNDS);
    expect(getVirtualScore(ctx, "A")).toBe(2);
    expect(getVirtualScore(ctx, "A", { unplayedAs: "fixed", fixedValue: 0.75 })).toBe(0.75);
    expect(getVirtualScore(ctx, "nobody")).toBe(0);
  });
});

describe("Buchholz — round-robin invariant: Buchholz = all points − own points", () => {
  it.each([
    [6, 1],
    [6, 2],
    [8, 3],
    [8, 4],
    [10, 5],
  ])("%d players, seed %d", (n, seed) => {
    const { ids, rounds } = randomRoundRobin(n, seed);
    const ctx = ctxOf(ids, rounds);
    const total = ids.reduce((s, id) => s + ctx.playerScores.get(id)!, 0);
    expect(total).toBe((n * (n - 1)) / 2);
    for (const id of ids) {
      expect(calculateBuchholz(ctx, id)).toBeCloseTo(total - ctx.playerScores.get(id)!, 10);
    }
  });
});

describe("Sum of Buchholz (Buchholzsumme)", () => {
  const T1 = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
  it.each([
    ["A", 14.5],
    ["B", 13.5],
    ["C", 13.5],
    ["D", 12.5],
  ])("T1: %s has %d", (id, v) => {
    expect(calculateBuchholzSum(T1, id)).toBe(v);
  });

  it.each([
    ["A", 2.5], // the forfeit opponent B contributes nothing; C's Buchholz 2.5
    ["B", 1.5], // only D (1.5)
    ["C", 3], // D 1.5 + A 1.5
    ["D", 3.5], // C 2.5 + B 1
  ])("T3 (forfeit): %s has %d", (id, v) => {
    expect(calculateBuchholzSum(ctxOf(["A", "B", "C", "D"], T3_ROUNDS), id)).toBe(v);
  });

  it("a player with byes only has 0", () => {
    const ctx = ctxOf(["A", "B", "C"], [[g("A", "B", "1-0"), bye("C")]]);
    expect(calculateBuchholzSum(ctx, "C")).toBe(0);
  });
});
