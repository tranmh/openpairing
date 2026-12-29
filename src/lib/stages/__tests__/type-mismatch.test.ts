import { describe, expect, test } from "vitest";
import { implicitStageTypeMismatch } from "../type-mismatch";

/**
 * The "Saturday state" (docs/plans/arbiter-flexibility.md, final review):
 * a single implicit stage whose system differs from `tournament.type` — the
 * footprint of a conversion that rewrote only the type, or of a restored
 * backup taken in that state. Before a round started the stage is healed
 * (`resolveOrCreateActiveStage`); afterwards the mismatch must be explained.
 */
const stage = (pairingSystem: string, extra: Partial<{ isPlayoff: boolean; config: unknown }> = {}) => ({
  pairingSystem,
  isPlayoff: false,
  config: {},
  ...extra,
});

describe("implicitStageTypeMismatch", () => {
  test("type SWISS, implicit stage ROUND_ROBIN: the stage's system", () => {
    expect(implicitStageTypeMismatch([stage("ROUND_ROBIN")], "SWISS")).toBe("ROUND_ROBIN");
  });

  test.each([
    ["SWISS", "SWISS"],
    ["ROUND_ROBIN", "ROUND_ROBIN"],
    ["WAM", "WAM"],
    ["KNOCKOUT", "KNOCKOUT"],
    ["SWISS_TEAM", "SWISS_TEAM"],
    ["RR_TEAM", "RR_TEAM"],
    ["KNOCKOUT_TEAM", "KNOCKOUT_TEAM"],
  ])("type %s with its own stage system %s: no mismatch", (type, system) => {
    expect(implicitStageTypeMismatch([stage(system)], type)).toBeNull();
  });

  test.each([
    ["ROUND_ROBIN", "SWISS"],
    ["WAM", "SWISS"],
    ["KNOCKOUT", "ROUND_ROBIN"],
    ["SWISS", "WAM"],
    ["RR_TEAM", "SWISS_TEAM"],
    ["KNOCKOUT_TEAM", "RR_TEAM"],
    // Across the families (only a crafted backup gets there).
    ["SWISS_TEAM", "SWISS"],
  ])("stage %s under type %s: a mismatch", (system, type) => {
    expect(implicitStageTypeMismatch([stage(system)], type)).toBe(system);
  });

  test("an authored lone stage (config carries its system) is the arbiter's format, not a mismatch", () => {
    expect(
      implicitStageTypeMismatch([stage("KNOCKOUT", { config: { pairingSystem: "KNOCKOUT" } })], "SWISS"),
    ).toBeNull();
  });

  test("a pipeline (type = stage 0's system, later stages differ) is not a mismatch", () => {
    expect(implicitStageTypeMismatch([stage("SWISS"), stage("KNOCKOUT")], "SWISS")).toBeNull();
    expect(implicitStageTypeMismatch([stage("ROUND_ROBIN"), stage("KNOCKOUT")], "SWISS")).toBeNull();
  });

  test("a lone playoff stage, no stage, an unknown type: no mismatch", () => {
    expect(implicitStageTypeMismatch([stage("ROUND_ROBIN", { isPlayoff: true })], "SWISS")).toBeNull();
    expect(implicitStageTypeMismatch([], "SWISS")).toBeNull();
    expect(implicitStageTypeMismatch([stage("SWISS")], "NOT_A_TYPE")).toBeNull();
  });
});
