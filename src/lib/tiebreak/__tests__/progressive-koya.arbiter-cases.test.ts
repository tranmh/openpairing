import { calculateProgressiveScore } from "../progressive";
import { calculateKoya } from "../koya";
import { T1_ROUNDS, T2_ROUNDS, T3_ROUNDS, bye, ctxOf, g, player } from "./arbiter-tb-helpers";

/**
 * Progressive (cumulative) score: the sum of the running score after every
 * round. Koya (FIDE C.07): the points scored against the opponents who
 * finished on 50 % of the maximum score or more.
 */

describe("Progressive score", () => {
  it.each([
    ["A", 5], // 1, 1.5, 2.5
    ["B", 2.5], // 0, 1, 1.5
    ["C", 3], // 0.5, 1, 1.5
    ["D", 1.5], // 0.5, 0.5, 0.5
  ])("T1: %s has %d", (id, v) => {
    expect(calculateProgressiveScore(ctxOf(["A", "B", "C", "D"], T1_ROUNDS), id)).toBe(v);
  });

  it.each([
    ["A", 6], // 1, 2, 3
    ["B", 2.5], // 0, 1 (bye), 1.5
    ["C", 3.5], // 1 (bye), 1, 1.5
  ])("T2 (byes count where they were given): %s has %d", (id, v) => {
    expect(calculateProgressiveScore(ctxOf(["A", "B", "C"], T2_ROUNDS), id)).toBe(v);
  });

  it.each([
    ["A", 3], // 1 (forfeit), 2
    ["B", 0.5], // 0, 0.5
    ["C", 2], // 1, 1
    ["D", 0.5], // 0, 0.5
  ])("T3 (forfeit points are in the running score): %s has %d", (id, v) => {
    expect(calculateProgressiveScore(ctxOf(["A", "B", "C", "D"], T3_ROUNDS), id)).toBe(v);
  });

  it.each([
    ["MATCH_POINTS_2_1_0", "A", 10], // 2, 3, 5
    ["MATCH_POINTS_2_1_0", "B", 5], // 0, 2, 3
    ["GAME_POINTS_3_1_0", "A", 14], // 3, 4, 7
    ["GAME_POINTS_3_1_0", "D", 3], // 1, 1, 1
  ] as const)("T1 under %s: %s has %d", (scale, id, v) => {
    expect(calculateProgressiveScore(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale }), id)).toBe(v);
  });

  it("an early win weighs more than a late one: win-loss beats loss-win", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")], [g("B", "A", "1-0")]]);
    expect(calculateProgressiveScore(ctx, "A")).toBe(2); // 1, 1
    expect(calculateProgressiveScore(ctx, "B")).toBe(1); // 0, 1
  });

  it("a round the player was not paired in (late entry) adds the unchanged running score", () => {
    const ctx = ctxOf(["A", "B", "C", "D", "E"], [
      [g("A", "B", "1-0"), g("C", "D", "1-0")],
      [g("E", "A", "0-1"), g("C", "B", "="), bye("D", "HALF_POINT_BYE")],
    ]);
    expect(calculateProgressiveScore(ctx, "E")).toBe(0);
    expect(calculateProgressiveScore(ctx, "A")).toBe(3); // 1, 2
    expect(calculateProgressiveScore(ctx, "D")).toBe(0.5); // 0, 0.5
  });

  it("a zero-point bye and a double forfeit add nothing", () => {
    const ctx = ctxOf(["A", "B", "C"], [
      [g("A", "B", "--"), bye("C", "ZERO_POINT_BYE")],
      [g("C", "A", "0-1"), bye("B")],
    ]);
    expect(calculateProgressiveScore(ctx, "A")).toBe(1); // 0, 1
    expect(calculateProgressiveScore(ctx, "B")).toBe(1); // 0, 1
    expect(calculateProgressiveScore(ctx, "C")).toBe(0);
  });

  it("points added by the arbiter count once, after the last round (not once per round)", () => {
    // A: R1 0, R2 0 → running 0, 0; +1 added after the last round → 0 + 1 = 1
    const ctx = ctxOf([player("A", 0, { pointsAdd: 1 }), "B"], [[g("A", "B", "0-1")], [g("B", "A", "1-0")]]);
    expect(calculateProgressiveScore(ctx, "A")).toBe(1);
  });

  it("points added by the arbiter: the last running score equals the score column", () => {
    // A: R1 1, R2 ½, R3 1 → 1, 1.5, 2.5 (+2 added) → 1 + 1.5 + 4.5 = 7; score 4.5
    const ctx = ctxOf(
      [player("A", 0, { pointsAdd: 2 }), "B"],
      [[g("A", "B", "1-0")], [g("B", "A", "=")], [g("A", "B", "1-0")]],
    );
    expect(ctx.playerScores.get("A")).toBe(4.5);
    expect(calculateProgressiveScore(ctx, "A")).toBe(7);
  });

  it("points deducted by the arbiter lower only the last running score", () => {
    // B: R1 1, R2 1 → 1, 2; −1 deducted → 1 + 1 = 2
    const ctx = ctxOf(["A", player("B", 0, { pointsAdd: -1 })], [[g("A", "B", "0-1")], [g("B", "A", "1-0")]]);
    expect(calculateProgressiveScore(ctx, "B")).toBe(2);
  });

  it("no rounds → 0", () => {
    expect(calculateProgressiveScore(ctxOf(["A"], []), "A")).toBe(0);
  });

  describe("withdrawn player in a scheduled round robin", () => {
    // 3-player round robin; C withdraws after round 1.
    //   R1: A-C 1-0, B bye   R2: C-B -+ (scheduled, not come to), A bye   R3: A-B ½, C bye
    const rounds = [
      [g("A", "C", "1-0"), bye("B")],
      [g("C", "B", "-+"), bye("A")],
      [g("A", "B", "="), bye("C")],
    ];
    const players = ["A", "B", player("C", 0, { active: false })];

    it("the bye written by the schedule after the withdrawal does not count", () => {
      const ctx = ctxOf(players, rounds, { scheduled: true });
      expect(ctx.playerScores.get("C")).toBe(0);
      expect(calculateProgressiveScore(ctx, "C")).toBe(0);
    });

    it("the opponents keep their forfeit and bye points", () => {
      const ctx = ctxOf(players, rounds, { scheduled: true });
      expect(ctx.playerScores.get("B")).toBe(2.5);
      expect(calculateProgressiveScore(ctx, "B")).toBe(1 + 2 + 2.5);
    });

    it("in a Swiss (paired one round at a time) the same bye row counts", () => {
      const ctx = ctxOf(players, rounds);
      expect(ctx.playerScores.get("C")).toBe(1);
      expect(calculateProgressiveScore(ctx, "C")).toBe(1); // 0, 0, 1
    });
  });
});

describe("Koya", () => {
  it.each([
    ["A", 1.5], // vs B (1.5 ≥ 1.5) 1 + vs C 0.5; D excluded
    ["B", 0.5], // vs A 0 + vs C 0.5
    ["C", 1], // vs A 0.5 + vs B 0.5
    ["D", 0.5], // vs C 0.5
  ])("T1 (50 % = 1.5, reached exactly by B and C): %s has %d", (id, v) => {
    expect(calculateKoya(ctxOf(["A", "B", "C", "D"], T1_ROUNDS), id)).toBe(v);
  });

  it.each([
    ["A", 2],
    ["B", 0.5],
    ["C", 0.5],
  ])("T2 (byes): %s has %d — a bye is no opponent", (id, v) => {
    expect(calculateKoya(ctxOf(["A", "B", "C"], T2_ROUNDS), id)).toBe(v);
  });

  it("all games drawn: every opponent is on 50 %, everybody's Koya is their score", () => {
    const ids = ["A", "B", "C", "D"];
    const ctx = ctxOf(ids, [
      [g("A", "B", "="), g("C", "D", "=")],
      [g("A", "C", "="), g("B", "D", "=")],
      [g("D", "A", "="), g("B", "C", "=")],
    ]);
    for (const id of ids) expect(calculateKoya(ctx, id)).toBe(1.5);
  });

  it("an opponent just below 50 % does not count", () => {
    // 2 rounds, 50 % = 1. R1: A-B 1-0, C-D ½; R2: A-C 1-0, B-D ½ → B 0.5, C 0.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "1-0"), g("C", "D", "=")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ]);
    expect(calculateKoya(ctx, "A")).toBe(0);
    expect(calculateKoya(ctx, "D")).toBe(0);
  });

  it("only byes / no rounds → 0", () => {
    expect(calculateKoya(ctxOf(["A", "B", "C"], [[g("A", "B", "1-0"), bye("C")]]), "C")).toBe(0);
    expect(calculateKoya(ctxOf(["A"], []), "A")).toBe(0);
  });

  // 50 % is half the maximum score: rounds × win value / 2.
  it.each([
    ["A", 0], // nobody but A reaches 4.5 of 9
    ["B", 0], // lost to A
    ["C", 1], // drew A
    ["D", 0], // lost to A
  ])("3/1/0: T1 (A 7, B 4, C 3, D 1; 50 % = 4.5) %s has %d", (id, v) => {
    expect(calculateKoya(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" }), id)).toBe(v);
  });

  it("2/1/0: an opponent on 25 % does not count", () => {
    // R1: A-B 1-0, C-D 1-0; R2: A-C 1-0, B-D ½ → A 4, B 1, C 2, D 1 (max 4, 50 % = 2)
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "1-0"), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ], { scale: "MATCH_POINTS_2_1_0" });
    expect(calculateKoya(ctx, "B")).toBe(0); // A qualifies (lost), D (25 %) does not
    expect(calculateKoya(ctx, "C")).toBe(0); // D 25 % excluded, lost to A
    expect(calculateKoya(ctx, "A")).toBe(2); // only C
  });

  it("2/1/0: Koya is twice the 1/½/0 value when the qualifying set is the same", () => {
    const classic = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
    const match = ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "MATCH_POINTS_2_1_0" });
    for (const id of ["A", "B", "C", "D"]) {
      expect(calculateKoya(match, id)).toBe(2 * calculateKoya(classic, id));
    }
  });
});
