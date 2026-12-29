import { describe, expect, it } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  cutSeededStageBlock,
  handMadeRoundBlock,
  isHandMadeRegenerate,
  regenerateSystemGate,
} from "../regenerate-gate";

describe("regenerateSystemGate (RISK-027)", () => {
  // Every TournamentType, standard and manual round-robin mode, no stage.
  const cases: [TournamentType, string, { allowed: boolean; manualRoundRobin: boolean }][] = [
    ["SWISS", "standard", { allowed: true, manualRoundRobin: false }],
    ["SWISS", "manual", { allowed: true, manualRoundRobin: false }],
    ["ROUND_ROBIN", "standard", { allowed: false, manualRoundRobin: false }],
    ["ROUND_ROBIN", "manual", { allowed: true, manualRoundRobin: true }],
    ["WAM", "standard", { allowed: false, manualRoundRobin: false }],
    ["WAM", "manual", { allowed: false, manualRoundRobin: false }],
    ["KNOCKOUT", "standard", { allowed: false, manualRoundRobin: false }],
    ["KNOCKOUT", "manual", { allowed: false, manualRoundRobin: false }],
    ["SWISS_TEAM", "standard", { allowed: false, manualRoundRobin: false }],
    ["SWISS_TEAM", "manual", { allowed: false, manualRoundRobin: false }],
    // A team round robin's manual mode is no individual round robin: the
    // individual engine would give a team round individual pairings.
    ["RR_TEAM", "standard", { allowed: false, manualRoundRobin: false }],
    ["RR_TEAM", "manual", { allowed: false, manualRoundRobin: false }],
    ["KNOCKOUT_TEAM", "standard", { allowed: false, manualRoundRobin: false }],
    ["KNOCKOUT_TEAM", "manual", { allowed: false, manualRoundRobin: false }],
  ];

  it.each(cases)("%s (rrMode %s) without a stage", (type, rrMode, expected) => {
    expect(regenerateSystemGate({ type, rrMode } as { type: TournamentType }, null)).toEqual(expected);
  });

  it("treats a missing rrMode as standard", () => {
    expect(regenerateSystemGate({ type: "ROUND_ROBIN" }, null)).toEqual({ allowed: false, manualRoundRobin: false });
  });

  it("decides on the round's stage system, not the tournament type", () => {
    // A knockout stage of a Swiss tournament: refused.
    expect(regenerateSystemGate({ type: "SWISS" }, { pairingSystem: "KNOCKOUT" })).toEqual({
      allowed: false,
      manualRoundRobin: false,
    });
    // A Swiss stage of a round robin: allowed.
    expect(regenerateSystemGate({ type: "ROUND_ROBIN" }, { pairingSystem: "SWISS" })).toEqual({
      allowed: true,
      manualRoundRobin: false,
    });
    // A round-robin stage of a manual-mode tournament counts as manual.
    expect(
      regenerateSystemGate({ type: "SWISS", rrMode: "manual" } as { type: TournamentType }, {
        pairingSystem: "ROUND_ROBIN",
      }),
    ).toEqual({ allowed: true, manualRoundRobin: true });
    expect(regenerateSystemGate({ type: "SWISS" }, { pairingSystem: "PLACEMENT_BRACKET" }).allowed).toBe(false);
  });
});

describe("isHandMadeRegenerate", () => {
  it.each([
    [false, [{ id: "p" }], true],
    [true, [{ id: "p" }], false],
    [false, [], false],
    [false, undefined, false],
  ] as const)("keepPaired %s, hand pairings %j → %s", (keepPaired, pairings, expected) => {
    expect(isHandMadeRegenerate(keepPaired, { pairings: pairings as unknown[] | undefined })).toBe(expected);
  });
});

describe("the regenerate blocks", () => {
  it("cut-seeded stage: STAGE_SYSTEM_NOT_WIRED with its legacy code and the editor workaround", () => {
    expect(cutSeededStageBlock()).toEqual({
      code: "STAGE_SYSTEM_NOT_WIRED",
      legacyCode: "STAGE_SYSTEM_NOT_WIRED",
      error: { ns: "stagesApi", key: "stageSystemNotYetSupported" },
      workarounds: ["openPairings"],
    });
  });

  it("hand-made round: REGENERATE_HAND_MADE_ROUND naming the round", () => {
    expect(handMadeRoundBlock(3)).toEqual({
      code: "REGENERATE_HAND_MADE_ROUND",
      error: { ns: "tournamentApi", key: "regenerateReplacesHandMadePairings" },
      params: { roundNumber: 3 },
    });
  });
});
