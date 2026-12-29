import { calculateSonnebornBerger } from "../sonneborn-berger";
import { calculateBuchholz } from "../buchholz";
import { T1_ROUNDS, T2_ROUNDS, T3_ROUNDS, bye, ctxOf, g, player, randomRoundRobin } from "./arbiter-tb-helpers";

/**
 * Sonneborn-Berger (FIDE C.07 art. 9.1): Σ opponent's final score × points
 * scored against that opponent. An unplayed round (C.07 art. 16.4) is a game
 * against a dummy with the result the points awarded (full-point bye or
 * forfeit win = win, half-point bye = draw, zero-point bye or forfeit loss =
 * loss), the dummy's score being the player's own, at most draw × rounds for
 * a bye and at most the scheduled opponent's score for a forfeit.
 */

describe("Sonneborn-Berger — T1 (A 2.5, B 1.5, C 1.5, D 0.5)", () => {
  const T1 = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
  it.each([
    ["A", 2.75], // beat B 1.5 + drew C 0.75 + beat D 0.5
    ["B", 1.25], // lost A + beat D 0.5 + drew C 0.75
    ["C", 2.25], // drew D 0.25 + drew A 1.25 + drew B 0.75
    ["D", 0.75], // drew C 0.75
  ])("%s has %d", (id, v) => {
    expect(calculateSonnebornBerger(T1, id)).toBe(v);
  });

  it("separates B and C who tie on points and Buchholz — C drew the winner, B lost to him", () => {
    expect(calculateBuchholz(T1, "B")).toBe(calculateBuchholz(T1, "C"));
    expect(calculateSonnebornBerger(T1, "C")).toBeGreaterThan(calculateSonnebornBerger(T1, "B"));
  });
});

describe("Sonneborn-Berger — points systems keep the ranking proportional", () => {
  it.each([
    ["A", 11],
    ["B", 5],
    ["C", 9],
    ["D", 3],
  ])("2/1/0: T1 %s has %d (4 × the 1/½/0 value)", (id, v) => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "MATCH_POINTS_2_1_0" }), id)).toBe(v);
  });

  it.each([
    ["A", 18], // beat B 4×3 + drew C 3×1 + beat D 1×3
    ["B", 6], // beat D 1×3 + drew C 3×1
    ["C", 12], // drew D 1 + drew A 7 + drew B 4
    ["D", 3], // drew C 3
  ])("3/1/0: T1 %s has %d", (id, v) => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" }), id)).toBe(v);
  });

  // The bye is worth what a win is on the tournament's scale, exactly like a
  // won game; otherwise byes are under-weighted under 2/1/0.
  it.each([
    ["A", 18], // beat B 3×2 + beat C 3×2 + bye 2 × min(6, 1 × 3 rounds = 3)
    ["B", 9], // bye 2 × 3 + drew C 3×1
    ["C", 9],
  ])("2/1/0 with byes: T2 %s has %d (4 × the 1/½/0 value — the bye counts as a scale win)", (id, v) => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C"], T2_ROUNDS, { scale: "MATCH_POINTS_2_1_0" }), id)).toBe(v);
  });

  it("3/1/0 with a forfeit: the forfeit win is a win (3) against a dummy capped by the opponent's score", () => {
    // T3 under 3/1/0: A 6, B 1, C 3, D 1 — A: 3 × min(6, B 1) + beat C 3×3 = 12
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C", "D"], T3_ROUNDS, { scale: "GAME_POINTS_3_1_0" }), "A")).toBe(12);
  });
});

describe("Sonneborn-Berger — unplayed rounds", () => {
  it.each([
    ["A", 4.5], // B 1.5 + C 1.5 + bye 1 × min(3, ½ × 3 rounds = 1.5)
    ["B", 2.25], // bye 1 × 1.5 + drew C 0.75
    ["C", 2.25],
  ])("T2 (byes): %s has %d", (id, v) => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C"], T2_ROUNDS), id)).toBe(v);
  });

  it.each([
    ["A", 1.5], // forfeit win: 1 × min(2, B 0.5) + beat C 1
    ["B", 0.25], // forfeit loss: 0 + drew D 0.25
    ["C", 0.5], // beat D 0.5
    ["D", 0.25], // drew B 0.25
  ])("T3 (forfeit): %s has %d", (id, v) => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C", "D"], T3_ROUNDS), id)).toBe(v);
  });

  it("a double forfeit is a forfeit loss for both: worth 0", () => {
    // R1: A-B --, C-D 1-0; R2: A-C 1-0, B-D ½ → A 1, B 0.5, C 1, D 0.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "--"), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ]);
    expect(calculateSonnebornBerger(ctx, "A")).toBe(1); // 0 + beat C 1
    expect(calculateSonnebornBerger(ctx, "B")).toBe(0.25); // 0 + drew D 0.25
  });

  it("a forfeit draw is a draw against a dummy capped by the scheduled opponent", () => {
    // R1: A-B =f, C-D 1-0; R2: A-C 1-0, B-D ½ → A 1.5, B 1, C 1, D 0.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "=f"), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "=")],
    ]);
    expect(calculateSonnebornBerger(ctx, "A")).toBe(1.5); // ½ × min(1.5, B 1) + beat C 1
    expect(calculateSonnebornBerger(ctx, "B")).toBe(0.75); // ½ × min(1, A 1.5) + drew D 0.25
  });

  it("a player withdrawn after round 1 and the players around him", () => {
    const ctx = ctxOf(
      ["A", "B", "C", player("D", 0, { active: false })],
      [
        [g("A", "D", "1-0"), g("B", "C", "=")],
        [g("A", "B", "="), bye("C")],
      ],
    );
    // D's round 2 (not paired after the withdrawal) is a zero-point bye in the
    // last round: D counts ½ more in the opponents' tiebreaks (16.3.2).
    expect(calculateSonnebornBerger(ctx, "A")).toBe(1); // beat D (0 + ½) + drew B 0.5
    expect(calculateSonnebornBerger(ctx, "B")).toBe(1.5);
    expect(calculateSonnebornBerger(ctx, "C")).toBe(1.5); // drew B 0.5 + bye 1 × min(1.5, ½ × 2)
    expect(calculateSonnebornBerger(ctx, "D")).toBe(0);
  });

  it("a player who never played: 0, also with points added (rounds not paired are zero-point byes: a loss)", () => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B", "C", "D", "E"], T3_ROUNDS), "E")).toBe(0);
    expect(
      calculateSonnebornBerger(ctxOf(["A", "B", "C", "D", player("E", 0, { pointsAdd: 1 })], T3_ROUNDS), "E"),
    ).toBe(0);
  });

  it("no rounds → 0", () => {
    expect(calculateSonnebornBerger(ctxOf(["A", "B"], []), "A")).toBe(0);
  });

  it("beating an opponent on 0 points is worth nothing, losing is always worth nothing", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")]]);
    expect(calculateSonnebornBerger(ctx, "A")).toBe(0);
    expect(calculateSonnebornBerger(ctx, "B")).toBe(0);
  });
});

describe("Sonneborn-Berger — invariants", () => {
  it("all games drawn: Sonneborn-Berger is exactly half the Buchholz", () => {
    const ids = ["A", "B", "C", "D"];
    const ctx = ctxOf(ids, [
      [g("A", "B", "="), g("C", "D", "=")],
      [g("A", "C", "="), g("B", "D", "=")],
      [g("D", "A", "="), g("B", "C", "=")],
    ]);
    for (const id of ids) {
      expect(calculateSonnebornBerger(ctx, id)).toBe(2.25);
      expect(calculateSonnebornBerger(ctx, id)).toBe(calculateBuchholz(ctx, id) / 2);
    }
  });

  it.each([1, 2, 3, 4])("round robin seed %d: SB never exceeds the Buchholz and is ≥ 0", (seed) => {
    const { ids, rounds } = randomRoundRobin(8, seed);
    const ctx = ctxOf(ids, rounds);
    for (const id of ids) {
      const sb = calculateSonnebornBerger(ctx, id);
      expect(sb).toBeGreaterThanOrEqual(0);
      expect(sb).toBeLessThanOrEqual(calculateBuchholz(ctx, id));
    }
  });

  it.each([5, 6])("seed %d: a player who won every game has SB equal to the Buchholz", (seed) => {
    const { ids, rounds } = randomRoundRobin(6, seed);
    // Force P1 to win every game
    const forced = rounds.map((r) =>
      r.map((p) =>
        p.whitePlayerId === "P1"
          ? { ...p, result: "WHITE_WIN" as const }
          : p.blackPlayerId === "P1"
            ? { ...p, result: "BLACK_WIN" as const }
            : p,
      ),
    );
    const ctx = ctxOf(ids, forced);
    expect(ctx.playerScores.get("P1")).toBe(5);
    expect(calculateSonnebornBerger(ctx, "P1")).toBe(calculateBuchholz(ctx, "P1"));
  });
});
