/** Who plays in which group of a Swiss (docs/plans/one-tournament-stages-weights-profile.md, 1.4). */
import { assignSwissGroups, readSwissGroups, swissGroupProblems, type GroupedPlayer } from "../assign";

const field = (n: number): GroupedPlayer[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, rating: 2000 - i * 10, group: null }));
const groups = (m: Map<string, number | null>, count: number) => Array.from({ length: count }, (_, g) => [...m].filter(([, at]) => at === g).map(([id]) => id));

it("by strength: the stronger half in A, whatever the starting list says; A takes the one left over", () => {
  const shuffled = [...field(7)].reverse();
  expect(groups(assignSwissGroups(shuffled, { count: 2, mode: "STRENGTH" }), 2).map((g) => g.sort())).toEqual([["p1", "p2", "p3", "p4"], ["p5", "p6", "p7"]]);
  expect(groups(assignSwissGroups(field(11), { count: 3, mode: "STRENGTH" }), 3).map((g) => g.length)).toEqual([4, 4, 3]);
});

it("mixed: about the same average in every group", () => {
  const all = field(20);
  const means = groups(assignSwissGroups(all, { count: 2, mode: "MIXED" }), 2).map((ids) => ids.reduce((sum, id) => sum + all.find((p) => p.id === id)!.rating, 0) / ids.length);
  expect(Math.abs(means[0] - means[1])).toBeLessThan(5);
});

it("by hand: the letter of the group; an unknown one is no group", () => {
  const list = field(4).map((p, i) => ({ ...p, group: ["B", "a", "C", null][i] }));
  expect([...assignSwissGroups(list, { count: 2, mode: "MANUAL" }).values()]).toEqual([1, 0, null, null]);
});

it("names what cannot be paired", () => {
  const assigned = new Map<string, number | null>([["a", 0], ["b", 0], ["c", 0], ["d", 0], ["e", 1], ["f", null]]);
  expect(swissGroupProblems(assigned, 2, 3)).toEqual({ open: ["f"], tooSmall: [1], tooFewForRounds: [] });
  expect(swissGroupProblems(assigned, 2, 4).tooFewForRounds).toEqual([0]);
});

it("a stage without a group count is one field", () => {
  expect(readSwissGroups({ pairingSystem: "SWISS" })).toBeNull();
  expect(readSwissGroups({ groupCount: 1 })).toBeNull();
  expect(readSwissGroups({ groupCount: 2 })).toEqual({ count: 2, mode: "STRENGTH" });
});
