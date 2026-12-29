import { describe, expect, it } from "vitest";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import {
  canToggleFideMode,
  checkFideModeTransition,
  fideModeBlockedSettingsChange,
  fideModeCheckboxLock,
  firstNonSwissStage,
  type FideModeTransitionInput,
} from "../fide-mode-rules";

/** A valid NONE → ACTIVE enable; each case below breaks one requirement. */
const enable: FideModeTransitionInput = {
  currentMode: "NONE",
  requestedMode: "ACTIVE",
  type: "SWISS",
  algorithm: "DUTCH",
  hasRounds: false,
  clubProtection: false,
  accelerationType: "NONE",
};

describe("canToggleFideMode", () => {
  it.each([
    ["NONE", false, true],
    ["NONE", true, false],
    ["ACTIVE", false, false],
    ["ACTIVE", true, false],
    ["REVOKED", false, false],
    ["REVOKED", true, false],
  ] as const)("%s, rounds %s → %s", (currentMode, hasRounds, expected) => {
    expect(canToggleFideMode({ currentMode, hasRounds })).toBe(expected);
  });
});

describe("checkFideModeTransition", () => {
  it.each([
    ["NONE", "NONE"],
    ["ACTIVE", "ACTIVE"],
    ["REVOKED", "REVOKED"],
  ] as const)("%s → %s: no change, nothing checked", (currentMode, requestedMode) => {
    // Even with rounds and every FIDE-incompatible setting.
    expect(
      checkFideModeTransition({
        ...enable,
        currentMode,
        requestedMode,
        type: "KNOCKOUT",
        algorithm: "BURSTEIN",
        hasRounds: true,
        clubProtection: true,
        accelerationType: "STANDARD",
      }),
    ).toEqual({ ok: true, enable: false });
  });

  it.each([
    ["REVOKED", "NONE", "fideModeRevokedPermanent"],
    ["REVOKED", "ACTIVE", "fideModeRevokedPermanent"],
    ["NONE", "REVOKED", "fideModeRevokedPermanent"],
    ["ACTIVE", "REVOKED", "fideModeRevokedPermanent"],
    ["ACTIVE", "NONE", "fideModeCannotDisable"],
  ] as const)("%s → %s: %s", (currentMode, requestedMode, code) => {
    expect(checkFideModeTransition({ ...enable, currentMode, requestedMode })).toEqual({ ok: false, code });
  });

  it("NONE → ACTIVE with every requirement met enables", () => {
    expect(checkFideModeTransition(enable)).toEqual({ ok: true, enable: true });
  });

  it.each(TOURNAMENT_TYPES.map((type) => [type, type === "SWISS"] as const))(
    "NONE → ACTIVE for %s: allowed %s (individual Swiss only)",
    (type, allowed) => {
      expect(checkFideModeTransition({ ...enable, type })).toEqual(
        allowed ? { ok: true, enable: true } : { ok: false, code: "fideModeEnableRequirements" },
      );
    },
  );

  it.each([
    ["Burstein pairing", { algorithm: "BURSTEIN" }],
    ["no algorithm", { algorithm: undefined }],
    ["a round (a PENDING placeholder counts)", { hasRounds: true }],
    ["Vereinsschutz", { clubProtection: true }],
    ["STANDARD acceleration", { accelerationType: "STANDARD" }],
  ] as const)("NONE → ACTIVE refused with %s", (_label, change) => {
    expect(checkFideModeTransition({ ...enable, ...change })).toEqual({
      ok: false,
      code: "fideModeEnableRequirements",
    });
  });

  it.each([
    ["BAKU acceleration", { accelerationType: "BAKU" }],
    ["no acceleration given", { accelerationType: undefined }],
    ["no club protection given", { clubProtection: undefined }],
  ] as const)("NONE → ACTIVE allowed with %s", (_label, change) => {
    expect(checkFideModeTransition({ ...enable, ...change })).toEqual({ ok: true, enable: true });
  });
});

// Final review, finding 4(a): FIDE mode allows the Swiss system only, so a
// pipeline already holding a stage of another system (SWISS → KNOCKOUT built
// while FIDE mode was NONE, or a lone mismatched stage) cannot switch it on —
// refused with the stage named, the same rule the settings form's checkbox
// follows.
describe("a stage that pairs another system than Swiss", () => {
  const swissThenKo = [
    { name: "Vorrunde", pairingSystem: "SWISS" },
    { name: "Finale", pairingSystem: "KNOCKOUT" },
  ];

  it("NONE → ACTIVE refused, naming the stage", () => {
    expect(checkFideModeTransition({ ...enable, stages: swissThenKo })).toEqual({
      ok: false,
      code: "fideModeNonSwissStage",
      params: { stage: "Finale" },
    });
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM", "PLACEMENT"])(
    "a lone %s stage under type SWISS: refused",
    (pairingSystem) => {
      expect(checkFideModeTransition({ ...enable, stages: [{ name: "Main", pairingSystem }] })).toMatchObject({
        ok: false,
        code: "fideModeNonSwissStage",
      });
    },
  );

  it("Swiss stages only: allowed", () => {
    const stages = [
      { name: "A", pairingSystem: "SWISS" },
      { name: "B", pairingSystem: "SWISS" },
    ];
    expect(checkFideModeTransition({ ...enable, stages })).toEqual({ ok: true, enable: true });
  });

  it("no change requested (ACTIVE → ACTIVE): a tournament already in that state keeps working", () => {
    expect(
      checkFideModeTransition({ ...enable, currentMode: "ACTIVE", requestedMode: "ACTIVE", stages: swissThenKo }),
    ).toEqual({ ok: true, enable: false });
  });

  it("firstNonSwissStage: the first stage by the given order", () => {
    expect(firstNonSwissStage(swissThenKo)).toEqual({ name: "Finale", pairingSystem: "KNOCKOUT" });
    expect(firstNonSwissStage([{ name: "A", pairingSystem: "SWISS" }])).toBeNull();
    expect(firstNonSwissStage(undefined)).toBeNull();
  });

  it("the settings form's checkbox: the same reason", () => {
    const values = {
      fideMode: "NONE" as const,
      pairingEngine: "BBP_PAIRINGS" as const,
      pairingAlgorithm: "DUTCH" as const,
      clubProtection: false,
      accelerationType: "NONE" as const,
    };
    expect(
      fideModeCheckboxLock({ stored: "NONE", values, type: "SWISS", hasRounds: false, stages: swissThenKo }),
    ).toBe("fideModeNonSwissStage");
    expect(fideModeCheckboxLock({ stored: "NONE", values, type: "SWISS", hasRounds: false })).toBeNull();
  });
});

describe("fideModeBlockedSettingsChange", () => {
  const stored = { pairingAlgorithm: "DUTCH", pairingEngine: "BBP_PAIRINGS" };

  it.each([
    ["nothing FIDE freezes", {}, null],
    ["club protection off", { clubProtection: false }, null],
    ["the stored algorithm again", { pairingAlgorithm: "DUTCH" }, null],
    ["the stored engine again", { pairingEngine: "BBP_PAIRINGS" }, null],
    ["BAKU acceleration", { accelerationType: "BAKU" }, null],
    ["club protection on", { clubProtection: true }, "CLUB_PROTECTION"],
    ["a club-protection round threshold", { clubProtectionUntilRound: 3 }, "CLUB_PROTECTION"],
    ["a club-protection score threshold", { clubProtectionMinScore: 0 }, "CLUB_PROTECTION"],
    ["STANDARD acceleration", { accelerationType: "STANDARD" }, "ACCELERATION_STANDARD"],
    ["another algorithm", { pairingAlgorithm: "BURSTEIN" }, "PAIRING_ALGORITHM_CHANGE"],
    ["another engine", { pairingEngine: "JAVAFO" }, "PAIRING_ENGINE_CHANGE"],
    // The first match wins.
    [
      "club protection before everything else",
      { clubProtection: true, accelerationType: "STANDARD", pairingAlgorithm: "BURSTEIN", pairingEngine: "JAVAFO" },
      "CLUB_PROTECTION",
    ],
    [
      "acceleration before algorithm and engine",
      { accelerationType: "STANDARD", pairingAlgorithm: "BURSTEIN", pairingEngine: "JAVAFO" },
      "ACCELERATION_STANDARD",
    ],
    ["algorithm before engine", { pairingAlgorithm: "BURSTEIN", pairingEngine: "JAVAFO" }, "PAIRING_ALGORITHM_CHANGE"],
  ] as const)("%s → %s", (_label, next, expected) => {
    expect(fideModeBlockedSettingsChange(stored, next)).toBe(expected);
  });
});
