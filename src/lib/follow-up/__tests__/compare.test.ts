/** The comparison between groups (docs/plans/one-tournament-stages-weights-profile.md, 1.3). */
import { compareGroups, drawLots } from "../compare";
import { assignByRules, checkRules, type PlacedEntrant, type PlaceRule } from "../rules";

const e = (group: number, place: number, points: number, possible: number, tiebreaks: [string, number][] = [], more: Partial<PlacedEntrant> = {}): PlacedEntrant => ({
  id: `${"ABCDEFGHIJKLMNOP"[group]}${place}`, name: `${group}/${place}`, group, place, rank: place, score: points, points, possible, tiebreaks: tiebreaks.map(([type, value]) => ({ type, value })), withdrawn: false, ...more,
});
const ids = (c: ReturnType<typeof compareGroups>[number]) => c.rows.filter((r) => r.in).map((r) => r.id);

it("4 of 5 is better than 3 of 4, and than 4 of 6", () => {
  const [c] = compareGroups([e(0, 2, 3, 4), e(1, 2, 4, 5), e(2, 2, 4, 6)], [{ from: 2, to: 2, best: 1, targetId: "f" }], ["f"]);
  expect(c.rows.map((r) => [r.id, r.in])).toEqual([["B2", true], ["A2", false], ["C2", false]]);
});

it("all winners and the 10 best of 12 runners-up, in groups of different sizes", () => {
  // Groups of 5 and 6: 4 and 5 games. The runner-up of group g scores g/2 more or less.
  const field = Array.from({ length: 12 }, (_, g) => {
    const possible = g % 2 === 0 ? 4 : 5;
    return [e(g, 1, possible, possible), e(g, 2, possible - 1 - (g >= 10 ? 1.5 : 0), possible), e(g, 3, 1, possible)];
  }).flat();
  const rules: PlaceRule[] = [{ from: 1, to: 1, targetId: "ko" }, { from: 2, to: 2, best: 10, targetId: "ko" }];
  const assigned = assignByRules(field, rules, ["ko"]);
  expect(assigned.size).toBe(22);
  expect(field.filter((x) => x.place === 2 && !assigned.has(x.id)).map((x) => x.id)).toEqual(["K2", "L2"]);
  expect(checkRules(rules, 6, ["ko"])).toEqual([]);
});

it("who is not among the best goes where the next rule says; a second comparison takes the next ones", () => {
  const field = [0, 1, 2, 3].map((g) => e(g, 2, 4 - g, 5));
  const way = (rules: PlaceRule[]) => Object.fromEntries([...assignByRules(field, rules, ["a", "b"])].map(([id, w]) => [id, w.targetId]));
  expect(way([{ from: 2, to: 2, best: 1, targetId: "a" }, { from: 2, to: null, targetId: "b" }])).toEqual({ A2: "a", B2: "b", C2: "b", D2: "b" });
  expect(way([{ from: 2, to: 2, best: 1, targetId: "a" }, { from: 2, to: 2, best: 2, targetId: "b" }])).toEqual({ A2: "a", B2: "b", C2: "b" });
});

it("equal shares: the tiebreaks that mean the same in both groups, the others are named", () => {
  const chain = (direct: number, buchholz: number, performance: number): [string, number][] => [["DIRECT_ENCOUNTER", direct], ["BUCHHOLZ", buchholz], ["PERFORMANCE", performance]];
  const rule: PlaceRule[] = [{ from: 2, to: 2, best: 1, targetId: "f" }];
  const [same] = compareGroups([e(0, 2, 3, 4, chain(1, 9, 2000)), e(1, 2, 3, 4, chain(0, 10, 1900))], rule, ["f"]);
  expect([ids(same), same.counted, same.skipped]).toEqual([["B2"], ["BUCHHOLZ", "PERFORMANCE"], ["DIRECT_ENCOUNTER"]]);
  const [other] = compareGroups([e(0, 2, 4, 4, chain(1, 9, 2000)), e(1, 2, 5, 5, chain(0, 10, 1900))], rule, ["f"]);
  expect([ids(other), other.counted, other.skipped]).toEqual([["A2"], ["PERFORMANCE"], ["DIRECT_ENCOUNTER", "BUCHHOLZ"]]);
});

it("still level at the cut: marked, and lots give exactly the open places", () => {
  const field = [e(0, 2, 4, 4), e(1, 2, 3, 4), e(2, 2, 3, 4), e(3, 2, 3, 4), e(4, 2, 1, 4)];
  const [c] = compareGroups(field, [{ from: 2, to: 2, best: 3, targetId: "f" }], ["f"]);
  expect(c.rows.map((r) => r.tied)).toEqual([false, true, true, true, false]);
  for (const x of [0, 0.3, 0.99]) {
    const winners = drawLots(c, () => x);
    expect(winners.size).toBe(2);
    for (const id of winners) expect(["B2", "C2", "D2"]).toContain(id);
  }
  // Level, but on one side of the cut: nothing to decide.
  expect(compareGroups(field, [{ from: 2, to: 2, best: 4, targetId: "f" }], ["f"])[0].rows.some((r) => r.tied)).toBe(false);
});

it("a withdrawn runner-up takes no place; \"to the end\" follows the field", () => {
  const field = [e(0, 2, 4, 4, [], { withdrawn: true }), e(1, 2, 1, 4)];
  expect(ids(compareGroups(field, [{ from: 2, to: 2, best: 1, targetId: "f" }], ["f"])[0])).toEqual(["B2"]);
  const table = (n: number) => Array.from({ length: n }, (_, i) => e(0, i + 1, 0, 0, [], { id: String(i + 1), group: null }));
  for (const n of [10, 20]) expect(assignByRules(table(n), [{ from: 1, to: 8, targetId: "a" }, { from: 9, to: null, targetId: "b" }], ["a", "b"]).size).toBe(n);
  expect(checkRules([{ from: 1, to: 8, targetId: "a" }, { from: 8, to: null, targetId: "b" }], 20, ["a", "b"])).toEqual([{ kind: "overlap", from: 8, to: 8 }]);
});
