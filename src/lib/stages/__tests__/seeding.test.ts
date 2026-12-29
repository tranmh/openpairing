import { describe, test, expect } from "vitest";

/**
 * Seeding mappings for the stage that receives a cut's qualifiers (Phase 5 —
 * docs/plans/multi-stage-pipeline.md §Schema `transitionRule.seeding`).
 *
 * The result of every mapping is a SEED ORDER: position i in the returned array
 * gets `seed = i + 1`, and `generateBracketFromPlayerIds` /
 * `generateTeamBracket` treat seed order as bracket input, so seed order fully
 * determines the first-round matches (1v8, 4v5, 2v7, 3v6 for eight seeds).
 */

import {
  bracketFirstRoundSeedPairs,
  orderQualifiersForSeeding,
  type SeedableQualifier,
} from "@/lib/stages/seeding";
import { StageError } from "@/lib/stages/types";
import type { TransitionRule } from "@/lib/validations/stage";

function rule(over: Partial<TransitionRule> = {}): TransitionRule {
  return {
    kind: "TOP_K",
    k: 4,
    seeding: "PRESERVE_RANK",
    tieAtCut: "TIEBREAK",
    ...over,
  } as TransitionRule;
}

/** `groupCount` groups, `perGroup` qualifiers each: A1..A<n>, B1..B<n>, … */
function groupedQualifiers(groupCount: number, perGroup: number): SeedableQualifier[] {
  const letters = "ABCDEFGH";
  const out: SeedableQualifier[] = [];
  for (let g = 0; g < groupCount; g++) {
    for (let r = 1; r <= perGroup; r++) {
      out.push({ entrantId: `${letters[g]}${r}`, rank: r, groupIndex: g });
    }
  }
  return out;
}

function flat(n: number): SeedableQualifier[] {
  return Array.from({ length: n }, (_, i) => ({
    entrantId: `p${i + 1}`,
    rank: i + 1,
    groupIndex: null,
  }));
}

const ids = (qs: SeedableQualifier[]) => qs.map((q) => q.entrantId);

describe("PRESERVE_RANK — ungrouped stage", () => {
  test("keeps the ranking order untouched", () => {
    expect(ids(orderQualifiersForSeeding(flat(4), rule()))).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
  });
});

describe("PRESERVE_RANK — grouped stage", () => {
  test("interleaves the group tables by rank, then by group index", () => {
    // Input arrives group-major (A1,A2,B1,B2) because a grouped stage is ranked
    // per group; PRESERVE_RANK re-orders it rank-major.
    expect(ids(orderQualifiersForSeeding(groupedQualifiers(2, 2), rule()))).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
  });

  test("the tier is the position among the group's qualifiers, not the raw rank", () => {
    // Group A's second qualifier is its rank 3 (rank 2 withdrew). It must still
    // seed in the second tier next to B2, ahead of it because A comes first.
    const promoted: SeedableQualifier[] = [
      { entrantId: "A1", rank: 1, groupIndex: 0 },
      { entrantId: "A3", rank: 3, groupIndex: 0 },
      { entrantId: "B1", rank: 1, groupIndex: 1 },
      { entrantId: "B2", rank: 2, groupIndex: 1 },
    ];
    expect(ids(orderQualifiersForSeeding(promoted, rule()))).toEqual([
      "A1",
      "B1",
      "A3",
      "B2",
    ]);
  });

  test("uneven qualifier counts per group fill the tail tiers without holes", () => {
    const uneven: SeedableQualifier[] = [
      { entrantId: "A1", rank: 1, groupIndex: 0 },
      { entrantId: "A2", rank: 2, groupIndex: 0 },
      { entrantId: "A3", rank: 3, groupIndex: 0 },
      { entrantId: "B1", rank: 1, groupIndex: 1 },
    ];
    expect(ids(orderQualifiersForSeeding(uneven, rule()))).toEqual([
      "A1",
      "B1",
      "A2",
      "A3",
    ]);
  });

  test("four groups, top two each", () => {
    expect(ids(orderQualifiersForSeeding(groupedQualifiers(4, 2), rule()))).toEqual([
      "A1",
      "B1",
      "C1",
      "D1",
      "A2",
      "B2",
      "C2",
      "D2",
    ]);
  });
});

describe("CROSS_GROUP_SNAKE", () => {
  const snake = rule({ seeding: "CROSS_GROUP_SNAKE" });

  test("2 groups / top 2 produce the A1-vs-B2 and B1-vs-A2 bracket", () => {
    const ordered = ids(orderQualifiersForSeeding(groupedQualifiers(2, 2), snake));
    expect(ordered).toEqual(["A1", "B1", "A2", "B2"]);
    // Seeds 1..4 → matches 1v4 and 2v3.
    expect(bracketFirstRoundSeedPairs(4).map(([a, b]) => [ordered[a - 1], ordered[b - 1]])).toEqual([
      ["A1", "B2"],
      ["B1", "A2"],
    ]);
  });

  test("group winners are spread over seeds 1..groupCount (they meet latest)", () => {
    const ordered = ids(orderQualifiersForSeeding(groupedQualifiers(4, 2), snake));
    expect(ordered.slice(0, 4)).toEqual(["A1", "B1", "C1", "D1"]);
  });

  test.each([
    [2, 2],
    [2, 4],
    [4, 2],
    [8, 2],
    [4, 4],
  ])(
    "no first-round match is between two entrants of the same group (%i groups, top %i)",
    (groupCount, perGroup) => {
      const ordered = ids(orderQualifiersForSeeding(groupedQualifiers(groupCount, perGroup), snake));
      for (const [a, b] of bracketFirstRoundSeedPairs(ordered.length)) {
        expect(ordered[a - 1][0]).not.toBe(ordered[b - 1][0]);
      }
    },
  );

  test("an ungrouped ranking is refused — there is nothing to cross", () => {
    try {
      orderQualifiersForSeeding(flat(4), snake);
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "GROUPS_REQUIRED" });
    }
  });
});

describe("MANUAL", () => {
  test("behaves like PRESERVE_RANK — the arbiter's overrides are applied at close time", () => {
    const manual = rule({ seeding: "MANUAL" });
    expect(ids(orderQualifiersForSeeding(flat(4), manual))).toEqual(ids(flat(4)));
    expect(ids(orderQualifiersForSeeding(groupedQualifiers(2, 2), manual))).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
  });
});

describe("SEEDING_MAP", () => {
  function withMap(map: [number, number][]): TransitionRule {
    return rule({ seeding: "SEEDING_MAP", seedingMap: map });
  }

  test("moves each qualifier to its explicitly mapped seed", () => {
    // Rank 1 → seed 4, rank 2 → seed 3, rank 3 → seed 2, rank 4 → seed 1.
    const ordered = orderQualifiersForSeeding(
      flat(4),
      withMap([
        [1, 4],
        [2, 3],
        [3, 2],
        [4, 1],
      ]),
    );
    expect(ids(ordered)).toEqual(["p4", "p3", "p2", "p1"]);
  });

  test("the map's source key is the qualifier's position in the default seed order", () => {
    // Grouped: default order is A1,B1,A2,B2 → source 2 is B1.
    const ordered = orderQualifiersForSeeding(
      groupedQualifiers(2, 2),
      withMap([
        [1, 1],
        [2, 4],
        [3, 2],
        [4, 3],
      ]),
    );
    expect(ids(ordered)).toEqual(["A1", "A2", "B2", "B1"]);
  });

  test("a missing source rank is rejected, not silently appended", () => {
    try {
      orderQualifiersForSeeding(
        flat(4),
        withMap([
          [1, 1],
          [2, 2],
          [3, 3],
        ]),
      );
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      expect(err).toMatchObject({ code: "SEEDING_MAP_INVALID" });
      expect((err as StageError).details).toMatchObject({ expectedCount: 4, mappedCount: 3 });
    }
  });

  test("a source rank outside the qualifier set is rejected", () => {
    expect(() =>
      orderQualifiersForSeeding(
        flat(4),
        withMap([
          [1, 1],
          [2, 2],
          [3, 3],
          [9, 4],
        ]),
      ),
    ).toThrowError(StageError);
  });

  test("a duplicated source rank is rejected", () => {
    expect(() =>
      orderQualifiersForSeeding(
        flat(4),
        withMap([
          [1, 1],
          [1, 2],
          [3, 3],
          [4, 4],
        ]),
      ),
    ).toThrowError(StageError);
  });

  test("a duplicated target seed is rejected", () => {
    expect(() =>
      orderQualifiersForSeeding(
        flat(4),
        withMap([
          [1, 1],
          [2, 1],
          [3, 3],
          [4, 4],
        ]),
      ),
    ).toThrowError(StageError);
  });

  test("a target seed outside 1..k is rejected", () => {
    expect(() =>
      orderQualifiersForSeeding(
        flat(4),
        withMap([
          [1, 1],
          [2, 2],
          [3, 3],
          [4, 5],
        ]),
      ),
    ).toThrowError(StageError);
  });

  test("an absent seedingMap is rejected rather than treated as PRESERVE_RANK", () => {
    expect(() =>
      orderQualifiersForSeeding(flat(4), rule({ seeding: "SEEDING_MAP" })),
    ).toThrowError(StageError);
  });
});

describe("bracketFirstRoundSeedPairs", () => {
  test("mirrors the standard bracket: s vs N+1-s, in bracket order", () => {
    expect(bracketFirstRoundSeedPairs(4)).toEqual([
      [1, 4],
      [2, 3],
    ]);
    expect(bracketFirstRoundSeedPairs(8)).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
  });

  test("non-power-of-two sizes are refused (the caller pads first)", () => {
    expect(() => bracketFirstRoundSeedPairs(6)).toThrow();
  });
});
