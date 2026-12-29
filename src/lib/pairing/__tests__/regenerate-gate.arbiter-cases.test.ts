/**
 * Arbiter cases: when "regenerate" may re-pair a round (RISK-027): only a
 * Swiss round or a round robin in manual mode — every other system would
 * lose its bracket / Berger table / team matches. The round's stage system
 * wins over the tournament type.
 */
import { describe, expect, it } from "vitest";
import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import {
  cutSeededStageBlock,
  fullRegenerateMode,
  handMadeRoundBlock,
  isHandMadeRegenerate,
  regenerateSystemGate,
} from "../regenerate-gate";

const t = (type: TournamentType, rrMode?: string) => ({ type, ...(rrMode ? { rrMode } : {}) }) as { type: TournamentType };
const stage = (pairingSystem: StagePairingSystem) => ({ pairingSystem });

describe("regenerateSystemGate — all seven types, no stage", () => {
  it.each<[TournamentType, boolean]>([
    ["SWISS", true],
    ["ROUND_ROBIN", false],
    ["WAM", false],
    ["KNOCKOUT", false],
    ["SWISS_TEAM", false],
    ["RR_TEAM", false],
    ["KNOCKOUT_TEAM", false],
  ])("%s → allowed %s", (type, allowed) => {
    expect(regenerateSystemGate(t(type), null)).toEqual({ allowed, manualRoundRobin: false });
  });
});

describe("regenerateSystemGate — round robin modes", () => {
  it("manual round robin may be re-paired by the engine", () => {
    expect(regenerateSystemGate(t("ROUND_ROBIN", "manual"), null)).toEqual({ allowed: true, manualRoundRobin: true });
  });
  it.each(["standard", "scheveningen", "simultaneous"])("round robin in %s mode keeps its Berger table", (mode) => {
    expect(regenerateSystemGate(t("ROUND_ROBIN", mode), null)).toEqual({ allowed: false, manualRoundRobin: false });
  });
  it("no rrMode recorded counts as standard", () => {
    expect(regenerateSystemGate(t("ROUND_ROBIN"), null).allowed).toBe(false);
  });
  it("a team round robin with rrMode manual is still a team system: refused", () => {
    expect(regenerateSystemGate(t("RR_TEAM", "manual"), null)).toEqual({ allowed: false, manualRoundRobin: false });
  });
});

describe("regenerateSystemGate — the round's stage wins over the type", () => {
  it("a Swiss tournament's knockout stage round is refused", () => {
    expect(regenerateSystemGate(t("SWISS"), stage("KNOCKOUT")).allowed).toBe(false);
  });
  it("a Swiss stage in a knockout tournament is allowed", () => {
    expect(regenerateSystemGate(t("KNOCKOUT"), stage("SWISS")).allowed).toBe(true);
  });
  it("a placement bracket stage is refused", () => {
    expect(regenerateSystemGate(t("SWISS"), stage("PLACEMENT_BRACKET" as StagePairingSystem)).allowed).toBe(false);
  });
  it("a round-robin stage of a manual-mode tournament is a manual round robin", () => {
    expect(regenerateSystemGate(t("SWISS", "manual"), stage("ROUND_ROBIN"))).toEqual({ allowed: true, manualRoundRobin: true });
  });
  it("a Swiss-team stage is refused", () => {
    expect(regenerateSystemGate(t("SWISS"), stage("SWISS_TEAM")).allowed).toBe(false);
  });
});

describe("regenerate modes and blocks", () => {
  it("the audit mode names the system re-paired", () => {
    expect(fullRegenerateMode(false)).toBe("swiss-full");
    expect(fullRegenerateMode(true)).toBe("round-robin-manual-full");
  });

  it("a full regenerate of a round with pairings replaces hand-made pairings: block", () => {
    expect(isHandMadeRegenerate(false, { pairings: [{}] })).toBe(true);
  });
  it("'pair the rest' keeps them: no block", () => {
    expect(isHandMadeRegenerate(true, { pairings: [{}, {}] })).toBe(false);
  });
  it("an empty round (no pairings, or none loaded) has nothing hand-made to lose", () => {
    expect(isHandMadeRegenerate(false, { pairings: [] })).toBe(false);
    expect(isHandMadeRegenerate(false, {})).toBe(false);
  });

  it("the hand-made block names the round and the key", () => {
    expect(handMadeRoundBlock(7)).toEqual({
      code: "REGENERATE_HAND_MADE_ROUND",
      error: { ns: "tournamentApi", key: "regenerateReplacesHandMadePairings" },
      params: { roundNumber: 7 },
    });
  });

  it("a cut-seeded stage's round stays in the editor (open pairings is the way out)", () => {
    const b = cutSeededStageBlock();
    expect(b.code).toBe("STAGE_SYSTEM_NOT_WIRED");
    expect(b.workarounds).toEqual(["openPairings"]);
    expect(b.error).toEqual({ ns: "stagesApi", key: "stageSystemNotYetSupported" });
  });
});
