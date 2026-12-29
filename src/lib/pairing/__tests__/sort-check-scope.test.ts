import { describe, test, expect } from "vitest";
import { getSortCheckScope } from "../sort-check-scope";

describe("getSortCheckScope — per-type table", () => {
  test.each([
    ["SWISS", {}, { order: true, boardOrder: false, fideRelevant: true }],
    ["WAM", {}, { order: true, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", {}, { order: true, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrSortOrder: "rank" }, { order: true, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrSortOrder: "rating" }, { order: false, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrSortOrder: "random" }, { order: false, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrMode: "manual" }, { order: false, boardOrder: false, fideRelevant: false }],
    ["KNOCKOUT", {}, { order: false, boardOrder: false, fideRelevant: false }],
    ["SWISS_TEAM", {}, { order: true, boardOrder: true, fideRelevant: true }],
    ["RR_TEAM", { rrSortOrder: "rank" }, { order: true, boardOrder: true, fideRelevant: false }],
    ["RR_TEAM", { rrSortOrder: "rating" }, { order: false, boardOrder: true, fideRelevant: false }],
    ["RR_TEAM", { rrMode: "manual" }, { order: false, boardOrder: true, fideRelevant: false }],
    ["KNOCKOUT_TEAM", {}, { order: false, boardOrder: true, fideRelevant: false }],
    ["SOMETHING_ELSE", {}, { order: false, boardOrder: false, fideRelevant: false }],
  ])("%s %j", (type, settings, expected) => {
    expect(getSortCheckScope(type, settings)).toEqual(expected);
  });
});

// R3: the scope must follow what each generator branch really does.
// round-robin.ts: manual → hand pairing; scheveningen / simultaneous → players
// in startingRank order, rrSortOrder never applied; standard (and grouped
// stages) → sortPlayersByRrOrder. rr-team.ts: manual → hand pairing; every
// other rrMode → the rrSortOrder-sorted team list.
describe("getSortCheckScope — rrMode × rrSortOrder follows the generator", () => {
  const ORDERS = ["rank", "rating", "random"] as const;

  test.each(ORDERS)("ROUND_ROBIN standard × %s", (rrSortOrder) => {
    expect(getSortCheckScope("ROUND_ROBIN", { rrMode: "standard", rrSortOrder }).order).toBe(
      rrSortOrder === "rank",
    );
  });

  test.each(ORDERS)("ROUND_ROBIN scheveningen × %s → always checked (startingRank order)", (rrSortOrder) => {
    expect(getSortCheckScope("ROUND_ROBIN", { rrMode: "scheveningen", rrSortOrder }).order).toBe(true);
  });

  test.each(ORDERS)("ROUND_ROBIN simultaneous × %s → always checked (startingRank order)", (rrSortOrder) => {
    expect(getSortCheckScope("ROUND_ROBIN", { rrMode: "simultaneous", rrSortOrder }).order).toBe(true);
  });

  test.each(ORDERS)("ROUND_ROBIN manual × %s → never (hand pairing)", (rrSortOrder) => {
    expect(getSortCheckScope("ROUND_ROBIN", { rrMode: "manual", rrSortOrder }).order).toBe(false);
  });

  test.each(ORDERS)("RR_TEAM standard × %s", (rrSortOrder) => {
    const scope = getSortCheckScope("RR_TEAM", { rrMode: "standard", rrSortOrder });
    expect(scope.order).toBe(rrSortOrder === "rank");
    expect(scope.boardOrder).toBe(true);
  });

  test.each(ORDERS)("RR_TEAM manual × %s → order never, boards always", (rrSortOrder) => {
    const scope = getSortCheckScope("RR_TEAM", { rrMode: "manual", rrSortOrder });
    expect(scope.order).toBe(false);
    expect(scope.boardOrder).toBe(true);
  });

  // N2: with stage groups the grouped branch runs first (round-robin.ts) and
  // applies sortPlayersByRrOrder — even for rrMode scheveningen/simultaneous,
  // which a stage-0 grouped pipeline can carry (POST /stages does not
  // constrain rrMode). Then rrSortOrder decides.
  test.each(["scheveningen", "simultaneous", "standard"])(
    "ROUND_ROBIN grouped stage × %s follows rrSortOrder",
    (rrMode) => {
      for (const rrSortOrder of ORDERS) {
        expect(
          getSortCheckScope("ROUND_ROBIN", { rrMode, rrSortOrder, grouped: true }).order,
        ).toBe(rrSortOrder === "rank");
      }
    },
  );

  test("ROUND_ROBIN grouped stage with rrMode manual is still hand-paired → never", () => {
    expect(getSortCheckScope("ROUND_ROBIN", { rrMode: "manual", grouped: true }).order).toBe(false);
  });

  test.each(ORDERS)("RR_TEAM scheveningen × %s → rr-team.ts treats it like standard", (rrSortOrder) => {
    expect(getSortCheckScope("RR_TEAM", { rrMode: "scheveningen", rrSortOrder }).order).toBe(
      rrSortOrder === "rank",
    );
  });
});
