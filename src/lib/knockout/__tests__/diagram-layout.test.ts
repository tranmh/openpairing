/**
 * The bracket tree's coordinates (docs/plans/knockout-live-tree.md): one-sided
 * and two-sided, hidden rounds, the match for third place with the losers' ways.
 */
import { describe, expect, it } from "vitest";
import { BOX_TABLE, DIAGRAM, boxSize, gameWidth, roundKeyOf, treeLayout, treeSections, type TreeOptions } from "../diagram-layout";
import { bracketView, type BracketColumn, type MatchViewGame, type MatchViewRound } from "../match-view";

const column = (index: number, count: number, next: (number | null)[], board: number | null = null) =>
  ({ koBracketType: "WINNER", koRoundIndex: index, matches: Array.from({ length: count }, (_, i) => ({ key: `${index}:${i}`, board })) as never[], next }) as unknown as BracketColumn;
const step = DIAGRAM.boxHeight + DIAGRAM.gap;
const third = () => ({ ...column(0, 1, [null]), koBracketType: "THIRD_PLACE" });

/** A bracket of `size` entrants, not one result in it. */
const field = (size: number) =>
  Array.from({ length: Math.log2(size) }, (_, r) => {
    const count = size / 2 ** (r + 1);
    return column(r, count, Array.from({ length: count }, (_, i) => (count === 1 ? null : Math.floor(i / 2))));
  });
const ys = (size: number, options?: TreeOptions) => treeLayout(field(size), options).columns.map((c) => c.matches.map((m) => m.y));

describe("from left to right", () => {
  it("a box stands level with the middle of the two that lead to it", () => {
    const y = ys(8);
    expect(y[0]).toEqual([0, 1, 2, 3].map((i) => DIAGRAM.header + i * step));
    expect(y[1]).toEqual([(y[0][0] + y[0][1]) / 2, (y[0][2] + y[0][3]) / 2]);
    expect(y[2]).toEqual([(y[1][0] + y[1][1]) / 2]);
  });

  it("one line per match that leads on", () => {
    expect(treeLayout(field(4)).lines).toHaveLength(2);
    expect(treeLayout([column(0, 2, [null, null]), column(1, 1, [null])]).lines).toEqual([]);
  });

  it("a line ends at the box, or before its board number", () => {
    const end = (board: number | null) => Number(treeLayout([column(0, 1, [0]), column(1, 1, [null], board)]).lines[0].split("H").at(-1));
    expect(end(null) - end(3)).toBeGreaterThan(DIAGRAM.boardWidth / 2);
  });

  it("never puts two boxes on top of each other, whatever the lines say", () => {
    for (const c of treeLayout([column(0, 4, [1, 1, 0, 0]), column(1, 3, [null, null, null])]).columns)
      for (let i = 1; i < c.matches.length; i++) expect(c.matches[i].y - c.matches[i - 1].y).toBeGreaterThanOrEqual(step);
  });

  it("boxes grow for a match of several games, by its fields, and the columns move apart", () => {
    const cells = (...stages: (null | "ARMAGEDDON")[]) => [{ matches: [{ cells: stages.map((stage) => ({ stage })) }] }];
    expect(boxSize(cells(null))).toEqual({ width: DIAGRAM.boxWidth, height: DIAGRAM.boxHeight });
    const box = boxSize(cells(null, null, null, null, "ARMAGEDDON"));
    expect(box.width).toBe(BOX_TABLE.name + 4 * BOX_TABLE.game + gameWidth("ARMAGEDDON") + BOX_TABLE.total);
    expect(treeLayout(field(4), { box }).columns[1].x).toBe(DIAGRAM.boardWidth + box.width + DIAGRAM.columnGap);
  });

  it("an empty section has no lines", () => {
    expect(treeLayout([]).lines).toEqual([]);
  });
});

describe("hidden rounds", () => {
  it("the first round hidden: the rest closes up, its lines are gone", () => {
    const shown = treeLayout(field(16), { hidden: new Set([roundKeyOf(field(16)[0])]) });
    expect(shown.columns.map((c) => c.koRoundIndex)).toEqual([1, 2, 3]);
    expect(shown.columns[0].x).toBe(0);
    expect(shown.lines).toHaveLength(4 + 2);
    expect(shown.columns.map((c) => c.matches.map((m) => m.y))).toEqual(ys(8));
  });

  it("a round in the middle hidden: the lines go on to the next round on show", () => {
    const { lines, columns } = treeLayout(field(16), { hidden: new Set(["WINNER-1"]) });
    expect(columns.map((c) => c.matches.length)).toEqual([8, 2, 1]);
    expect(lines).toHaveLength(8 + 2);
    // Four matches of the first round lead to one quarter of the next one shown.
    const ends = lines.slice(0, 8).map((l) => l.split("V")[1]);
    expect(new Set(ends.slice(0, 4)).size).toBe(1);
    expect(ends[0]).not.toBe(ends[4]);
  });
});

describe("from both sides", () => {
  it("64 in the field: 16 + 16 matches outside, the final in the middle", () => {
    const { columns, lines } = treeLayout(field(64), { twoSided: true });
    expect(columns.map((c) => [c.side, c.matches.length])).toEqual([
      ["left", 16], ["left", 8], ["left", 4], ["left", 2], ["left", 1],
      ["centre", 1],
      ["right", 1], ["right", 2], ["right", 4], ["right", 8], ["right", 16],
    ]);
    const xs = columns.map((c) => c.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(lines).toHaveLength(62);
    // Half as high as one-sided.
    expect(treeLayout(field(64), { twoSided: true }).height).toBeLessThan(treeLayout(field(64)).height * 0.55);
  });

  it("changing sides swaps the halves and nothing else", () => {
    const keys = (swap: boolean) => treeLayout(field(64), { twoSided: true, swap }).columns.map((c) => c.matches.map((m) => m.match.key));
    const [plain, swapped] = [keys(false), keys(true)];
    expect(swapped).toEqual([...plain].reverse());
    expect(swapped.flat().sort()).toEqual(plain.flat().sort());
  });

  it("every line runs towards the middle", () => {
    const { columns, lines } = treeLayout(field(64), { twoSided: true });
    const middle = columns[5].x;
    for (const l of lines) {
      const [from, to] = [Number(/^M([\d.]+)/.exec(l)![1]), Number(l.split("H").at(-1))];
      expect(from < middle ? to > from : to < from).toBe(true);
    }
  });

  it("the final hidden: the two halves stand side by side", () => {
    const { columns } = treeLayout(field(64), { twoSided: true, hidden: new Set(["WINNER-5"]) });
    expect(columns.map((c) => c.side)).toEqual([...Array(5).fill("left"), ...Array(5).fill("right")]);
  });
});

describe("the match for third place", () => {
  it.each([false, true])("stands right under the final, both semi-finals lead to it in red (two-sided: %s)", (twoSided) => {
    const { columns, lines, loserLines } = treeLayout(field(64), { twoSided, third: third() });
    const final = columns.find((c) => c.koRoundIndex === 5 && c.koBracketType === "WINNER")!.matches[0];
    const small = columns.find((c) => c.koBracketType === "THIRD_PLACE")!.matches[0];
    expect(small.x).toBe(final.x);
    expect(small.y).toBeGreaterThanOrEqual(final.y + step);
    expect(loserLines).toHaveLength(2);
    expect(lines).toHaveLength(62);
    for (const l of loserLines) expect(Number(/V([\d.]+)/.exec(l)![1])).toBe(small.y + DIAGRAM.boxHeight / 2);
  });

  it("goes with the final when that is hidden; no red lines without the semi-finals", () => {
    expect(treeLayout(field(8), { third: third(), hidden: new Set(["WINNER-2"]) }).columns.some((c) => c.koBracketType === "THIRD_PLACE")).toBe(false);
    expect(treeLayout(field(8), { third: third(), hidden: new Set(["WINNER-1"]) }).loserLines).toEqual([]);
  });
});

describe("treeSections: which bracket is drawn how", () => {
  const side = (n: number) => ({ id: `p${n}`, name: `P${n}`, seed: n });
  const round1 = (size: number): MatchViewRound => ({
    roundNumber: 1, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null,
    games: Array.from({ length: size / 2 }, (_, i): MatchViewGame => ({ id: `g${i}`, boardNumber: i + 1, result: "NOT_PLAYED", koBracketSlot: i + 1, koMatchNumber: 1, white: side(2 * i), black: side(2 * i + 1) })),
  });
  it.each([[8, false], [16, false], [32, false], [64, true], [128, true]])("%i in the field → from both sides: %s", (size, expected) => {
    const trees = treeSections(bracketView([round1(size)], { koTotalRounds: Math.log2(size), doubleElimination: false, thirdPlaceMatch: true }));
    expect(trees).toHaveLength(1);
    expect(trees[0].twoSided).toBe(expected);
    expect(trees[0].third?.koBracketType).toBe("THIRD_PLACE");
  });
});
