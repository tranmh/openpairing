import { describe, test, expect } from "vitest";

/**
 * Grouped round-robin schedule (Phase 5 — docs/plans/multi-stage-pipeline.md
 * §Stage orchestration: "RR/groups → src/lib/pairing/round-robin.ts Berger per
 * StageGroup").
 *
 * Each round of a grouped stage is the UNION of the per-group Berger rounds; the
 * stage runs for as many rounds as its LARGEST group needs, and smaller groups
 * simply contribute nothing to the tail rounds. Pure function — no DB, no
 * Prisma, no round numbering (the rounds route offsets the stage-local numbers
 * onto the tournament's continuous global numbering).
 */

import {
  buildGroupedRoundRobinSchedule,
  stageCyclesFromConfig,
} from "@/lib/stages/grouped-rr";
import { generateRoundRobinSchedule } from "@/lib/pairing/round-robin";
import { StageError } from "@/lib/stages/types";

/** Group of `n` entrants named `<prefix>1..<prefix>n`, in seed order. */
function group(groupIndex: number, prefix: string, n: number) {
  return {
    groupIndex,
    entrantIds: Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`),
  };
}

function pairKeys(round: { pairings: Array<{ whiteId: string | null; blackId: string | null }> }) {
  return round.pairings.map((p) => `${p.whiteId ?? "-"}/${p.blackId ?? "-"}`);
}

describe("buildGroupedRoundRobinSchedule — two equal groups", () => {
  const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 4), group(1, "b", 4)]);

  test("runs groupSize - 1 rounds", () => {
    expect(schedule).toHaveLength(3);
    expect(schedule.map((r) => r.stageRoundNumber)).toEqual([1, 2, 3]);
  });

  test("every round holds both groups' pairings, groups in index order", () => {
    for (const round of schedule) {
      expect(round.pairings).toHaveLength(4);
      expect(round.pairings.map((p) => p.groupIndex)).toEqual([0, 0, 1, 1]);
    }
  });

  test("pairings never cross a group boundary", () => {
    for (const round of schedule) {
      for (const p of round.pairings) {
        const prefix = p.groupIndex === 0 ? "a" : "b";
        expect(p.whiteId?.startsWith(prefix)).toBe(true);
        expect(p.blackId?.startsWith(prefix)).toBe(true);
      }
    }
  });

  test("each entrant meets every group-mate exactly once", () => {
    const met = new Map<string, string[]>();
    for (const round of schedule) {
      for (const p of round.pairings) {
        met.set(p.whiteId!, [...(met.get(p.whiteId!) ?? []), p.blackId!]);
        met.set(p.blackId!, [...(met.get(p.blackId!) ?? []), p.whiteId!]);
      }
    }
    for (const [id, opponents] of met) {
      expect(new Set(opponents).size).toBe(3);
      expect(opponents.every((o) => o[0] === id[0])).toBe(true);
    }
  });

  test("colors follow Berger per group — the schedule delegates, it does not re-derive", () => {
    const berger = generateRoundRobinSchedule(4);
    for (let r = 0; r < berger.length; r++) {
      const expected = berger[r].pairings.map((p) => `a${p.home}/a${p.away}`);
      const actual = schedule[r].pairings
        .filter((p) => p.groupIndex === 0)
        .map((p) => `${p.whiteId}/${p.blackId}`);
      expect(actual).toEqual(expected);
    }
  });
});

describe("buildGroupedRoundRobinSchedule — uneven groups", () => {
  test("the stage lasts as long as the LARGEST group needs", () => {
    // Group A: 5 entrants → 5 Berger rounds (with a bye each round).
    // Group B: 4 entrants → 3 rounds.
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 5), group(1, "b", 4)]);
    expect(schedule).toHaveLength(5);
    expect(schedule[4].pairings.every((p) => p.groupIndex === 0)).toBe(true);
  });

  test("the smaller group contributes nothing to the tail rounds (no phantom byes)", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 5), group(1, "b", 4)]);
    const groupBRounds = schedule.filter((r) =>
      r.pairings.some((p) => p.groupIndex === 1),
    );
    expect(groupBRounds).toHaveLength(3);
  });

  test("an odd group's bye is reported as a one-sided pairing (real entrant plays White)", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 3)]);
    const byes = schedule.flatMap((r) => r.pairings.filter((p) => p.blackId === null));
    expect(byes).toHaveLength(3);
    expect(byes.every((p) => p.whiteId !== null)).toBe(true);
    // Every entrant of an odd group sits out exactly once per cycle.
    expect(new Set(byes.map((p) => p.whiteId)).size).toBe(3);
  });
});

describe("buildGroupedRoundRobinSchedule — group sizes at the edges", () => {
  test("a two-entrant group plays a single round (Berger needs 3+)", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 2)]);
    expect(schedule).toHaveLength(1);
    expect(pairKeys(schedule[0])).toEqual(["a1/a2"]);
  });

  test("a two-entrant group with two cycles mirrors the colors", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 2)], 2);
    expect(schedule).toHaveLength(2);
    expect(pairKeys(schedule[0])).toEqual(["a1/a2"]);
    expect(pairKeys(schedule[1])).toEqual(["a2/a1"]);
  });

  test("a one-entrant group is refused — it has no round-robin to play", () => {
    try {
      buildGroupedRoundRobinSchedule([group(0, "a", 4), group(1, "b", 1)]);
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "GROUP_TOO_SMALL" });
      expect((err as StageError).details).toMatchObject({ groupIndex: 1, size: 1 });
    }
  });

  test("no groups at all is refused", () => {
    expect(() => buildGroupedRoundRobinSchedule([])).toThrowError(StageError);
  });
});

describe("buildGroupedRoundRobinSchedule — cycles", () => {
  test("double round-robin doubles the rounds and mirrors colors", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(0, "a", 4)], 2);
    expect(schedule).toHaveLength(6);
    const first = pairKeys(schedule[0]);
    const mirrored = pairKeys(schedule[3]).map((k) => k.split("/").reverse().join("/"));
    expect(mirrored).toEqual(first);
  });

  test("uneven groups with two cycles still end together at the largest group's length", () => {
    const schedule = buildGroupedRoundRobinSchedule(
      [group(0, "a", 4), group(1, "b", 6)],
      2,
    );
    expect(schedule).toHaveLength(10); // 2 * (6 - 1)
  });

  test("an invalid cycle count is rejected", () => {
    expect(() => buildGroupedRoundRobinSchedule([group(0, "a", 4)], 0)).toThrow();
    expect(() => buildGroupedRoundRobinSchedule([group(0, "a", 4)], 1.5)).toThrow();
  });
});

describe("buildGroupedRoundRobinSchedule — determinism", () => {
  test("identical input yields an identical schedule", () => {
    const groups = [group(0, "a", 4), group(1, "b", 4)];
    expect(buildGroupedRoundRobinSchedule(groups)).toEqual(
      buildGroupedRoundRobinSchedule(groups),
    );
  });

  test("groups are emitted in groupIndex order regardless of input order", () => {
    const schedule = buildGroupedRoundRobinSchedule([group(1, "b", 4), group(0, "a", 4)]);
    expect(schedule[0].pairings.map((p) => p.groupIndex)).toEqual([0, 0, 1, 1]);
  });
});

describe("stageCyclesFromConfig", () => {
  test("the stage's own doubleRound flag wins over the tournament's replays", () => {
    expect(stageCyclesFromConfig({ pairingSystem: "ROUND_ROBIN", doubleRound: true }, 1)).toBe(2);
    expect(stageCyclesFromConfig({ pairingSystem: "ROUND_ROBIN", doubleRound: false }, 3)).toBe(1);
  });

  test("without the flag the tournament's replays apply (classic behavior)", () => {
    expect(stageCyclesFromConfig({ pairingSystem: "ROUND_ROBIN" }, 2)).toBe(2);
    expect(stageCyclesFromConfig({}, 4)).toBe(4);
  });

  test("a missing or nonsensical replays value falls back to a single cycle", () => {
    expect(stageCyclesFromConfig({}, null)).toBe(1);
    expect(stageCyclesFromConfig({}, undefined)).toBe(1);
    expect(stageCyclesFromConfig({}, 0)).toBe(1);
    expect(stageCyclesFromConfig({}, 9)).toBe(9);
    expect(stageCyclesFromConfig(null, 2)).toBe(2);
  });
});
