import { describe, expect, it } from "vitest";
import { placeEntrants } from "../load";
import { nextRule, previewFinal, readWay, wayKey } from "../preview";
import { assignByRules, bySeed, checkRules, splitTies, type PlacedEntrant, type PlaceRule } from "../rules";

/** `groups` tables of `size` entrants: "A1" is the first of group 0. */
const field = (groups: number, size: number): PlacedEntrant[] =>
  Array.from({ length: groups * size }, (_, i) => {
    const group = Math.floor(i / size);
    const place = (i % size) + 1;
    const id = `${String.fromCharCode(65 + group)}${place}`;
    return { id, name: id, group, place, rank: place, withdrawn: false };
  });
const FINALS: PlaceRule[] = [
  { from: 1, to: 2, targetId: "a" },
  { from: 3, to: 4, targetId: "b" },
];

describe("checkRules", () => {
  it("every place once: nothing to say, eliminated counts as assigned", () => {
    expect(checkRules(FINALS, 4, ["a", "b"])).toEqual([]);
    expect(checkRules([FINALS[0], { from: 3, to: 4, targetId: null }], 4, ["a"])).toEqual([]);
  });

  it("names overlaps as ranges; a place nobody names is out, not a problem", () => {
    expect(checkRules([{ from: 2, to: 4, targetId: "a" }, { from: 3, to: 5, targetId: "b" }], 8, ["a", "b"])).toEqual([{ kind: "overlap", from: 3, to: 4 }]);
    expect(checkRules([{ from: 1, to: 2, targetId: "a" }], 8, ["a"])).toEqual([]);
  });

  it("the rule of a deleted stage sends nobody on", () => {
    expect(checkRules(FINALS, 4, ["a"])).toEqual([]);
    expect([...assignByRules(field(1, 4), FINALS, ["a"])].filter(([, a]) => a.targetId).map(([e]) => e)).toEqual(["A1", "A2"]);
  });
});

describe("assignByRules", () => {
  it("places 1–2 of every group to A, 3–4 to B", () => {
    const assigned = assignByRules(field(3, 4), FINALS, ["a", "b"]);
    const of = (id: string) => [...assigned].filter(([, a]) => a.targetId === id).map(([e]) => e);
    expect(of("a")).toEqual(["A1", "A2", "B1", "B2", "C1", "C2"]);
    expect(of("b")).toEqual(["A3", "A4", "B3", "B4", "C3", "C4"]);
  });

  it("winners of the groups above, the second below; withdrawn and unplaced entrants nowhere", () => {
    const entrants = field(2, 2).map((e) => (e.id === "B1" ? { ...e, withdrawn: true } : e));
    entrants.push({ id: "x", name: "x", group: null, place: null, rank: 9, withdrawn: false });
    const rules: PlaceRule[] = [
      { from: 1, to: 1, targetId: "a", bracket: "WINNER" },
      { from: 2, to: 2, targetId: "a", bracket: "LOSER" },
    ];
    expect(Object.fromEntries(assignByRules(entrants, rules, ["a"]))).toEqual({
      A1: { targetId: "a", bracket: "WINNER" },
      A2: { targetId: "a", bracket: "LOSER" },
      B2: { targetId: "a", bracket: "LOSER" },
    });
  });
});

it("seeds by place, then by group", () => {
  expect(field(3, 2).sort(bySeed).map((e) => e.id)).toEqual(["A1", "B1", "C1", "A2", "B2", "C2"]);
});

it("marks entrants of one rank who would go different ways", () => {
  const entrants = field(1, 4).map((e) => ({ ...e, rank: [1, 2, 2, 4][e.place! - 1] }));
  expect([...splitTies(entrants, assignByRules(entrants, FINALS, ["a", "b"]))]).toEqual(["A2", "A3"]);
  expect(splitTies(entrants, assignByRules(entrants, [{ from: 1, to: 4, targetId: "a" }], ["a"])).size).toBe(0);
});

describe("placeEntrants", () => {
  it("counts places without gaps, per group, leaves out who is in no group", () => {
    const row = (playerId: string, rank: number, groupIndex: number | null) => ({ playerId, teamId: null, rank, groupIndex, groupLabel: groupIndex === null ? null : `Gruppe ${"AB"[groupIndex]}`, outsideGroups: groupIndex === null, withdrawn: false }) as never;
    const { groups, entrants } = placeEntrants([row("b1", 1, 1), row("a1", 1, 0), row("a2", 1, 0), row("a3", 3, 0), row("out", 5, null)], new Map([["a1", "Anna"]]));
    expect(groups).toEqual(["Gruppe A", "Gruppe B"]);
    expect(entrants.map((e) => [e.id, e.group, e.place])).toEqual([["b1", 1, 1], ["a1", 0, 1], ["a2", 0, 2], ["a3", 0, 3], ["out", null, null]]);
    expect(entrants[1].name).toBe("Anna");
  });
});

describe("the preview of a stage", () => {
  const all = (n: number, bracket: (i: number) => "WINNER" | "LOSER" | null = () => null) => {
    const entrants = field(1, n);
    return { entrants, assigned: new Map(entrants.map((e, i) => [e.id, { targetId: "f", bracket: bracket(i) }])) };
  };
  const final = { id: "f", type: "KNOCKOUT" as const, doubleElimination: true, allUpper: false, upper: 4 as number | null };

  it("4 above, 8 below: no byes; one missing: the best seeded below has one", () => {
    const full = all(12);
    const p = previewFinal(final, full.entrants, full.assigned);
    expect([p.split!.upper.size, p.split!.lower.size, p.byes.size]).toEqual([4, 8, 0]);
    const short = all(11);
    const q = previewFinal(final, short.entrants, short.assigned);
    expect([q.split!.upper.size, q.split!.lower.size, [...q.byes]]).toEqual([4, 7, ["A5"]]);
  });

  it("brackets named by the rules split a bracket set to 'all above'", () => {
    const { entrants, assigned } = all(6, (i) => (i < 2 ? "WINNER" : "LOSER"));
    expect(previewFinal({ ...final, allUpper: true, upper: null }, entrants, assigned).split!.upper).toEqual(new Set(["A1", "A2"]));
  });

  it("a plain knockout has byes for the best seeded, a round robin none", () => {
    const { entrants, assigned } = all(6);
    expect(previewFinal({ ...final, doubleElimination: false, allUpper: true }, entrants, assigned)).toMatchObject({ split: null, byes: new Set(["A1", "A2"]) });
    expect(previewFinal({ ...final, type: "ROUND_ROBIN", doubleElimination: false }, entrants, assigned).byes.size).toBe(0);
  });
});

it("a new rule takes the first free place and the first stage without a rule", () => {
  expect(nextRule([FINALS[0]], 8, ["a", "b"])).toMatchObject({ from: 3, to: 3, targetId: "b" });
  expect(nextRule(FINALS, 8, ["a", "b"])).toMatchObject({ from: 5, targetId: "a" });
});

it("a way survives the select", () => {
  for (const way of [{ targetId: "a", bracket: null }, { targetId: "a", bracket: "LOSER" as const }]) expect(readWay(wayKey(way))).toEqual(way);
  expect(readWay(wayKey(null))).toBeNull();
});
