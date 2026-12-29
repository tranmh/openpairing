import { describe, test, expect } from "vitest";
import {
  flattenEvaluationsToSnapshots,
  toObservedDay,
  type FlattenableEvaluation,
} from "../flatten-history";

function evaluation(
  over: Partial<FlattenableEvaluation> = {},
): FlattenableEvaluation {
  return {
    legacyId: 1,
    pkz: "10012345",
    dwzNew: 1521,
    dwzNewIndex: 63,
    observedAt: new Date("2019-04-07T21:15:00.000Z"),
    ...over,
  };
}

describe("flattenEvaluationsToSnapshots", () => {
  test("maps an evaluation onto the RatingHistorySnapshot shape", () => {
    const { snapshots, collisions } = flattenEvaluationsToSnapshots([
      evaluation(),
    ]);
    expect(collisions).toBe(0);
    expect(snapshots).toEqual([
      {
        type: "DWZ",
        subjectKey: "10012345",
        rating: 1521,
        dwzIndex: 63,
        observedAt: new Date("2019-04-07T00:00:00.000Z"),
        validityPeriod: null,
      },
    ]);
  });

  test("keeps distinct days and distinct subjects", () => {
    const { snapshots, collisions } = flattenEvaluationsToSnapshots([
      evaluation({ legacyId: 1, observedAt: new Date("2019-04-07T10:00:00Z") }),
      evaluation({ legacyId: 2, observedAt: new Date("2019-04-08T10:00:00Z") }),
      evaluation({ legacyId: 3, pkz: "10099999" }),
    ]);
    expect(collisions).toBe(0);
    expect(snapshots).toHaveLength(3);
  });

  test("same-day collision keeps the higher dwzNewIndex", () => {
    const { snapshots, collisions } = flattenEvaluationsToSnapshots([
      evaluation({
        legacyId: 1,
        dwzNew: 1521,
        dwzNewIndex: 63,
        observedAt: new Date("2019-04-07T08:00:00Z"),
      }),
      evaluation({
        legacyId: 2,
        dwzNew: 1544,
        dwzNewIndex: 64,
        observedAt: new Date("2019-04-07T22:30:00Z"),
      }),
    ]);
    expect(collisions).toBe(1);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ rating: 1544, dwzIndex: 64 });
  });

  test("collision resolution is order-independent", () => {
    const a = evaluation({ legacyId: 1, dwzNew: 1521, dwzNewIndex: 63 });
    const b = evaluation({ legacyId: 2, dwzNew: 1544, dwzNewIndex: 64 });
    const forward = flattenEvaluationsToSnapshots([a, b]).snapshots;
    const backward = flattenEvaluationsToSnapshots([b, a]).snapshots;
    expect(forward).toEqual(backward);
  });

  test("ties on the index break on the higher rating, then the lower legacyId", () => {
    const byRating = flattenEvaluationsToSnapshots([
      evaluation({ legacyId: 1, dwzNew: 1500, dwzNewIndex: 63 }),
      evaluation({ legacyId: 2, dwzNew: 1600, dwzNewIndex: 63 }),
    ]).snapshots;
    expect(byRating[0].rating).toBe(1600);

    const byId = flattenEvaluationsToSnapshots([
      evaluation({ legacyId: 9, dwzNew: 1500, dwzNewIndex: 63 }),
      evaluation({ legacyId: 4, dwzNew: 1500, dwzNewIndex: 63 }),
    ]).snapshots;
    expect(byId).toHaveLength(1);
  });

  test("three evaluations on one day collapse to one, counting two collisions", () => {
    const { snapshots, collisions } = flattenEvaluationsToSnapshots([
      evaluation({ legacyId: 1, dwzNewIndex: 63, dwzNew: 1500 }),
      evaluation({ legacyId: 2, dwzNewIndex: 64, dwzNew: 1510 }),
      evaluation({ legacyId: 3, dwzNewIndex: 65, dwzNew: 1520 }),
    ]);
    expect(collisions).toBe(2);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ dwzIndex: 65 });
  });

  test("counts unusable rows instead of dropping them silently", () => {
    const result = flattenEvaluationsToSnapshots([
      evaluation({ legacyId: 1, pkz: "  " }),
      evaluation({ legacyId: 2, observedAt: null }),
      evaluation({ legacyId: 3, dwzNew: 0 }),
      evaluation({ legacyId: 4, observedAt: new Date("nope") }),
    ]);
    expect(result.snapshots).toHaveLength(0);
    expect(result.skipped).toEqual({ noSubject: 1, noDate: 2, noRating: 1 });
  });
});

describe("toObservedDay", () => {
  test("normalizes to UTC midnight", () => {
    expect(toObservedDay(new Date("2019-04-07T23:59:59.999Z"))).toEqual(
      new Date("2019-04-07T00:00:00.000Z"),
    );
  });
});
