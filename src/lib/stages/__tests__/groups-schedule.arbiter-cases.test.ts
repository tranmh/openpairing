import { describe, test, expect, vi } from "vitest";

/**
 * A group stage as the arbiter builds and plays it: the snake draw into
 * groups, the group letters, the Berger schedule of every group played side
 * by side (FIDE C.05 Berger tables: everybody meets everybody once per cycle,
 * an odd group gives each player exactly one bye per cycle, the second cycle
 * swaps the colours), and the seed order the group qualifiers enter the
 * bracket with (no first-round rematch of two players of the same group).
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  assignSlotsToGroups,
  groupCountFromConfig,
  groupLetters,
  rebuildStageGroups,
  replaceStageSlots,
  snakeGroupAssignment,
  snakeGroupIndex,
} from "../groups";
import { buildGroupedRoundRobinSchedule, stageCyclesFromConfig, type GroupedRound } from "../grouped-rr";
import { bracketFirstRoundSeedPairs, orderQualifiersForSeeding, type SeedableQualifier } from "../seeding";
import { StageError, type StageExecutor } from "../types";
import type { TransitionRule } from "@/lib/validations/stage";

// ─── Group letters ────────────────────────────────────────────────────────

describe("groupLetters", () => {
  test.each([
    [0, "A"],
    [7, "H"],
    [25, "Z"],
    [26, "AA"],
    [27, "AB"],
    [51, "AZ"],
    [52, "BA"],
    [701, "ZZ"],
    [702, "AAA"],
  ])("index %i is %s", (index, letters) => {
    expect(groupLetters(index)).toBe(letters);
  });

  test("the first 1000 groups all get distinct labels", () => {
    const labels = Array.from({ length: 1000 }, (_, i) => groupLetters(i));
    expect(new Set(labels).size).toBe(1000);
  });

  test.each([NaN, Infinity, -0.5])("%s is refused", (bad) => {
    expect(() => groupLetters(bad)).toThrow();
  });
});

// ─── Snake draw ───────────────────────────────────────────────────────────

describe("snake draw into groups", () => {
  const sizes = (assignment: number[], groups: number) =>
    Array.from({ length: groups }, (_, g) => assignment.filter((x) => x === g).length);
  const seedSums = (assignment: number[], groups: number) =>
    Array.from({ length: groups }, (_, g) => assignment.reduce((sum, x, i) => (x === g ? sum + i + 1 : sum), 0));

  test("12 players into 3 groups: A gets seeds 1, 6, 7, 12", () => {
    const assignment = snakeGroupAssignment(12, 3);
    expect(assignment.map((g, i) => (g === 0 ? i + 1 : null)).filter(Boolean)).toEqual([1, 6, 7, 12]);
  });

  test.each([
    [8, 2],
    [12, 3],
    [16, 4],
    [24, 4],
    [10, 5],
  ])("%i players into %i groups: equal sizes and equal seed sums (an even number of full tiers)", (n, g) => {
    const assignment = snakeGroupAssignment(n, g);
    expect(new Set(sizes(assignment, g))).toEqual(new Set([n / g]));
    expect(new Set(seedSums(assignment, g)).size).toBe(1);
  });

  test.each([
    [7, 2],
    [10, 3],
    [11, 4],
    [13, 4],
    [500, 7],
  ])("%i players into %i groups: group sizes differ by at most one", (n, g) => {
    const s = sizes(snakeGroupAssignment(n, g), g);
    expect(Math.max(...s) - Math.min(...s)).toBeLessThanOrEqual(1);
    expect(s.reduce((a, b) => a + b, 0)).toBe(n);
  });

  test("3 players into 4 groups: the 4th group stays empty (the stage cannot be played)", () => {
    expect(snakeGroupAssignment(3, 4)).toEqual([0, 1, 2]);
  });

  test("seed 1 is always in group A and seed 2 in group B", () => {
    for (const g of [2, 3, 4, 8]) {
      expect(snakeGroupIndex(0, g)).toBe(0);
      expect(snakeGroupIndex(1, g)).toBe(1);
    }
  });

  test("the last seed of the second tier comes back to group A", () => {
    expect(snakeGroupIndex(7, 4)).toBe(0);
  });

  test("an empty field assigns nobody", () => {
    expect(snakeGroupAssignment(0, 4)).toEqual([]);
  });

  test("a fractional position is refused", () => {
    expect(() => snakeGroupIndex(1.5, 2)).toThrow();
  });
});

describe("groupCountFromConfig", () => {
  test.each([
    [{ groupCount: 2 }, 2],
    [{ groupCount: 26 }, 26],
    [{ groupCount: 1 }, 0],
    [{ groupCount: 0 }, 0],
    [{ groupCount: -3 }, 0],
    [{ groupCount: "4" }, 0],
    [{ groupCount: null }, 0],
    [[4], 0],
    ["4", 0],
    [null, 0],
    [undefined, 0],
    [{}, 0],
  ])("%j reads as %i", (config, expected) => {
    expect(groupCountFromConfig(config)).toBe(expected);
  });
});

// ─── DB helpers with an in-memory tx ──────────────────────────────────────

function memoryTx(opts: {
  groups?: Array<{ id: string; index: number; label: string; stageId: string }>;
  slots?: Array<{ id: string; seed: number; groupId: string | null }>;
  cutSeeded?: number;
}) {
  const slotUpdates: Array<{ id: string; groupId: string | null }> = [];
  const tx = {
    stageGroup: {
      findMany: vi.fn(async () => opts.groups ?? []),
      create: vi.fn(async ({ data }: { data: { index: number; label: string; stageId: string } }) => ({ id: `new-${data.index}`, ...data })),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    stageSlot: {
      findMany: vi.fn(async () => opts.slots ?? []),
      count: vi.fn(async () => opts.cutSeeded ?? 0),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { groupId: string | null } }) => {
        slotUpdates.push({ id: where.id, groupId: data.groupId });
        return {};
      }),
    },
  };
  return { tx: tx as unknown as StageExecutor, raw: tx, slotUpdates };
}

describe("assignSlotsToGroups / rebuildStageGroups / replaceStageSlots", () => {
  const groups = ["A", "B", "C"].map((label, index) => ({ id: `g${label}`, index, label, stageId: "s" }));

  test("seven slots into three groups: A,B,C,C,B,A,A", async () => {
    const slots = Array.from({ length: 7 }, (_, i) => ({ id: `slot${i + 1}`, seed: i + 1, groupId: null }));
    const { tx, slotUpdates } = memoryTx({ slots });
    expect(await assignSlotsToGroups(tx, "s", groups)).toBe(7);
    expect(slotUpdates.map((u) => u.groupId)).toEqual(["gA", "gB", "gC", "gC", "gB", "gA", "gA"]);
  });

  test("groups handed over out of order are still filled by their index", async () => {
    const slots = [{ id: "x", seed: 1, groupId: null }];
    const { tx, slotUpdates } = memoryTx({ slots });
    await assignSlotsToGroups(tx, "s", [groups[2], groups[0], groups[1]]);
    expect(slotUpdates).toEqual([{ id: "x", groupId: "gA" }]);
  });

  test("an already correct draw rewrites nothing", async () => {
    const slots = [
      { id: "a", seed: 1, groupId: "gA" },
      { id: "b", seed: 2, groupId: "gB" },
      { id: "c", seed: 3, groupId: "gC" },
    ];
    const { tx, raw } = memoryTx({ slots });
    expect(await assignSlotsToGroups(tx, "s", groups)).toBe(0);
    expect(raw.stageSlot.update).not.toHaveBeenCalled();
  });

  test("ungrouping clears only the slots that carried a group", async () => {
    const slots = [
      { id: "a", seed: 1, groupId: "gA" },
      { id: "b", seed: 2, groupId: null },
    ];
    const { tx, slotUpdates } = memoryTx({ slots });
    expect(await assignSlotsToGroups(tx, "s", [])).toBe(1);
    expect(slotUpdates).toEqual([{ id: "a", groupId: null }]);
  });

  test("growing from 2 to 3 groups creates only group C, labelled by the caller", async () => {
    const { tx, raw } = memoryTx({ groups: groups.slice(0, 2) });
    const result = await rebuildStageGroups(tx, "s", 3, (i) => `Gruppe ${groupLetters(i)}`);
    expect(result.map((g) => g.label)).toEqual(["A", "B", "Gruppe C"]);
    expect(raw.stageGroup.create).toHaveBeenCalledTimes(1);
  });

  test("a non-integer group count is ungrouped: every group removed", async () => {
    const { tx, raw } = memoryTx({ groups });
    expect(await rebuildStageGroups(tx, "s", 2.5, () => "x")).toEqual([]);
    expect(raw.stageGroup.deleteMany).toHaveBeenCalledWith({ where: { stageId: "s" } });
  });

  test("re-seeding a roster that came from a cut is refused before anything is deleted", async () => {
    const { tx, raw } = memoryTx({ cutSeeded: 4 });
    await expect(replaceStageSlots(tx, "s", ["p1", "p2"], false)).rejects.toMatchObject({ code: "INVALID_OVERRIDES" });
    expect(raw.stageSlot.deleteMany).not.toHaveBeenCalled();
  });

  test("a duplicate in the field is refused before the cut check runs", async () => {
    const { tx, raw } = memoryTx({});
    await expect(replaceStageSlots(tx, "s", ["p1", "p1"], false)).rejects.toBeInstanceOf(StageError);
    expect(raw.stageSlot.count).not.toHaveBeenCalled();
  });
});

// ─── Grouped round-robin schedule ─────────────────────────────────────────

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const pairKey = (a: string, b: string) => [a, b].sort().join("|");

function gamesOf(schedule: GroupedRound[]) {
  return schedule.flatMap((round) =>
    round.pairings.filter((p) => p.blackId !== null).map((p) => ({ round: round.stageRoundNumber, ...p, blackId: p.blackId as string })),
  );
}

describe("grouped round robin: Berger invariants per group size", () => {
  const SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10];

  test.each(SIZES)("a group of %i: everybody meets everybody exactly once", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    const games = gamesOf(schedule);
    expect(games).toHaveLength((n * (n - 1)) / 2);
    expect(new Set(games.map((g) => pairKey(g.whiteId, g.blackId))).size).toBe((n * (n - 1)) / 2);
  });

  test.each(SIZES)("a group of %i: n-1 rounds when even, n when odd", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    expect(schedule).toHaveLength(n % 2 === 0 ? n - 1 : n);
  });

  test.each(SIZES)("a group of %i: every player is seated exactly once per round (a bye counts)", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    for (const round of schedule) {
      const seated = round.pairings.flatMap((p) => (p.blackId ? [p.whiteId, p.blackId] : [p.whiteId]));
      expect(seated.sort()).toEqual(ids("p", n).sort());
    }
  });

  test.each([3, 5, 7, 9])("an odd group of %i: one bye per round, every player exactly one bye", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    const byes = schedule.map((round) => round.pairings.filter((p) => p.blackId === null).map((p) => p.whiteId));
    expect(byes.every((b) => b.length === 1)).toBe(true);
    expect(byes.flat().sort()).toEqual(ids("p", n).sort());
  });

  test.each([2, 4, 6, 8, 10])("an even group of %i: no byes at all", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    expect(schedule.flatMap((r) => r.pairings).every((p) => p.blackId !== null)).toBe(true);
  });

  test.each([4, 6, 8, 10])("an even group of %i: every player's whites and blacks differ by at most one", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }]);
    const games = gamesOf(schedule);
    for (const id of ids("p", n)) {
      const whites = games.filter((g) => g.whiteId === id).length;
      const blacks = games.filter((g) => g.blackId === id).length;
      expect(Math.abs(whites - blacks)).toBeLessThanOrEqual(1);
    }
  });

  test.each([2, 3, 4, 5, 6])("a double round robin of %i: each pair twice, colours swapped in the second cycle", (n) => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", n) }], 2);
    const games = gamesOf(schedule);
    const byPair = new Map<string, Array<{ white: string }>>();
    for (const g of games) {
      const key = pairKey(g.whiteId, g.blackId);
      byPair.set(key, [...(byPair.get(key) ?? []), { white: g.whiteId }]);
    }
    expect(byPair.size).toBe((n * (n - 1)) / 2);
    for (const meetings of byPair.values()) {
      expect(meetings).toHaveLength(2);
      expect(meetings[0].white).not.toBe(meetings[1].white);
    }
  });

  test("three cycles of a group of 4: 9 rounds, each pair three times", () => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("p", 4) }], 3);
    expect(schedule).toHaveLength(9);
    expect(gamesOf(schedule)).toHaveLength(18);
  });
});

describe("grouped round robin: several groups side by side", () => {
  test("groups of 3, 4 and 5 run 5 rounds; the group of 4 sits out round 4 and 5 without phantom byes", () => {
    const schedule = buildGroupedRoundRobinSchedule([
      { groupIndex: 0, entrantIds: ids("a", 3) },
      { groupIndex: 1, entrantIds: ids("b", 4) },
      { groupIndex: 2, entrantIds: ids("c", 5) },
    ]);
    expect(schedule).toHaveLength(5);
    const groupBRounds = schedule.map((r) => r.pairings.filter((p) => p.groupIndex === 1).length);
    expect(groupBRounds).toEqual([2, 2, 2, 0, 0]);
    // A group of 3 runs 3 rounds (2 games + nothing in rounds 4, 5).
    const groupARounds = schedule.map((r) => r.pairings.filter((p) => p.groupIndex === 0).length);
    expect(groupARounds).toEqual([2, 2, 2, 0, 0]);
  });

  test("no game ever pairs players of two different groups", () => {
    const groups = [
      { groupIndex: 0, entrantIds: ids("a", 5) },
      { groupIndex: 1, entrantIds: ids("b", 6) },
    ];
    for (const g of gamesOf(buildGroupedRoundRobinSchedule(groups))) {
      expect(g.whiteId[0]).toBe(g.blackId[0]);
      expect(g.whiteId[0]).toBe(g.groupIndex === 0 ? "a" : "b");
    }
  });

  test("a round lists group A's pairings before group B's, whatever the input order", () => {
    const schedule = buildGroupedRoundRobinSchedule([
      { groupIndex: 1, entrantIds: ids("b", 4) },
      { groupIndex: 0, entrantIds: ids("a", 4) },
    ]);
    for (const round of schedule) {
      const order = round.pairings.map((p) => p.groupIndex);
      expect(order).toEqual([...order].sort((x, y) => x - y));
    }
  });

  test("stage round numbers run 1..n inside the stage", () => {
    const schedule = buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("a", 6) }]);
    expect(schedule.map((r) => r.stageRoundNumber)).toEqual([1, 2, 3, 4, 5]);
  });

  test("one group of one player in an otherwise playable stage refuses the whole schedule, naming the group", () => {
    try {
      buildGroupedRoundRobinSchedule([
        { groupIndex: 0, entrantIds: ids("a", 4) },
        { groupIndex: 3, entrantIds: ["lonely"] },
      ]);
      throw new Error("expected GROUP_TOO_SMALL");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect((err as StageError).code).toBe("GROUP_TOO_SMALL");
      expect((err as StageError).details).toEqual({ groupIndex: 3, size: 1 });
    }
  });

  test("an empty group (more groups than players) is GROUP_TOO_SMALL", () => {
    expect(() =>
      buildGroupedRoundRobinSchedule([
        { groupIndex: 0, entrantIds: ids("a", 2) },
        { groupIndex: 1, entrantIds: [] },
      ]),
    ).toThrow(StageError);
  });

  test.each([0, 5, 1.5])("cycles = %s is refused", (cycles) => {
    expect(() => buildGroupedRoundRobinSchedule([{ groupIndex: 0, entrantIds: ids("a", 4) }], cycles)).toThrow();
  });
});

describe("stageCyclesFromConfig", () => {
  test.each([
    [{ doubleRound: true }, 1, 2],
    [{ doubleRound: false }, 2, 1],
    [{ doubleRound: "true" }, 1, 1],
    [{}, 2, 2],
    [{}, 4, 4],
    [{}, 5, 1],
    [{}, 0, 1],
    [{}, 2.5, 1],
    [null, 3, 3],
    [[true], 2, 2],
  ])("config %j with replays %s → %i cycles", (config, replays, expected) => {
    expect(stageCyclesFromConfig(config, replays)).toBe(expected);
  });
});

// ─── Seed order of group qualifiers ───────────────────────────────────────

const snake: TransitionRule = { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" };
const preserve: TransitionRule = { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };

function qualifiers(groups: number, k: number): SeedableQualifier[] {
  return Array.from({ length: groups }, (_, g) =>
    Array.from({ length: k }, (_, r) => ({ entrantId: `${String.fromCharCode(65 + g)}${r + 1}`, rank: r + 1, groupIndex: g })),
  ).flat();
}

describe("seed order of group qualifiers into a bracket", () => {
  test.each([
    [2, 1],
    [2, 2],
    [2, 4],
    [4, 1],
    [4, 2],
    [4, 4],
    [8, 2],
    [16, 1],
  ])("%i groups × top %i: no first-round match between two players of one group", (g, k) => {
    const order = orderQualifiersForSeeding(qualifiers(g, k), snake);
    const n = g * k;
    if (n < 2) return;
    for (const [s1, s2] of bracketFirstRoundSeedPairs(n)) {
      expect(order[s1 - 1].groupIndex).not.toBe(order[s2 - 1].groupIndex);
    }
  });

  test("4 groups × top 2: every group winner holds a seed in 1..4", () => {
    const order = orderQualifiersForSeeding(qualifiers(4, 2), snake);
    expect(order.slice(0, 4).map((q) => q.entrantId)).toEqual(["A1", "B1", "C1", "D1"]);
  });

  test("inside a group the input order is kept (rank order from the cut)", () => {
    const qs: SeedableQualifier[] = [
      { entrantId: "A1", rank: 1, groupIndex: 0 },
      { entrantId: "A3", rank: 3, groupIndex: 0 },
      { entrantId: "B1", rank: 1, groupIndex: 1 },
      { entrantId: "B2", rank: 2, groupIndex: 1 },
    ];
    expect(orderQualifiersForSeeding(qs, snake).map((q) => q.entrantId)).toEqual(["A1", "B1", "A3", "B2"]);
  });

  test("a group sending three while another sends one (ALL_ADVANCE): the tail tiers have no holes", () => {
    const qs: SeedableQualifier[] = [
      { entrantId: "A1", rank: 1, groupIndex: 0 },
      { entrantId: "A2", rank: 2, groupIndex: 0 },
      { entrantId: "A2b", rank: 2, groupIndex: 0 },
      { entrantId: "B1", rank: 1, groupIndex: 1 },
    ];
    expect(orderQualifiersForSeeding(qs, snake).map((q) => q.entrantId)).toEqual(["A1", "B1", "A2", "A2b"]);
  });

  test("an ungrouped field under PRESERVE_RANK keeps the given order", () => {
    const qs = [
      { entrantId: "x", rank: 1 },
      { entrantId: "y", rank: 2 },
      { entrantId: "z", rank: 3 },
    ];
    expect(orderQualifiersForSeeding(qs, preserve).map((q) => q.entrantId)).toEqual(["x", "y", "z"]);
  });

  test("an identity seeding map gives the default order", () => {
    const rule: TransitionRule = { ...snake, seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 2], [3, 3], [4, 4]] };
    expect(orderQualifiersForSeeding(qualifiers(2, 2), rule).map((q) => q.entrantId)).toEqual(["A1", "B1", "A2", "B2"]);
  });

  test("a seeding map's source key is the interleaved position: [3,1] puts A2 on seed 1", () => {
    const rule: TransitionRule = { ...snake, seeding: "SEEDING_MAP", seedingMap: [[3, 1], [1, 2], [2, 3], [4, 4]] };
    expect(orderQualifiersForSeeding(qualifiers(2, 2), rule).map((q) => q.entrantId)).toEqual(["A2", "A1", "B1", "B2"]);
  });

  test("a seeding map with a zero source is refused", () => {
    const rule: TransitionRule = { ...preserve, seeding: "SEEDING_MAP", seedingMap: [[0, 1], [2, 2]] };
    expect(() => orderQualifiersForSeeding([{ entrantId: "x", rank: 1 }, { entrantId: "y", rank: 2 }], rule)).toThrow(StageError);
  });

  test.each([
    [2, [[1, 2]]],
    [4, [[1, 4], [4, 1]]],
    [8, [[1, 8], [8, 1]]],
  ] as const)("bracket of %i: seed 1 meets the last seed", (size, expectedFirst) => {
    const pairs = bracketFirstRoundSeedPairs(size);
    expect(pairs).toHaveLength(size / 2);
    expect(pairs.some(([a, b]) => a === expectedFirst[0][0] && b === expectedFirst[0][1])).toBe(true);
    for (const [a, b] of pairs) expect(a + b).toBe(size + 1);
  });

  test.each([0, 1, 3, 6, 12])("bracket of %i seeds is refused", (size) => {
    expect(() => bracketFirstRoundSeedPairs(size)).toThrow();
  });
});
