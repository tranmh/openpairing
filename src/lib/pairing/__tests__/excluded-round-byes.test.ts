import { describe, it, expect } from "vitest";
import {
  getByeResult,
  buildExcludedRoundPairings,
  effectiveByePoints,
} from "../converter";

describe("getByeResult", () => {
  it("maps >= 1 to BYE (full point)", () => {
    expect(getByeResult(1)).toBe("BYE");
    expect(getByeResult(1.0)).toBe("BYE");
  });

  it("maps 0.5 to HALF_POINT_BYE", () => {
    expect(getByeResult(0.5)).toBe("HALF_POINT_BYE");
  });

  it("maps values in [0.5, 1) to HALF_POINT_BYE", () => {
    expect(getByeResult(0.75)).toBe("HALF_POINT_BYE");
    expect(getByeResult(0.999)).toBe("HALF_POINT_BYE");
  });

  it("maps values < 0.5 to ZERO_POINT_BYE", () => {
    expect(getByeResult(0)).toBe("ZERO_POINT_BYE");
    expect(getByeResult(0.49)).toBe("ZERO_POINT_BYE");
  });
});

describe("effectiveByePoints", () => {
  it("full bye (1.0): scales with the points system", () => {
    expect(effectiveByePoints(1, "GAME_POINTS_1_HALF_0")).toBe(1);
    expect(effectiveByePoints(1, "MATCH_POINTS_2_1_0")).toBe(2);
    expect(effectiveByePoints(1, "GAME_POINTS_3_1_0")).toBe(3);
  });

  it("half bye (0.5): worth the draw value of the points system", () => {
    expect(effectiveByePoints(0.5, "GAME_POINTS_1_HALF_0")).toBe(0.5);
    expect(effectiveByePoints(0.5, "MATCH_POINTS_2_1_0")).toBe(1);
    expect(effectiveByePoints(0.5, "GAME_POINTS_3_1_0")).toBe(1);
  });

  it("zero bye (0): always 0 regardless of points system", () => {
    expect(effectiveByePoints(0, "GAME_POINTS_1_HALF_0")).toBe(0);
    expect(effectiveByePoints(0, "MATCH_POINTS_2_1_0")).toBe(0);
    expect(effectiveByePoints(0, "GAME_POINTS_3_1_0")).toBe(0);
  });

  it("quantises intermediate values to the same buckets as getByeResult", () => {
    // [0.5, 1) → half bye → draw value
    expect(effectiveByePoints(0.75, "GAME_POINTS_3_1_0")).toBe(1);
    // < 0.5 → zero bye
    expect(effectiveByePoints(0.49, "GAME_POINTS_3_1_0")).toBe(0);
    // > 1 still clamps to a full bye (win value)
    expect(effectiveByePoints(1.5, "GAME_POINTS_3_1_0")).toBe(3);
  });

  it("defaults to the classic 1/½/0 scale when the system is null/undefined", () => {
    expect(effectiveByePoints(1, null)).toBe(1);
    expect(effectiveByePoints(0.5, undefined)).toBe(0.5);
  });
});

describe("buildExcludedRoundPairings", () => {
  it("creates one Pairing record per excluded player with sequential board numbers", () => {
    const result = buildExcludedRoundPairings({
      excludedPlayerIds: ["pA", "pB", "pC"],
      startBoardNumber: 5,
      byeResult: "HALF_POINT_BYE",
      roundId: "r1",
    });
    expect(result).toEqual([
      { boardNumber: 5, whitePlayerId: "pA", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r1" },
      { boardNumber: 6, whitePlayerId: "pB", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r1" },
      { boardNumber: 7, whitePlayerId: "pC", blackPlayerId: null, result: "HALF_POINT_BYE", roundId: "r1" },
    ]);
  });

  it("returns empty array when no players excluded", () => {
    const result = buildExcludedRoundPairings({
      excludedPlayerIds: [],
      startBoardNumber: 1,
      byeResult: "HALF_POINT_BYE",
      roundId: "r1",
    });
    expect(result).toEqual([]);
  });

  it("respects the byeResult passed in (BYE / ZERO_POINT_BYE)", () => {
    const fullPoint = buildExcludedRoundPairings({
      excludedPlayerIds: ["pA"],
      startBoardNumber: 1,
      byeResult: "BYE",
      roundId: "r1",
    });
    expect(fullPoint[0].result).toBe("BYE");

    const zero = buildExcludedRoundPairings({
      excludedPlayerIds: ["pA"],
      startBoardNumber: 1,
      byeResult: "ZERO_POINT_BYE",
      roundId: "r1",
    });
    expect(zero[0].result).toBe("ZERO_POINT_BYE");
  });

  it("always sets blackPlayerId to null (it is a one-sided bye)", () => {
    const result = buildExcludedRoundPairings({
      excludedPlayerIds: ["pA", "pB"],
      startBoardNumber: 10,
      byeResult: "HALF_POINT_BYE",
      roundId: "rX",
    });
    expect(result.every((p) => p.blackPlayerId === null)).toBe(true);
  });
});
