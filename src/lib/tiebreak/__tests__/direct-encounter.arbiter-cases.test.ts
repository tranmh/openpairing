import { calculateDirectEncounter } from "../direct-encounter";
import { directEncounterBlocks } from "../direct-encounter-rank";
import { T1_ROUNDS, bye, ctxOf, g, player } from "./arbiter-tb-helpers";

/**
 * Direct encounter, FIDE C.07 art. 6 (effective 1 March 2026). The calculator
 * passes the tie group in `groupPlayerIds`; the value is the number of tied
 * players the player is ranked ahead of by direct encounter (0 = not
 * separated from anyone below):
 * - 6.2: all of them met each other → the points against each other decide,
 *   a subset still level is decided by their games among themselves;
 * - 6.3 (Swiss): not all met → only a player alone on top whatever the
 *   missing games give is ranked, then the next one; the rest is re-applied;
 * - 6.1.1: forfeits do not count (Swiss); in a schedule (round robin, 15.2)
 *   they do; 6.1.2: a pair that met more than once adds its average.
 */

const de = (ctx: ReturnType<typeof ctxOf>, id: string, group: string[]) =>
  calculateDirectEncounter(ctx, id, { groupPlayerIds: group });

describe("Direct encounter — two tied players", () => {
  it("the winner of their game is ranked ahead (1), the loser not (0)", () => {
    const ctx = ctxOf(["A", "B", "C"], [[g("A", "B", "0-1"), bye("C")]]);
    expect(de(ctx, "B", ["A", "B"])).toBe(1);
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
  });

  it("a drawn game separates nobody", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
    expect(de(ctx, "B", ["B", "C"])).toBe(0);
    expect(de(ctx, "C", ["B", "C"])).toBe(0);
  });

  it("players who never met are not separated", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], [[g("A", "C", "1-0"), g("B", "D", "1-0")]]);
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("met twice (6.1.2): the average decides — A 1 + ½ beats B 0 + ½", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")], [g("B", "A", "=")]]);
    expect(de(ctx, "A", ["A", "B"])).toBe(1);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("met twice with one win each: level", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")], [g("B", "A", "1-0")]]);
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("met twice, one of the games a forfeit (Swiss): only the game at the board counts", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "=")], [g("B", "A", "+-")]]);
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("a forfeit between them in a Swiss round is no encounter (6.1.1)", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "+-")]]);
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("a forfeit between them in a round robin (pre-determined pairings, 15.2) counts", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "+-")]], { scheduled: true });
    expect(de(ctx, "A", ["A", "B"])).toBe(1);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
  });

  it("a double forfeit separates nobody", () => {
    for (const scheduled of [false, true]) {
      const ctx = ctxOf(["A", "B"], [[g("A", "B", "--")]], { scheduled });
      expect(de(ctx, "A", ["A", "B"])).toBe(0);
      expect(de(ctx, "B", ["A", "B"])).toBe(0);
    }
  });

  it("a game left NOT_PLAYED is no encounter", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "np")]], { scheduled: true });
    expect(de(ctx, "A", ["A", "B"])).toBe(0);
  });

  it.each([
    ["MATCH_POINTS_2_1_0"],
    ["GAME_POINTS_3_1_0"],
  ] as const)("%s: the winner is ranked ahead, a draw separates nobody", (scale) => {
    const ctx = ctxOf(["A", "B", "C", "D"], [[g("A", "B", "1-0"), g("C", "D", "=")]], { scale });
    expect(de(ctx, "A", ["A", "B"])).toBe(1);
    expect(de(ctx, "B", ["A", "B"])).toBe(0);
    expect(de(ctx, "C", ["C", "D"])).toBe(0);
  });

  it("a player outside the group gets 0", () => {
    const ctx = ctxOf(["A", "B", "C"], [[g("A", "B", "1-0"), bye("C")]]);
    expect(de(ctx, "C", ["A", "B"])).toBe(0);
  });
});

describe("Direct encounter — three or more, all met (6.2)", () => {
  it("a cycle (A>B, B>C, C>A) separates nobody", () => {
    const ctx = ctxOf(["A", "B", "C"], [
      [g("A", "B", "1-0"), bye("C")],
      [g("B", "C", "1-0"), bye("A")],
      [g("C", "A", "1-0"), bye("B")],
    ]);
    for (const id of ["A", "B", "C"]) expect(de(ctx, id, ["A", "B", "C"])).toBe(0);
  });

  it("the mini table decides (A 2, B 1, C 0 → 2, 1, 0)", () => {
    const ctx = ctxOf(["A", "B", "C"], [
      [g("A", "B", "1-0"), bye("C")],
      [g("B", "C", "1-0"), bye("A")],
      [g("A", "C", "1-0"), bye("B")],
    ]);
    expect(de(ctx, "A", ["A", "B", "C"])).toBe(2);
    expect(de(ctx, "B", ["A", "B", "C"])).toBe(1);
    expect(de(ctx, "C", ["A", "B", "C"])).toBe(0);
  });

  it("a subset level in the mini table is decided by its own game (art. 6 re-applied)", () => {
    // A-B 1-0, A-C 0-1, A-D 1-0, B-C 1-0, B-D 1-0, C-D 0-1
    // mini table: A 2, B 2, C 1, D 1 → {A, B}: A beat B; {C, D}: D beat C
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "1-0"), g("C", "D", "0-1")],
      [g("A", "C", "0-1"), g("B", "D", "1-0")],
      [g("A", "D", "1-0"), g("B", "C", "1-0")],
    ]);
    const all = ["A", "B", "C", "D"];
    expect(all.map((id) => de(ctx, id, all))).toEqual([3, 2, 0, 1]);
  });

  it("T1 as one group: A first, B and C drew each other and stay level, D last", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
    const all = ["A", "B", "C", "D"];
    expect(all.map((id) => de(ctx, id, all))).toEqual([3, 1, 1, 0]);
  });

  it("games against players outside the group are ignored", () => {
    // T1: A and D met once (A won); their games against B and C do not count
    const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
    expect(de(ctx, "A", ["A", "D"])).toBe(1);
    expect(de(ctx, "D", ["A", "D"])).toBe(0);
  });
});

describe("Direct encounter — not all met (6.3 Swiss; nothing in a round robin)", () => {
  it("Swiss: A beat B and C, who never met — A is first whatever B-C would give; B, C level", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "1-0"), g("C", "D", "1-0")],
      [g("C", "A", "0-1"), g("B", "D", "1-0")],
    ]);
    expect(["A", "B", "C"].map((id) => de(ctx, id, ["A", "B", "C"]))).toEqual([2, 0, 0]);
  });

  it("Swiss: A beat B, C met neither — C could still reach A: nobody is ranked", () => {
    const ctx = ctxOf(["A", "B", "C", "D"], [[g("A", "B", "1-0"), g("C", "D", "1-0")]]);
    for (const id of ["A", "B", "C"]) expect(de(ctx, id, ["A", "B", "C"])).toBe(0);
  });

  it("Swiss: a draw at the top leaves the leader catchable — nobody is ranked", () => {
    // A-B ½, A-C 1-0, B-C never met: A 1.5, B 0.5 (+1 possible) → B could reach 1.5
    const ctx = ctxOf(["A", "B", "C", "D"], [
      [g("A", "B", "="), g("C", "D", "1-0")],
      [g("A", "C", "1-0"), g("B", "D", "1-0")],
    ]);
    for (const id of ["A", "B", "C"]) expect(de(ctx, id, ["A", "B", "C"])).toBe(0);
  });

  it("round robin (pre-determined, mid-event): A beat B and C, B-C not yet played — not applied", () => {
    const ctx = ctxOf(
      ["A", "B", "C", "D"],
      [
        [g("A", "B", "1-0"), g("C", "D", "1-0")],
        [g("C", "A", "0-1"), g("B", "D", "1-0")],
      ],
      { scheduled: true },
    );
    for (const id of ["A", "B", "C"]) expect(de(ctx, id, ["A", "B", "C"])).toBe(0);
  });

  it("a bye is never an encounter", () => {
    const ctx = ctxOf(["A", "B", "C"], [[g("A", "B", "1-0"), bye("C")]]);
    expect(["A", "B", "C"].map((id) => de(ctx, id, ["A", "B", "C"]))).toEqual([0, 0, 0]);
  });

  it("the pure ranking: second place assigned after the first (6.3, 'and so on')", () => {
    // A beat B, C, D; B beat C and D; C-D never met
    const blocks = directEncounterBlocks(
      ["A", "B", "C", "D"],
      [
        { a: "A", b: "B", scoresA: [1], scoresB: [0] },
        { a: "A", b: "C", scoresA: [1], scoresB: [0] },
        { a: "A", b: "D", scoresA: [1], scoresB: [0] },
        { a: "B", b: "C", scoresA: [1], scoresB: [0] },
        { a: "B", b: "D", scoresA: [1], scoresB: [0] },
      ],
      { winValues: [1], swiss: true },
    );
    expect(blocks).toEqual([["A"], ["B"], ["C", "D"]]);
  });
});

describe("Direct encounter — withdrawn players and degenerate groups", () => {
  it("a withdrawn player's game played before the withdrawal still counts", () => {
    const ctx = ctxOf(["A", player("B", 0, { active: false })], [[g("A", "B", "0-1")]]);
    expect(de(ctx, "B", ["A", "B"])).toBe(1);
  });

  const ctx = ctxOf(["A", "B", "C", "D"], T1_ROUNDS);
  it.each([
    [undefined],
    [[]],
    [["A"]],
  ])("a group of fewer than two (%j) gives 0", (group) => {
    expect(calculateDirectEncounter(ctx, "A", group === undefined ? undefined : { groupPlayerIds: group })).toBe(0);
  });

  it("no rounds yet → 0", () => {
    expect(de(ctxOf(["A", "B"], []), "A", ["A", "B"])).toBe(0);
  });
});
