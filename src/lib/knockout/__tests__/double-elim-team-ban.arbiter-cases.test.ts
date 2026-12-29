import { describe, it, expect } from "vitest";
import { tournamentDefaults, tournamentFormSchema } from "@/lib/validations/tournament";
import { stageConfigSchema } from "@/lib/validations/stage";
import { teamOptionPatch, unsupportedTeamOption } from "@/lib/team/system-options";
import { unsupportedTeamOptionBlock } from "@/lib/blocks/generation";

/**
 * A06 — double elimination is an individual knockout format: KNOCKOUT_TEAM is
 * single elimination only (src/lib/knockout/CLAUDE.md). The arbiter's form
 * refuses it, a stage cannot be authored with it, a tournament stored with it
 * meets the explained block, and the patch moves it to single elimination.
 */

const form = (over: Record<string, unknown>) =>
  tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "Pokal", ...over });

describe("the tournament form", () => {
  it.each(["SINGLE_FINAL", "BRACKET_RESET"])("KNOCKOUT + double elimination + %s is accepted", (mode) => {
    expect(form({ type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: mode }).success).toBe(true);
  });

  it.each(["SINGLE_FINAL", "BRACKET_RESET"])("KNOCKOUT_TEAM + double elimination (%s) is refused on koBracketFormat", (mode) => {
    const r = form({ type: "KNOCKOUT_TEAM", boardCount: 4, koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: mode });
    expect(r.success).toBe(false);
    expect(r.error!.issues.some((i) => i.path.join(".") === "koBracketFormat")).toBe(true);
  });

  it("KNOCKOUT_TEAM + single elimination is accepted", () => {
    expect(form({ type: "KNOCKOUT_TEAM", boardCount: 4, koBracketFormat: "SINGLE_ELIMINATION" }).success).toBe(true);
  });

  it("an unknown grand-final mode is refused", () => {
    expect(form({ type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "BEST_OF_THREE" }).success).toBe(false);
  });

  it("a knockout without bracket format is refused", () => {
    expect(form({ type: "KNOCKOUT", koBracketFormat: undefined }).success).toBe(false);
  });
});

describe("stage authoring", () => {
  it("a KNOCKOUT stage may be double elimination with either grand-final mode", () => {
    for (const grandFinalMode of ["SINGLE_FINAL", "BRACKET_RESET"]) {
      expect(stageConfigSchema.safeParse({ pairingSystem: "KNOCKOUT", bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode }).success).toBe(true);
    }
  });

  it("a grand-final mode on a single-elimination stage is refused", () => {
    expect(
      stageConfigSchema.safeParse({ pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" }).success,
    ).toBe(false);
  });

  it("a KNOCKOUT_TEAM stage cannot be double elimination", () => {
    expect(stageConfigSchema.safeParse({ pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "DOUBLE_ELIMINATION" }).success).toBe(false);
    expect(stageConfigSchema.safeParse({ pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" }).success).toBe(true);
  });
});

describe("a team knockout stored with double elimination", () => {
  it("meets the explained block KO_TEAM_DOUBLE_ELIMINATION", () => {
    const missing = unsupportedTeamOption("KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION" });
    expect(missing).toEqual({ option: "DOUBLE_ELIMINATION" });
    expect(unsupportedTeamOptionBlock(missing!)).toMatchObject({
      code: "KO_TEAM_DOUBLE_ELIMINATION",
      error: { ns: "tournamentApi", key: "doubleEliminationTeamNotImplemented" },
    });
  });

  it("the settings patch moves it to single elimination, keeps an individual knockout's format", () => {
    expect(teamOptionPatch("KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION", rrMode: "standard" })).toEqual({
      koBracketFormat: "SINGLE_ELIMINATION",
    });
    expect(teamOptionPatch("KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION" })).toEqual({});
    expect(teamOptionPatch("KNOCKOUT_TEAM", { koBracketFormat: null })).toEqual({});
  });
});
