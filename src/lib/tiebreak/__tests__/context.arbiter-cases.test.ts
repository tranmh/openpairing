import { buildContext } from "../context";
import { calculateBuchholz } from "../buchholz";
import { calculateSonnebornBerger } from "../sonneborn-berger";
import { calculatePerformance } from "../performance";
import { calculateRatingAvgOpponents } from "../simple";
import {
  T1_PLAYERS,
  T1_ROUNDS,
  T2_ROUNDS,
  T3_ROUNDS,
  bye,
  ctxOf,
  g,
  player,
  randomRoundRobin,
  roundsOf,
  settings,
} from "./arbiter-tb-helpers";

/**
 * buildContext: the scores and opponent lists every tiebreak reads.
 */

describe("buildContext — scores", () => {
  it.each([
    ["A", 2.5],
    ["B", 1.5],
    ["C", 1.5],
    ["D", 0.5],
  ])("T1: %s has %d", (id, v) => {
    expect(ctxOf(["A", "B", "C", "D"], T1_ROUNDS).playerScores.get(id)).toBe(v);
  });

  it.each([
    ["GAME_POINTS_1_HALF_0", 6],
    ["MATCH_POINTS_2_1_0", 12],
  ] as const)("T1 under %s: all points together = %d (one win's worth per played game)", (scale, total) => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale });
    expect([...ctx.playerScores.values()].reduce((a, b) => a + b, 0)).toBe(total);
  });

  it("3/1/0: a drawn game hands out 2, a decided one 3 — T1 totals 15", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" });
    expect([...ctx.playerScores.values()].reduce((a, b) => a + b, 0)).toBe(15);
  });

  it("T2: three full-point byes add 3 points to the 3 of the games", () => {
    const ctx = ctxOf(["A", "B", "C"], T2_ROUNDS);
    expect([...ctx.playerScores.values()].reduce((a, b) => a + b, 0)).toBe(6);
  });

  it("a double forfeit takes a point out of the table", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "--")]]);
    expect(ctx.playerScores.get("A")).toBe(0);
    expect(ctx.playerScores.get("B")).toBe(0);
  });

  it("points added by the arbiter are the starting score; negative values subtract", () => {
    const ctx = ctxOf(
      [player("A", 0, { pointsAdd: 1.5 }), player("B", 0, { pointsAdd: -1 })],
      [[g("A", "B", "=")]],
    );
    expect(ctx.playerScores.get("A")).toBe(2);
    expect(ctx.playerScores.get("B")).toBe(-0.5);
  });

  it("a registered player with no rounds has 0 and an empty opponent list", () => {
    const ctx = ctxOf(["A", "B", "Z"], [[g("A", "B", "1-0")]]);
    expect(ctx.playerScores.get("Z")).toBe(0);
    expect(ctx.playerOpponents.get("Z")).toEqual([]);
  });

  it.each([1, 2, 3])("round robin seed %d: the table sums to one point a game", (seed) => {
    const { ids, rounds } = randomRoundRobin(8, seed);
    const ctx = ctxOf(ids, rounds);
    const sum = ids.reduce((s, id) => s + ctx.playerScores.get(id)!, 0);
    expect(sum).toBe(28);
  });
});

describe("buildContext — opponent lists", () => {
  it("T1: A met B, C, D in rounds 1–3 with the scores on the board", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
    expect(ctx.playerOpponents.get("A")).toEqual([
      { opponentId: "B", score: 1, gameScore: 1, roundNumber: 1, isForfeit: false },
      { opponentId: "C", score: 0.5, gameScore: 0.5, roundNumber: 2, isForfeit: false },
      { opponentId: "D", score: 1, gameScore: 1, roundNumber: 3, isForfeit: false },
    ]);
  });

  it("2/1/0: the opponent entry carries tournament points and the normalized game result", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "=")], [g("B", "A", "0-1")]], { scale: "MATCH_POINTS_2_1_0" });
    expect(ctx.playerOpponents.get("A")!.map((o) => [o.score, o.gameScore])).toEqual([
      [1, 0.5],
      [2, 1],
    ]);
  });

  it("a bye is not an opponent", () => {
    const ctx = ctxOf(["A", "B", "C"], T2_ROUNDS);
    expect(ctx.playerOpponents.get("A")!.map((o) => o.opponentId)).toEqual(["B", "C"]);
  });

  it("a forfeit is an opponent entry flagged as not played, both sides", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T3_ROUNDS);
    expect(ctx.playerOpponents.get("A")![0]).toMatchObject({ opponentId: "B", score: 1, isForfeit: true });
    expect(ctx.playerOpponents.get("B")![0]).toMatchObject({ opponentId: "A", score: 0, isForfeit: true });
  });

  it("a forfeit draw is flagged as not played and worth a draw to both", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "=f")]]);
    expect(ctx.playerOpponents.get("A")![0]).toMatchObject({ score: 0.5, isForfeit: true });
    expect(ctx.playerOpponents.get("B")![0]).toMatchObject({ score: 0.5, isForfeit: true });
  });
});

describe("a game left NOT_PLAYED in a closed round (knockout match decided early)", () => {
  // Two-game match: A wins game 1, game 2 is never played.
  const players = [player("A", 1800), player("B", 1800)];
  const rounds = [[g("A", "B", "1-0")], [g("B", "A", "np")]];

  it("scores nobody anything", () => {
    const ctx = ctxOf(players, rounds);
    expect(ctx.playerScores.get("A")).toBe(1);
    expect(ctx.playerScores.get("B")).toBe(0);
  });

  it("is flagged as not played in the opponent list", () => {
    const ctx = ctxOf(players, rounds);
    expect(ctx.playerOpponents.get("A")![1]).toMatchObject({ opponentId: "B", isForfeit: true });
  });

  it("does not count as a lost game in the performance", () => {
    const ctx = ctxOf(players, rounds);
    expect(calculatePerformance(ctx, "A")).toBe(2600); // 1 / 1 against 1800: + 800 (Table 8.1.1)
    expect(calculatePerformance(ctx, "B")).toBe(1000); // 0 / 1 against 1800: − 800
    expect(calculateRatingAvgOpponents(ctx, "A")).toBe(1800);
  });

  it("is an unplayed round in Buchholz and Sonneborn-Berger (a dummy capped by the scheduled opponent)", () => {
    const ctx = ctxOf(players, rounds);
    expect(calculateBuchholz(ctx, "A")).toBe(0); // B 0 + dummy min(own 1, B 0)
    expect(calculateSonnebornBerger(ctx, "A")).toBe(0); // beat B (0) + 0 points awarded
  });
});

describe("buildContext — withdrawn players", () => {
  it("a withdrawn player keeps the games played before the withdrawal", () => {
    const ctx = ctxOf(["A", player("B", 0, { active: false })], [[g("A", "B", "0-1")]]);
    expect(ctx.playerScores.get("B")).toBe(1);
  });

  it("scheduled round robin: a forfeit draw after the last appearance does not credit the withdrawn player", () => {
    // C plays R1, then withdraws; R2 the schedule has C-B, entered as a forfeit draw.
    const ctx = ctxOf(
      ["A", "B", player("C", 0, { active: false })],
      [
        [g("A", "C", "0-1"), bye("B")],
        [g("C", "B", "=f"), bye("A")],
      ],
      { scheduled: true },
    );
    expect(ctx.playerScores.get("C")).toBe(1); // R1 win only
    expect(ctx.playerScores.get("B")).toBe(1.5); // R1 bye + R2 forfeit draw
    expect(ctx.creditCutoffs!.get("C")).toBe(1);
  });

  it("Swiss: a bye given to a player who later withdrew still counts", () => {
    const ctx = ctxOf(
      ["A", "B", player("C", 0, { active: false })],
      [[g("A", "B", "1-0"), bye("C")]],
    );
    expect(ctx.playerScores.get("C")).toBe(1);
  });

  it("explicit cutoffs win over the ones derived from the folded rounds (standings after round N)", () => {
    const players = ["A", "B", player("C", 0, { active: false })].map((p, i) =>
      typeof p === "string" ? player(p, 0, { startingRank: i + 1 }) : p,
    );
    const rounds = roundsOf([[g("A", "B", "1-0"), bye("C")]], true);
    const ctx = buildContext(players, rounds, settings(), new Map([["C", 0]]));
    expect(ctx.playerScores.get("C")).toBe(0);
    const derived = buildContext(players, rounds, settings());
    expect(derived.playerScores.get("C")).toBe(0); // scheduled, never appeared → cutoff 0
  });

  it("scheduled round robin: a forfeit win means the withdrawn player came — it counts and moves the cutoff", () => {
    const ctx = ctxOf(
      ["A", "B", player("C", 0, { active: false })],
      [
        [g("A", "C", "0-1"), bye("B")],
        [g("C", "B", "+-"), bye("A")],
      ],
      { scheduled: true },
    );
    expect(ctx.playerScores.get("C")).toBe(2);
    expect(ctx.creditCutoffs!.get("C")).toBe(2);
  });

  it("an active player is credited every row, cutoffs or not", () => {
    const ps = T1_PLAYERS;
    const ctx = buildContext(ps, roundsOf([[g("A", "B", "+-")]], true), settings(), new Map([["A", 0]]));
    expect(ctx.playerScores.get("A")).toBe(1);
  });
});
