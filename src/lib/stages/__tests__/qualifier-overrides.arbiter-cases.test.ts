import { describe, test, expect } from "vitest";

/**
 * The arbiter's hand-picked qualifier list and seed order, re-validated
 * against the stage's own table (nothing from the request is trusted): exactly
 * k distinct entrants of this stage; for a per-group cut, each group's share
 * of the list as the cut would send it; seeds a full permutation of 1..k.
 */

import { applySeedOverrides, resolveConfirmedQualifiers, validateOverrideGroupQuotas } from "../qualifier-overrides";
import type { SeedAssignment } from "../transition";

const roster = ["p1", "p2", "p3", "p4", "p5", "p6"];

describe("resolveConfirmedQualifiers", () => {
  test("the arbiter's list comes back in table order", () => {
    expect(resolveConfirmedQualifiers(["p6", "p1", "p4"], roster, 3)).toEqual(["p1", "p4", "p6"]);
  });

  test("the whole field confirmed: everybody, in table order", () => {
    expect(resolveConfirmedQualifiers([...roster].reverse(), roster, 6)).toEqual(roster);
  });

  test("a list of the right size with one name typed twice is refused", () => {
    expect(resolveConfirmedQualifiers(["p1", "p1", "p2"], roster, 3)).toBeNull();
  });

  test("ids are compared exactly: a differently cased id is not the player", () => {
    expect(resolveConfirmedQualifiers(["P1", "p2"], roster, 2)).toBeNull();
  });

  test("k = 0 accepts only an empty list (the schema never sends one)", () => {
    expect(resolveConfirmedQualifiers([], roster, 0)).toEqual([]);
  });
});

const rows = [
  { entrantId: "a1", groupIndex: 0, groupLabel: "A" },
  { entrantId: "a2", groupIndex: 0, groupLabel: "A" },
  { entrantId: "a3", groupIndex: 0, groupLabel: "A" },
  { entrantId: "b1", groupIndex: 1, groupLabel: "B" },
  { entrantId: "b2", groupIndex: 1, groupLabel: "B" },
  { entrantId: "b3", groupIndex: 1, groupLabel: "B" },
];

describe("validateOverrideGroupQuotas", () => {
  test("each group's share given per group (a widened group A of 3): exact shares pass", () => {
    const quotas = validateOverrideGroupQuotas({
      confirmedIds: ["a1", "a2", "a3", "b1"],
      ranking: rows,
      kPerGroup: 1,
      expectedByGroup: new Map([
        [0, 3],
        [1, 1],
      ]),
    });
    expect(quotas).toEqual([]);
  });

  test("a widened share not met names the group with selected and expected", () => {
    const quotas = validateOverrideGroupQuotas({
      confirmedIds: ["a1", "a2", "b1", "b2"],
      ranking: rows,
      kPerGroup: 1,
      expectedByGroup: new Map([
        [0, 3],
        [1, 1],
      ]),
    });
    expect(quotas).toEqual([
      { groupIndex: 0, groupLabel: "A", selected: 2, expected: 3 },
      { groupIndex: 1, groupLabel: "B", selected: 2, expected: 1 },
    ]);
  });

  test("a group the computed cut took nobody from owes nobody (shares given: no fallback to k)", () => {
    // The shares are the computed cut's (`planStageClose`): a group absent
    // from them sent nobody, so sending the computed cut back must pass.
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["a1", "a2"],
        ranking: rows,
        kPerGroup: 2,
        expectedByGroup: new Map([[0, 2]]),
      }),
    ).toEqual([]);
    expect(
      validateOverrideGroupQuotas({
        confirmedIds: ["a1", "b1"],
        ranking: rows,
        kPerGroup: 2,
        expectedByGroup: new Map([[0, 2]]),
      }),
    ).toEqual([
      { groupIndex: 0, groupLabel: "A", selected: 1, expected: 2 },
      { groupIndex: 1, groupLabel: "B", selected: 1, expected: 0 },
    ]);
  });

  test("an entrant outside every cut group fills no group's quota", () => {
    const withOutside = [...rows, { entrantId: "u1", groupIndex: null, groupLabel: null, outsideGroups: true }];
    const quotas = validateOverrideGroupQuotas({ confirmedIds: ["u1", "b1"], ranking: withOutside, kPerGroup: 1 });
    expect(quotas).toEqual([{ groupIndex: 0, groupLabel: "A", selected: 0, expected: 1 }]);
  });

  test("a group listed out of order is still reported in group order", () => {
    const shuffled = [rows[4], rows[0], rows[3], rows[1]];
    const quotas = validateOverrideGroupQuotas({ confirmedIds: ["a1", "a2", "b1"], ranking: shuffled, kPerGroup: 1 });
    expect(quotas.map((q) => q.groupLabel)).toEqual(["A"]);
  });

  test("three groups, the arbiter forgot group C entirely", () => {
    const three = [...rows, { entrantId: "c1", groupIndex: 2, groupLabel: "C" }];
    const quotas = validateOverrideGroupQuotas({ confirmedIds: ["a1", "b1", "b2"], ranking: three, kPerGroup: 1 });
    expect(quotas).toEqual([
      { groupIndex: 1, groupLabel: "B", selected: 2, expected: 1 },
      { groupIndex: 2, groupLabel: "C", selected: 0, expected: 1 },
    ]);
  });
});

describe("applySeedOverrides", () => {
  const seeding: SeedAssignment[] = [
    { seed: 1, entryRank: 1, playerId: "p1" },
    { seed: 2, entryRank: 2, playerId: "p2" },
    { seed: 3, entryRank: 5, playerId: "p5" },
  ];

  test("an identity permutation returns the same seeding", () => {
    expect(applySeedOverrides(seeding, [1, 2, 5].map((n, i) => ({ entrantId: `p${n}`, seed: i + 1 })))).toEqual(seeding);
  });

  test("rotating the seeds keeps every entryRank with its player", () => {
    const result = applySeedOverrides(seeding, [
      { entrantId: "p1", seed: 2 },
      { entrantId: "p2", seed: 3 },
      { entrantId: "p5", seed: 1 },
    ]);
    expect(result).toEqual([
      { seed: 1, entryRank: 5, playerId: "p5" },
      { seed: 2, entryRank: 1, playerId: "p1" },
      { seed: 3, entryRank: 2, playerId: "p2" },
    ]);
  });

  test("a fractional seed is refused", () => {
    expect(
      applySeedOverrides(seeding, [
        { entrantId: "p1", seed: 1.5 },
        { entrantId: "p2", seed: 2 },
        { entrantId: "p5", seed: 3 },
      ]),
    ).toBeNull();
  });

  test("an empty seeding with an empty override list stays empty", () => {
    expect(applySeedOverrides([], [])).toEqual([]);
  });
});
