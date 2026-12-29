import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * StageGroup materialization (Phase 5 of docs/plans/multi-stage-pipeline.md
 * §Phased PRs 5 — "StageGroup wiring").
 *
 * Two independent concerns, tested separately:
 *
 *  - the PURE distribution rule (which seed lands in which group) — snake /
 *    serpentine over the stage-wide seed order, and the localized group labels;
 *  - the DB-facing rebuild helpers (`rebuildStageGroups`, `replaceStageSlots`,
 *    `assignSlotsToGroups`) which the stage CRUD routes and the rounds route
 *    both drive against a Prisma transaction client.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  assignSlotsToGroups,
  groupCountFromConfig,
  groupLabelForIndex,
  rebuildStageGroups,
  replaceStageSlots,
  snakeGroupAssignment,
  snakeGroupIndex,
} from "@/lib/stages/groups";
import { StageError } from "@/lib/stages/types";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

const deNames = bundleTranslator(de as Record<string, unknown>, "stages");
const enNames = bundleTranslator(en as Record<string, unknown>, "stages");
const deLabel = (i: number) => groupLabelForIndex(i, deNames);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("groupLabelForIndex", () => {
  test("letters the groups A, B, C … (German: exactly the old labels)", () => {
    expect(groupLabelForIndex(0, deNames)).toBe("Gruppe A");
    expect(groupLabelForIndex(1, deNames)).toBe("Gruppe B");
    expect(groupLabelForIndex(25, deNames)).toBe("Gruppe Z");
  });

  test("continues past Z with two letters instead of collapsing", () => {
    expect(groupLabelForIndex(26, deNames)).toBe("Gruppe AA");
    expect(groupLabelForIndex(27, deNames)).toBe("Gruppe AB");
  });

  test("rejects a negative or fractional index", () => {
    expect(() => groupLabelForIndex(-1, deNames)).toThrow();
    expect(() => groupLabelForIndex(1.5, deNames)).toThrow();
  });
});

describe("snakeGroupIndex — serpentine distribution by seed", () => {
  /**
   * WHY SNAKE AND NOT PLAIN ROUND-ROBIN (modulo): with `groupCount` groups and
   * seeds 1..N, plain modulo gives group A seeds 1, G+1, 2G+1, … i.e. the best
   * entrant of every single tier — a systematically stronger group. The snake
   * reverses every other tier, so group A gets seed 1 but also the WEAKEST
   * entrant of tier 2, which is the standard way to balance group strength.
   */
  test("first tier runs forward, second tier runs backward (4 groups)", () => {
    // Seeds 1..8 over 4 groups: A B C D | D C B A
    expect(snakeGroupAssignment(8, 4)).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
  });

  test("third tier runs forward again", () => {
    expect(snakeGroupAssignment(12, 4)).toEqual([0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3]);
  });

  test("2 groups of 8 (16 seeds) alternate A,B / B,A", () => {
    expect(snakeGroupAssignment(16, 2)).toEqual([
      0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0,
    ]);
  });

  test("balances the seed sums across groups better than plain modulo", () => {
    const groupCount = 4;
    const n = 16;
    const snakeSums = [0, 0, 0, 0];
    const moduloSums = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      snakeSums[snakeGroupIndex(i, groupCount)] += i + 1;
      moduloSums[i % groupCount] += i + 1;
    }
    const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(spread(snakeSums)).toBe(0);
    expect(spread(moduloSums)).toBeGreaterThan(0);
  });

  test("uneven field: the leftover seeds fill the tail tier in serpentine order", () => {
    // 10 seeds over 4 groups → tiers ABCD | DCBA | AB
    expect(snakeGroupAssignment(10, 4)).toEqual([0, 1, 2, 3, 3, 2, 1, 0, 0, 1]);
  });

  test("a single group means everybody is in group 0", () => {
    expect(snakeGroupAssignment(5, 1)).toEqual([0, 0, 0, 0, 0]);
  });

  test("groupCount < 1 is a programming error", () => {
    expect(() => snakeGroupIndex(0, 0)).toThrow();
  });
});

describe("groupCountFromConfig", () => {
  test("reads groupCount off a round-robin stage config", () => {
    expect(groupCountFromConfig({ pairingSystem: "ROUND_ROBIN", groupCount: 4 })).toBe(4);
  });

  test("legacy / ungrouped configs read as 0", () => {
    expect(groupCountFromConfig({})).toBe(0);
    expect(groupCountFromConfig(null)).toBe(0);
    expect(groupCountFromConfig({ pairingSystem: "SWISS" })).toBe(0);
    expect(groupCountFromConfig("nonsense")).toBe(0);
    expect(groupCountFromConfig({ groupCount: -2 })).toBe(0);
    expect(groupCountFromConfig({ groupCount: 2.5 })).toBe(0);
  });
});

// ─── DB-facing helpers ─────────────────────────────────────────────────────

interface FakeTx {
  stageGroup: {
    findMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
  };
  stageSlot: {
    findMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
}

function fakeTx(opts: {
  groups?: Array<{ id: string; index: number; label: string; stageId: string }>;
  slots?: Array<{
    id: string;
    seed: number;
    groupId: string | null;
    entryRank: number | null;
    playerId: string | null;
    teamId: string | null;
  }>;
  cutSeeded?: number;
} = {}): FakeTx {
  const groups = opts.groups ?? [];
  return {
    stageGroup: {
      findMany: vi.fn().mockResolvedValue(groups),
      create: vi
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: `g-${data.index}`, ...data }),
        ),
      update: vi.fn().mockImplementation(({ where, data }) =>
        Promise.resolve({ id: where.id, ...data }),
      ),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    stageSlot: {
      findMany: vi.fn().mockResolvedValue(opts.slots ?? []),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      update: vi.fn().mockResolvedValue({}),
      count: vi.fn().mockResolvedValue(opts.cutSeeded ?? 0),
    },
  };
}

describe("rebuildStageGroups", () => {
  test("creates the missing groups with lettered labels", async () => {
    const tx = fakeTx();
    const groups = await rebuildStageGroups(tx as never, "s1", 3, deLabel);
    expect(tx.stageGroup.create).toHaveBeenCalledTimes(3);
    expect(tx.stageGroup.create.mock.calls.map((c) => c[0].data)).toEqual([
      { stageId: "s1", index: 0, label: "Gruppe A" },
      { stageId: "s1", index: 1, label: "Gruppe B" },
      { stageId: "s1", index: 2, label: "Gruppe C" },
    ]);
    expect(groups.map((g) => g.index)).toEqual([0, 1, 2]);
  });

  test("keeps existing groups (and their ids) instead of recreating them", async () => {
    const tx = fakeTx({
      groups: [
        { id: "gA", index: 0, label: "Gruppe A", stageId: "s1" },
        { id: "gB", index: 1, label: "Gruppe B", stageId: "s1" },
      ],
    });
    const groups = await rebuildStageGroups(tx as never, "s1", 3, deLabel);
    expect(tx.stageGroup.create).toHaveBeenCalledTimes(1);
    expect(groups.map((g) => g.id)).toEqual(["gA", "gB", "g-2"]);
    expect(tx.stageGroup.deleteMany).not.toHaveBeenCalled();
  });

  test("shrinking the group count deletes the surplus groups", async () => {
    const tx = fakeTx({
      groups: [
        { id: "gA", index: 0, label: "Gruppe A", stageId: "s1" },
        { id: "gB", index: 1, label: "Gruppe B", stageId: "s1" },
        { id: "gC", index: 2, label: "Gruppe C", stageId: "s1" },
      ],
    });
    const groups = await rebuildStageGroups(tx as never, "s1", 2, deLabel);
    expect(tx.stageGroup.deleteMany).toHaveBeenCalledWith({
      where: { stageId: "s1", index: { gte: 2 } },
    });
    expect(groups).toHaveLength(2);
  });

  test("groupCount <= 1 removes every group (an ungrouped stage has no rows)", async () => {
    const tx = fakeTx({
      groups: [{ id: "gA", index: 0, label: "Gruppe A", stageId: "s1" }],
    });
    expect(await rebuildStageGroups(tx as never, "s1", 1, deLabel)).toEqual([]);
    expect(tx.stageGroup.deleteMany).toHaveBeenCalledWith({ where: { stageId: "s1" } });
  });
});

describe("replaceStageSlots", () => {
  test("writes one slot per entrant, seeded 1..N in the given order", async () => {
    const tx = fakeTx();
    const created = await replaceStageSlots(tx as never, "s1", ["p3", "p1", "p2"], false);
    expect(created).toBe(3);
    expect(tx.stageSlot.deleteMany).toHaveBeenCalledWith({ where: { stageId: "s1" } });
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [
        { stageId: "s1", seed: 1, playerId: "p3" },
        { stageId: "s1", seed: 2, playerId: "p1" },
        { stageId: "s1", seed: 3, playerId: "p2" },
      ],
    });
  });

  test("team stages write teamId", async () => {
    const tx = fakeTx();
    await replaceStageSlots(tx as never, "s1", ["t1", "t2"], true);
    expect(tx.stageSlot.createMany).toHaveBeenCalledWith({
      data: [
        { stageId: "s1", seed: 1, teamId: "t1" },
        { stageId: "s1", seed: 2, teamId: "t2" },
      ],
    });
  });

  test("refuses to touch a roster that came from a cut (entryRank set)", async () => {
    const tx = fakeTx({ cutSeeded: 8 });
    await expect(
      replaceStageSlots(tx as never, "s1", ["p1", "p2"], false),
    ).rejects.toBeInstanceOf(StageError);
    expect(tx.stageSlot.deleteMany).not.toHaveBeenCalled();
  });

  test("an empty field clears the roster without writing slots", async () => {
    const tx = fakeTx();
    expect(await replaceStageSlots(tx as never, "s1", [], false)).toBe(0);
    expect(tx.stageSlot.deleteMany).toHaveBeenCalled();
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
  });

  test("a duplicated entrant id is rejected (@@unique([stageId, playerId]))", async () => {
    const tx = fakeTx();
    await expect(
      replaceStageSlots(tx as never, "s1", ["p1", "p1"], false),
    ).rejects.toBeInstanceOf(StageError);
  });
});

describe("assignSlotsToGroups", () => {
  const groups = [
    { id: "gA", index: 0, label: "Gruppe A", stageId: "s1" },
    { id: "gB", index: 1, label: "Gruppe B", stageId: "s1" },
  ];

  function slot(seed: number, groupId: string | null = null) {
    return {
      id: `s${seed}`,
      seed,
      groupId,
      entryRank: null,
      playerId: `p${seed}`,
      teamId: null,
    };
  }

  test("snake-assigns the stage's slots by seed", async () => {
    const tx = fakeTx({ groups, slots: [slot(1), slot(2), slot(3), slot(4)] });
    const changed = await assignSlotsToGroups(tx as never, "s1", groups as never);
    expect(changed).toBe(4);
    expect(
      tx.stageSlot.update.mock.calls.map((c) => [c[0].where.id, c[0].data.groupId]),
    ).toEqual([
      ["s1", "gA"],
      ["s2", "gB"],
      ["s3", "gB"],
      ["s4", "gA"],
    ]);
  });

  test("slots already in the right group are not rewritten", async () => {
    const tx = fakeTx({
      groups,
      slots: [slot(1, "gA"), slot(2, "gB"), slot(3, "gB"), slot(4, "gA")],
    });
    expect(await assignSlotsToGroups(tx as never, "s1", groups as never)).toBe(0);
    expect(tx.stageSlot.update).not.toHaveBeenCalled();
  });

  test("no groups → every slot's groupId is cleared", async () => {
    const tx = fakeTx({ slots: [slot(1, "gA"), slot(2, null)] });
    expect(await assignSlotsToGroups(tx as never, "s1", [])).toBe(1);
    expect(tx.stageSlot.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { groupId: null },
    });
  });
});

/**
 * Group labels are persisted (`StageGroup.label`) and shown on standings,
 * public pages and exports, so they are named in the acting user's locale —
 * not "Gruppe A" for everybody. The German output stays byte-identical.
 */
describe("localized group labels", () => {
  test("groupLabelForIndex names groups through the caller's translator", () => {
    expect(groupLabelForIndex(0, deNames)).toBe("Gruppe A");
    expect(groupLabelForIndex(25, deNames)).toBe("Gruppe Z");
    expect(groupLabelForIndex(26, deNames)).toBe("Gruppe AA");
    expect(groupLabelForIndex(0, enNames)).toBe("Group A");
    expect(groupLabelForIndex(27, enNames)).toBe("Group AB");
  });

  test("rebuildStageGroups labels NEW groups with the caller's labeler", async () => {
    const tx = fakeTx();
    await rebuildStageGroups(tx as never, "s1", 2, (i) => groupLabelForIndex(i, enNames));
    expect(tx.stageGroup.create.mock.calls.map((c) => c[0].data.label)).toEqual(["Group A", "Group B"]);
  });

  test("rebuildStageGroups never rewrites an existing group's label", async () => {
    // A German pipeline edited by an English arbiter keeps "Gruppe A"; labels
    // are data (an older "Gruppe 1" is just as unique), and rewriting them
    // into whoever edits the stage next would make them flip-flop.
    const tx = fakeTx({
      groups: [
        { id: "gA", index: 0, label: "Gruppe A", stageId: "s1" },
        { id: "g1", index: 1, label: "Gruppe 2", stageId: "s1" },
      ],
    });
    const groups = await rebuildStageGroups(tx as never, "s1", 3, (i) => groupLabelForIndex(i, enNames));
    expect(tx.stageGroup.update).not.toHaveBeenCalled();
    expect(groups.map((g) => g.label)).toEqual(["Gruppe A", "Gruppe 2", "Group C"]);
  });
});
