import { describe, expect, test } from "vitest";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import {
  RR_MODES,
  rrModesFor,
  supportsDoubleElimination,
  teamOptionPatch,
  unsupportedTeamOption,
} from "../system-options";

// altbach-day FINDING-17 / FINDING-18: the bracket format and round-robin
// modes each of the seven types has.
describe("team system options", () => {
  test("only KNOCKOUT_TEAM lacks double elimination", () => {
    for (const type of TOURNAMENT_TYPES) {
      expect(supportsDoubleElimination(type), type).toBe(type !== "KNOCKOUT_TEAM");
    }
  });

  test("RR_TEAM offers standard and manual; every other type all four modes", () => {
    for (const type of TOURNAMENT_TYPES) {
      expect(rrModesFor(type), type).toEqual(type === "RR_TEAM" ? ["standard", "manual"] : RR_MODES);
    }
  });

  test.each([
    ["KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION" }, { option: "DOUBLE_ELIMINATION" }],
    ["KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION" }, null],
    ["KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION" }, null],
    ["RR_TEAM", { rrMode: "scheveningen" }, { option: "RR_MODE", mode: "scheveningen" }],
    ["RR_TEAM", { rrMode: "simultaneous" }, { option: "RR_MODE", mode: "simultaneous" }],
    ["RR_TEAM", { rrMode: "standard" }, null],
    ["RR_TEAM", { rrMode: "manual" }, null],
    ["RR_TEAM", { rrMode: null }, null],
    ["ROUND_ROBIN", { rrMode: "scheveningen" }, null],
    ["SWISS_TEAM", { rrMode: "scheveningen", koBracketFormat: "DOUBLE_ELIMINATION" }, null],
  ] as const)("%s %o → %o", (system, settings, expected) => {
    expect(unsupportedTeamOption(system, settings)).toEqual(expected);
  });

  test("the patch moves a missing option to what the system has", () => {
    expect(teamOptionPatch("KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION" })).toEqual({
      koBracketFormat: "SINGLE_ELIMINATION",
    });
    expect(teamOptionPatch("RR_TEAM", { rrMode: "simultaneous" })).toEqual({ rrMode: "standard" });
    expect(teamOptionPatch("RR_TEAM", { rrMode: "manual" })).toEqual({});
    expect(teamOptionPatch("KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION" })).toEqual({});
  });
});
