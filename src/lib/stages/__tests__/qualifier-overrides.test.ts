import { describe, test, expect } from "vitest";

/**
 * Pure override-validation helpers of the close route
 * (src/lib/stages/qualifier-overrides.ts).
 *
 * These are the only place where client-supplied ids/seeds are turned into a
 * next-stage roster, so every rejection path matters: a slip here writes a
 * bracket the arbiter never approved, or trips `@@unique([stageId, seed])`
 * halfway through the transaction instead of returning a clean 400.
 */

import {
  applySeedOverrides,
  resolveConfirmedQualifiers,
  validateOverrideGroupQuotas,
} from "../qualifier-overrides";
import type { SeedAssignment } from "@/lib/stages/transition";

const RANKED = ["p1", "p2", "p3", "p4", "p5", "p6"];

describe("resolveConfirmedQualifiers", () => {
  test("returns the confirmed ids in RANKING order, not request order", () => {
    expect(resolveConfirmedQualifiers(["p5", "p1", "p3"], RANKED, 3)).toEqual([
      "p1",
      "p3",
      "p5",
    ]);
  });

  test("accepts exactly the computed top-k", () => {
    expect(resolveConfirmedQualifiers(["p1", "p2"], RANKED, 2)).toEqual(["p1", "p2"]);
  });

  test("rejects too few / too many ids", () => {
    expect(resolveConfirmedQualifiers(["p1", "p2"], RANKED, 3)).toBeNull();
    expect(resolveConfirmedQualifiers(["p1", "p2", "p3", "p4"], RANKED, 3)).toBeNull();
  });

  test("rejects duplicates (which would silently shrink the field)", () => {
    expect(resolveConfirmedQualifiers(["p1", "p1", "p2"], RANKED, 3)).toBeNull();
  });

  test("rejects an id that is not in this stage's ranking", () => {
    expect(resolveConfirmedQualifiers(["p1", "p2", "outsider"], RANKED, 3)).toBeNull();
  });

  test("rejects an empty list", () => {
    expect(resolveConfirmedQualifiers([], RANKED, 0)).toEqual([]);
    expect(resolveConfirmedQualifiers([], RANKED, 4)).toBeNull();
  });
});

describe("applySeedOverrides", () => {
  const seeding: SeedAssignment[] = [
    { seed: 1, entryRank: 1, playerId: "p1" },
    { seed: 2, entryRank: 2, playerId: "p2" },
    { seed: 3, entryRank: 3, playerId: "p3" },
    { seed: 4, entryRank: 4, playerId: "p4" },
  ];

  test("reverses the seed order, keeping entryRank as provenance", () => {
    const out = applySeedOverrides(seeding, [
      { entrantId: "p1", seed: 4 },
      { entrantId: "p2", seed: 3 },
      { entrantId: "p3", seed: 2 },
      { entrantId: "p4", seed: 1 },
    ]);
    expect(out).toEqual([
      { seed: 1, entryRank: 4, playerId: "p4" },
      { seed: 2, entryRank: 3, playerId: "p3" },
      { seed: 3, entryRank: 2, playerId: "p2" },
      { seed: 4, entryRank: 1, playerId: "p1" },
    ]);
  });

  test("output is sorted by seed regardless of request order", () => {
    const out = applySeedOverrides(seeding, [
      { entrantId: "p3", seed: 1 },
      { entrantId: "p1", seed: 2 },
      { entrantId: "p4", seed: 3 },
      { entrantId: "p2", seed: 4 },
    ]);
    expect(out?.map((s) => s.playerId)).toEqual(["p3", "p1", "p4", "p2"]);
  });

  test("works for team seedings too", () => {
    const teamSeeding: SeedAssignment[] = [
      { seed: 1, entryRank: 1, teamId: "tm1" },
      { seed: 2, entryRank: 2, teamId: "tm2" },
    ];
    const out = applySeedOverrides(teamSeeding, [
      { entrantId: "tm2", seed: 1 },
      { entrantId: "tm1", seed: 2 },
    ]);
    expect(out).toEqual([
      { seed: 1, entryRank: 2, teamId: "tm2" },
      { seed: 2, entryRank: 1, teamId: "tm1" },
    ]);
  });

  test("rejects a partial list (would leave duplicate seeds)", () => {
    expect(applySeedOverrides(seeding, [{ entrantId: "p1", seed: 2 }])).toBeNull();
  });

  test("rejects a duplicated seed", () => {
    expect(
      applySeedOverrides(seeding, [
        { entrantId: "p1", seed: 1 },
        { entrantId: "p2", seed: 1 },
        { entrantId: "p3", seed: 3 },
        { entrantId: "p4", seed: 4 },
      ]),
    ).toBeNull();
  });

  test("rejects a duplicated entrant", () => {
    expect(
      applySeedOverrides(seeding, [
        { entrantId: "p1", seed: 1 },
        { entrantId: "p1", seed: 2 },
        { entrantId: "p3", seed: 3 },
        { entrantId: "p4", seed: 4 },
      ]),
    ).toBeNull();
  });

  test("rejects a seed outside 1..k", () => {
    expect(
      applySeedOverrides(seeding, [
        { entrantId: "p1", seed: 1 },
        { entrantId: "p2", seed: 2 },
        { entrantId: "p3", seed: 3 },
        { entrantId: "p4", seed: 9 },
      ]),
    ).toBeNull();
  });

  test("rejects an entrant who did not qualify", () => {
    expect(
      applySeedOverrides(seeding, [
        { entrantId: "p1", seed: 1 },
        { entrantId: "p2", seed: 2 },
        { entrantId: "p3", seed: 3 },
        { entrantId: "p9", seed: 4 },
      ]),
    ).toBeNull();
  });
});


/**
 * M6 — a `TOP_K_PER_GROUP` override has a SHAPE, not just a size.
 *
 * `resolveConfirmedQualifiers` only counts. Under "top 2 of each of four
 * groups" that accepts any eight entrants of the stage — including eight taken
 * from group A alone, which materializes a bracket three groups are missing
 * from, silently, stamped `arbiterResolvedTie` in the audit log as if a tie had
 * merely been broken.
 */
describe("validateOverrideGroupQuotas", () => {
  /** Four groups of three, ranked 1..3 inside each. */
  const GROUPED = [
    { entrantId: "a1", groupIndex: 0, groupLabel: "A" },
    { entrantId: "a2", groupIndex: 0, groupLabel: "A" },
    { entrantId: "a3", groupIndex: 0, groupLabel: "A" },
    { entrantId: "b1", groupIndex: 1, groupLabel: "B" },
    { entrantId: "b2", groupIndex: 1, groupLabel: "B" },
    { entrantId: "b3", groupIndex: 1, groupLabel: "B" },
    { entrantId: "c1", groupIndex: 2, groupLabel: "C" },
    { entrantId: "c2", groupIndex: 2, groupLabel: "C" },
    { entrantId: "c3", groupIndex: 2, groupLabel: "C" },
  ];

  test("accepts exactly k from every group", () => {
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["a1", "a2", "b1", "b2", "c1", "c2"],
        ranking: GROUPED,
        kPerGroup: 2,
      }),
    ).toEqual([]);
  });

  test("accepts a non-rank-order pick, as long as each group contributes k", () => {
    // The arbiter's whole point is to deviate from the computed cut.
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["a3", "a1", "b3", "b2", "c2", "c3"],
        ranking: GROUPED,
        kPerGroup: 2,
      }),
    ).toEqual([]);
  });

  test("rejects the right-sized list that comes from ONE group", () => {
    const invalid = validateOverrideGroupQuotas({
      confirmedIds: ["a1", "a2", "a3", "b1", "b2", "b3"],
      ranking: GROUPED,
      kPerGroup: 2,
    });
    // Six ids: the count check passes. The shape does not.
    expect(invalid.map((q) => [q.groupLabel, q.selected, q.expected])).toEqual([
      ["A", 3, 2],
      ["B", 3, 2],
      ["C", 0, 2],
    ]);
  });

  test("names an entirely unrepresented group with selected: 0", () => {
    const invalid = validateOverrideGroupQuotas({
      confirmedIds: ["a1", "a2", "b1", "b2"],
      ranking: GROUPED,
      kPerGroup: 2,
    });
    expect(invalid).toEqual([
      { groupIndex: 2, groupLabel: "C", selected: 0, expected: 2 },
    ]);
  });

  test("reports offending groups in group order, so the message is stable", () => {
    const invalid = validateOverrideGroupQuotas({
      confirmedIds: ["c1", "c2", "c3"],
      ranking: GROUPED,
      kPerGroup: 2,
    });
    expect(invalid.map((q) => q.groupIndex)).toEqual([0, 1, 2]);
  });

  test("falls back to the group index when a group has no label", () => {
    const invalid = validateOverrideGroupQuotas({
      confirmedIds: [],
      ranking: [
        { entrantId: "x", groupIndex: 0, groupLabel: null },
        { entrantId: "y", groupIndex: 1 },
      ],
      kPerGroup: 1,
    });
    expect(invalid.map((q) => [q.groupIndex, q.groupLabel])).toEqual([
      [0, null],
      [1, null],
    ]);
  });

  test("an ungrouped ranking is one bucket — k of k passes, anything else fails", () => {
    const ungrouped = ["p1", "p2", "p3"].map((entrantId) => ({ entrantId }));
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["p1", "p2"],
        ranking: ungrouped,
        kPerGroup: 2,
      }),
    ).toEqual([]);
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["p1"],
        ranking: ungrouped,
        kPerGroup: 2,
      }),
    ).toHaveLength(1);
  });

  test("ids that are not in the ranking simply do not count for any group", () => {
    // `resolveConfirmedQualifiers` already rejects strangers; this must not
    // credit them to a group and accidentally pass.
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["a1", "stranger", "b1", "b2", "c1", "c2"],
        ranking: GROUPED,
        kPerGroup: 2,
      }),
    ).toEqual([{ groupIndex: 0, groupLabel: "A", selected: 1, expected: 2 }]);
  });
});
