/**
 * Arbiter cases of the plain settings update: the structure and lock rules
 * (settings-locks.ts), the FIDE-mode rules (fide-mode-rules.ts), the manual
 * finish / reopen (set-status.ts), the round facts and the PENDING rounds
 * above a lowered round count. Rules from the modules' doc comments and
 * docs/plans/fide-endorsement.md, docs/plans/arbiter-flexibility.md.
 */
import { describe, expect, it, vi } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  changesKoBracketShape,
  checkSettingsLocks,
  checkSettingsStructure,
  checkTestCopySettings,
  isChess960SettingsLocked,
  isKoBracketShapeLocked,
  lowersRounds,
  type SettingsLockCurrent,
  type SettingsLockNext,
} from "../settings-locks";
import {
  canToggleFideMode,
  checkFideModeTransition,
  fideModeBeingEnabled,
  fideModeBlockedSettingsChange,
  fideModeCheckboxLock,
  firstNonSwissStage,
  type FideModeTransitionInput,
} from "../fide-mode-rules";
import {
  checkManualStatusChange,
  isManualTournamentStatus,
  playedRoundWhere,
} from "../set-status";
import { readSettingsRoundFacts, sameSettingsRoundFacts, settingsLockRoundsWhere } from "../round-facts";
import { checkPendingRoundsAbove, type PendingRoundAbove } from "../pending-rounds-above";

const ALL_TYPES: TournamentType[] = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];

function current(over: Partial<SettingsLockCurrent> = {}): SettingsLockCurrent {
  return {
    type: "KNOCKOUT",
    rounds: 5,
    isTestCopy: false,
    eventId: null,
    koGamesPerMatch: 2,
    koBracketFormat: "SINGLE_ELIMINATION",
    koSeedingMethod: "BY_RATING",
    chess960: false,
    chess960Mode: "PER_ROUND",
    chess960Sp: null,
    ...over,
  } as SettingsLockCurrent;
}

function next(over: Partial<SettingsLockNext> = {}): SettingsLockNext {
  return {
    type: "KNOCKOUT",
    rounds: 5,
    koGamesPerMatch: 2,
    koBracketFormat: "SINGLE_ELIMINATION",
    koSeedingMethod: "BY_RATING",
    chess960: false,
    chess960Mode: "PER_ROUND",
    chess960Sp: null,
    ...over,
  } as SettingsLockNext;
}

// ─────────────────────────────────────────────────────────────────────────
describe("checkSettingsStructure: the type never changes through the settings form", () => {
  const pairs = ALL_TYPES.flatMap((a) => ALL_TYPES.map((b) => [a, b] as const));
  it.each(pairs)("%s -> %s", (from, to) => {
    const result = checkSettingsStructure({ type: from, rounds: 5 }, { type: to, rounds: 5 }, { latestRoundNumber: null });
    expect(result).toEqual(from === to ? null : { code: "typeChangeUseConvert" });
  });

  it("a type change wins over a round count below the existing rounds", () => {
    expect(
      checkSettingsStructure({ type: "SWISS", rounds: 9 }, { type: "ROUND_ROBIN", rounds: 2 }, { latestRoundNumber: 5 }),
    ).toEqual({ code: "typeChangeUseConvert" });
  });
});

describe("checkSettingsStructure: rounds below the latest round", () => {
  it.each([
    // [stored rounds, requested, latest existing round, blocked]
    [9, 5, 5, false],
    [9, 4, 5, true],
    [9, 1, 5, true],
    [9, 8, null, false],
    [9, 1, null, false],
    [5, 7, 5, false],
    [5, 3, 7, true],
    [7, 7, 7, false],
  ] as const)("stored %i, requested %i, latest %s -> blocked %s", (stored, requested, latest, blocked) => {
    const r = checkSettingsStructure({ type: "SWISS", rounds: stored }, { type: "SWISS", rounds: requested }, { latestRoundNumber: latest });
    if (!blocked) expect(r).toBeNull();
    else
      expect(r).toEqual({
        block: {
          code: "ROUNDS_BELOW_EXISTING",
          error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowExisting" },
          params: { rounds: requested, latest },
        },
      });
  });

  it("raising the rounds above a later round than the stored count is never blocked (only lowering is checked)", () => {
    // A stored count already below a round (old data): raising never blocks.
    expect(checkSettingsStructure({ type: "SWISS", rounds: 3 }, { type: "SWISS", rounds: 4 }, { latestRoundNumber: 9 })).toBeNull();
  });

  it.each([
    [5, 4, true],
    [5, 5, false],
    [5, 6, false],
    [1, 0, true],
  ])("lowersRounds(%i -> %i) = %s", (a, b, expected) => {
    expect(lowersRounds({ rounds: a }, { rounds: b })).toBe(expected);
  });
});

describe("checkSettingsLocks: the knockout bracket shape", () => {
  const KO_FIELDS = [
    ["koGamesPerMatch", 4],
    ["koBracketFormat", "DOUBLE_ELIMINATION"],
    ["koSeedingMethod", "RANDOM"],
  ] as const;

  it.each(KO_FIELDS)("KNOCKOUT with a round: changing %s is KO_BRACKET_LOCKED", (field, value) => {
    expect(checkSettingsLocks(current(), next({ [field]: value }), { roundCount: 1 })).toEqual({
      code: "KO_BRACKET_LOCKED",
      error: { ns: "tournamentApi", key: "knockoutConfigLockedAfterRound1" },
    });
  });

  it.each(KO_FIELDS)("KNOCKOUT before round 1: changing %s is free", (field, value) => {
    expect(checkSettingsLocks(current(), next({ [field]: value }), { roundCount: 0 })).toBeNull();
  });

  it.each(KO_FIELDS)("KNOCKOUT with a round: a field not sent (%s undefined) is no change", (field) => {
    expect(checkSettingsLocks(current(), next({ [field]: undefined }), { roundCount: 3 })).toBeNull();
  });

  it("the same values resent are no change", () => {
    expect(checkSettingsLocks(current(), next(), { roundCount: 3 })).toBeNull();
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)("%s: any round locks it, bracketRoundCount is not needed", (type) => {
    expect(
      checkSettingsLocks(current({ type }), next({ type, koGamesPerMatch: 1 }), { roundCount: 1, bracketRoundCount: 0 })?.code,
    ).toBe("KO_BRACKET_LOCKED");
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"] as const)(
    "%s with rounds but no bracket round: the hidden knockout fields stay editable",
    (type) => {
      expect(checkSettingsLocks(current({ type }), next({ type, koGamesPerMatch: 1 }), { roundCount: 4 })).toBeNull();
      expect(
        checkSettingsLocks(current({ type }), next({ type, koGamesPerMatch: 1 }), { roundCount: 4, bracketRoundCount: 0 }),
      ).toBeNull();
    },
  );

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"] as const)(
    "%s with a round of an appended bracket stage: locked",
    (type) => {
      expect(
        checkSettingsLocks(current({ type }), next({ type, koSeedingMethod: "MANUAL" }), { roundCount: 6, bracketRoundCount: 1 })?.code,
      ).toBe("KO_BRACKET_LOCKED");
    },
  );

  it.each([
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [true, true, true],
  ])("isKoBracketShapeLocked(hasRounds %s, bracket %s) = %s", (a, b, expected) => {
    expect(isKoBracketShapeLocked(a, b)).toBe(expected);
  });

  it("isKoBracketShapeLocked defaults the bracket rounds to any round (a knockout type)", () => {
    expect(isKoBracketShapeLocked(true)).toBe(true);
    expect(isKoBracketShapeLocked(false)).toBe(false);
  });

  it("changesKoBracketShape ignores fields that the bracket shape does not cover", () => {
    const c = { koGamesPerMatch: 1, koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" } as const;
    expect(changesKoBracketShape(c as never, { koGamesPerMatch: 1, koBracketFormat: undefined, koSeedingMethod: undefined })).toBe(false);
    expect(changesKoBracketShape(c as never, { koGamesPerMatch: 6, koBracketFormat: undefined, koSeedingMethod: undefined })).toBe(true);
  });
});

describe("checkSettingsLocks: Chess960", () => {
  it.each([
    ["chess960 on", { chess960: true }],
    ["mode changed", { chess960Mode: "PER_GAME" }],
    ["preset position set", { chess960Sp: 518 }],
  ] as const)("%s after round 1 is CHESS960_LOCKED", (_label, change) => {
    expect(checkSettingsLocks(current({ type: "SWISS" }), next({ type: "SWISS", ...change } as never), { roundCount: 1 })).toEqual({
      code: "CHESS960_LOCKED",
      error: { ns: "tournamentApi", key: "chess960ConfigLockedAfterRound1" },
    });
  });

  it("clearing a stored preset position after round 1 is locked too", () => {
    expect(
      checkSettingsLocks(current({ type: "SWISS", chess960: true, chess960Sp: 518 }), next({ type: "SWISS", chess960: true, chess960Sp: null }), { roundCount: 2 })?.code,
    ).toBe("CHESS960_LOCKED");
  });

  it("a preset position not sent is no change", () => {
    expect(
      checkSettingsLocks(current({ type: "SWISS", chess960: true, chess960Sp: 518 }), next({ type: "SWISS", chess960: true, chess960Sp: undefined }), { roundCount: 2 }),
    ).toBeNull();
  });

  it("before round 1 Chess960 changes freely", () => {
    expect(checkSettingsLocks(current({ type: "SWISS" }), next({ type: "SWISS", chess960: true, chess960Sp: 0 }), { roundCount: 0 })).toBeNull();
  });

  it("position 0 versus null is a change (0 is a real Chess960 position)", () => {
    expect(checkSettingsLocks(current({ type: "SWISS" }), next({ type: "SWISS", chess960Sp: 0 }), { roundCount: 1 })?.code).toBe("CHESS960_LOCKED");
  });

  it("the bracket lock is reported before the Chess960 lock", () => {
    expect(checkSettingsLocks(current(), next({ koGamesPerMatch: 1, chess960: true }), { roundCount: 1 })?.code).toBe("KO_BRACKET_LOCKED");
  });

  it.each([
    [true, true],
    [false, false],
  ])("isChess960SettingsLocked(%s) = %s", (has, locked) => {
    expect(isChess960SettingsLocked(has)).toBe(locked);
  });
});

describe("checkTestCopySettings", () => {
  const copy = { isTestCopy: true, eventId: "ev1" };
  it("a normal tournament: never forced, never blocked", () => {
    expect(checkTestCopySettings({ isTestCopy: false, eventId: null }, { visibility: "PUBLISHED", eventId: "x" }, true)).toEqual({
      forceDraft: false,
      block: null,
    });
  });

  it("a test copy without visibility in the body is forced to DRAFT", () => {
    expect(checkTestCopySettings(copy, { eventId: "ev1" }, false)).toEqual({ forceDraft: true, block: null });
  });

  it.each(["PUBLISHED", "UNLISTED", null, ""])("a test copy sent visibility %j is TEST_COPY_NOT_PUBLIC", (visibility) => {
    expect(checkTestCopySettings(copy, { visibility, eventId: "ev1" }, true).block?.code).toBe("TEST_COPY_NOT_PUBLIC");
  });

  it("a test copy kept DRAFT in its own event is fine", () => {
    expect(checkTestCopySettings(copy, { visibility: "DRAFT", eventId: "ev1" }, true)).toEqual({ forceDraft: false, block: null });
  });

  it("moving a test copy into another event is blocked, even without visibility", () => {
    const r = checkTestCopySettings(copy, { eventId: "ev2" }, false);
    expect(r.forceDraft).toBe(true);
    expect(r.block?.code).toBe("TEST_COPY_NOT_PUBLIC");
  });

  it("taking a test copy out of its event (eventId null) is not blocked", () => {
    expect(checkTestCopySettings(copy, { visibility: "DRAFT", eventId: null }, true).block).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
function transition(over: Partial<FideModeTransitionInput> = {}): FideModeTransitionInput {
  return {
    currentMode: "NONE",
    requestedMode: "ACTIVE",
    type: "SWISS",
    algorithm: "DUTCH",
    hasRounds: false,
    clubProtection: false,
    accelerationType: "NONE",
    ...over,
  };
}

describe("checkFideModeTransition: the 3 x 3 mode matrix", () => {
  const MODES = ["NONE", "ACTIVE", "REVOKED"] as const;
  const expected: Record<string, ReturnType<typeof checkFideModeTransition>> = {
    "NONE>NONE": { ok: true, enable: false },
    "NONE>ACTIVE": { ok: true, enable: true },
    "NONE>REVOKED": { ok: false, code: "fideModeRevokedPermanent" },
    "ACTIVE>NONE": { ok: false, code: "fideModeCannotDisable" },
    "ACTIVE>ACTIVE": { ok: true, enable: false },
    "ACTIVE>REVOKED": { ok: false, code: "fideModeRevokedPermanent" },
    "REVOKED>NONE": { ok: false, code: "fideModeRevokedPermanent" },
    "REVOKED>ACTIVE": { ok: false, code: "fideModeRevokedPermanent" },
    "REVOKED>REVOKED": { ok: true, enable: false },
  };
  it.each(MODES.flatMap((a) => MODES.map((b) => [a, b] as const)))("%s -> %s", (a, b) => {
    expect(checkFideModeTransition(transition({ currentMode: a, requestedMode: b }))).toEqual(expected[`${a}>${b}`]);
  });
});

describe("checkFideModeTransition: enabling needs individual Swiss, Dutch, no rounds, no forbidden settings", () => {
  it.each(ALL_TYPES)("type %s", (type) => {
    const r = checkFideModeTransition(transition({ type }));
    expect(r).toEqual(type === "SWISS" ? { ok: true, enable: true } : { ok: false, code: "fideModeEnableRequirements" });
  });

  it.each([
    ["Burstein algorithm", { algorithm: "BURSTEIN" }],
    ["a round exists", { hasRounds: true }],
    ["Vereinsschutz", { clubProtection: true }],
    ["standard acceleration", { accelerationType: "STANDARD" }],
  ] as const)("refused: %s", (_label, over) => {
    expect(checkFideModeTransition(transition(over as Partial<FideModeTransitionInput>))).toEqual({
      ok: false,
      code: "fideModeEnableRequirements",
    });
  });

  it.each(["NONE", "BAKU"] as const)("acceleration %s is allowed", (accelerationType) => {
    expect(checkFideModeTransition(transition({ accelerationType: accelerationType as never })).ok).toBe(true);
  });

  it("undefined club protection / acceleration (not sent) is allowed", () => {
    expect(checkFideModeTransition(transition({ clubProtection: undefined, accelerationType: undefined })).ok).toBe(true);
  });

  it("a non-Swiss stage is named", () => {
    expect(
      checkFideModeTransition(
        transition({ stages: [{ name: "Vorrunde", pairingSystem: "SWISS" }, { name: "Finale", pairingSystem: "KNOCKOUT" }] }),
      ),
    ).toEqual({ ok: false, code: "fideModeNonSwissStage", params: { stage: "Finale" } });
  });

  it("a stage of Swiss team is no Swiss stage", () => {
    expect(checkFideModeTransition(transition({ stages: [{ name: "Ä-Gruppe", pairingSystem: "SWISS_TEAM" }] }))).toEqual({
      ok: false,
      code: "fideModeNonSwissStage",
      params: { stage: "Ä-Gruppe" },
    });
  });

  it("the requirements are reported before the stage", () => {
    expect(
      checkFideModeTransition(transition({ hasRounds: true, stages: [{ name: "KO", pairingSystem: "KNOCKOUT" }] })),
    ).toEqual({ ok: false, code: "fideModeEnableRequirements" });
  });

  it("only Swiss stages (or none) pass", () => {
    expect(checkFideModeTransition(transition({ stages: [] })).ok).toBe(true);
    expect(checkFideModeTransition(transition({ stages: [{ name: "A", pairingSystem: "SWISS" }, { name: "B", pairingSystem: "SWISS" }] })).ok).toBe(true);
  });

  it("firstNonSwissStage takes the pipeline order", () => {
    expect(
      firstNonSwissStage([
        { name: "1", pairingSystem: "SWISS" },
        { name: "2", pairingSystem: "ROUND_ROBIN" },
        { name: "3", pairingSystem: "KNOCKOUT" },
      ])?.name,
    ).toBe("2");
    expect(firstNonSwissStage(undefined)).toBeNull();
  });
});

describe("canToggleFideMode", () => {
  it.each([
    ["NONE", false, true],
    ["NONE", true, false],
    ["ACTIVE", false, false],
    ["ACTIVE", true, false],
    ["REVOKED", false, false],
    ["REVOKED", true, false],
  ] as const)("%s, rounds %s -> %s", (currentMode, hasRounds, expected) => {
    expect(canToggleFideMode({ currentMode, hasRounds })).toBe(expected);
  });
});

describe("fideModeBlockedSettingsChange (FIDE ACTIVE)", () => {
  const stored = { pairingAlgorithm: "DUTCH", pairingEngine: "BBP" };
  const base = {
    clubProtection: false,
    clubProtectionUntilRound: null,
    clubProtectionMinScore: null,
    accelerationType: "NONE",
    pairingAlgorithm: "DUTCH",
    pairingEngine: "BBP",
  } as const;

  it.each([
    ["nothing changed", {}, null],
    ["Vereinsschutz on", { clubProtection: true }, "CLUB_PROTECTION"],
    ["Vereinsschutz until round set (box off)", { clubProtectionUntilRound: 3 }, "CLUB_PROTECTION"],
    ["Vereinsschutz until round 0", { clubProtectionUntilRound: 0 }, "CLUB_PROTECTION"],
    ["Vereinsschutz min score set", { clubProtectionMinScore: 1.5 }, "CLUB_PROTECTION"],
    ["standard acceleration", { accelerationType: "STANDARD" }, "ACCELERATION_STANDARD"],
    ["Baku acceleration", { accelerationType: "BAKU" }, null],
    ["algorithm changed", { pairingAlgorithm: "BURSTEIN" }, "PAIRING_ALGORITHM_CHANGE"],
    ["algorithm not sent", { pairingAlgorithm: undefined }, null],
    ["engine changed", { pairingEngine: "JAVAFO" }, "PAIRING_ENGINE_CHANGE"],
    ["engine not sent", { pairingEngine: undefined }, null],
    ["club protection wins over everything", { clubProtection: true, accelerationType: "STANDARD", pairingEngine: "JAVAFO" }, "CLUB_PROTECTION"],
    ["acceleration wins over algorithm", { accelerationType: "STANDARD", pairingAlgorithm: "BURSTEIN" }, "ACCELERATION_STANDARD"],
    ["algorithm wins over engine", { pairingAlgorithm: "BURSTEIN", pairingEngine: "JAVAFO" }, "PAIRING_ALGORITHM_CHANGE"],
  ] as const)("%s -> %s", (_label, over, expected) => {
    expect(fideModeBlockedSettingsChange(stored, { ...base, ...over } as never)).toBe(expected);
  });
});

describe("fideModeCheckboxLock", () => {
  const values = { fideMode: "NONE", pairingEngine: "BBP", pairingAlgorithm: "DUTCH", clubProtection: false, accelerationType: "NONE" } as const;
  const lock = (over: Partial<Parameters<typeof fideModeCheckboxLock>[0]> = {}, v: Record<string, unknown> = {}) =>
    fideModeCheckboxLock({ stored: "NONE", values: { ...values, ...v } as never, type: "SWISS", hasRounds: false, ...over });

  it("a fresh Swiss Dutch tournament may tick the box", () => {
    expect(lock()).toBeNull();
  });

  it.each([
    ["stored REVOKED", { stored: "REVOKED" }, {}, "fideModeRevokedPermanent"],
    ["stored ACTIVE", { stored: "ACTIVE" }, {}, "fideModeCannotDisable"],
    ["stored ACTIVE with rounds", { stored: "ACTIVE", hasRounds: true }, {}, "fideModeCannotDisable"],
    ["a round exists", { hasRounds: true }, {}, "lockedAfterRound1"],
    ["a round exists on a round robin", { hasRounds: true, type: "ROUND_ROBIN" }, {}, "lockedAfterRound1"],
    ["round robin", { type: "ROUND_ROBIN" }, {}, "requiresSwissDutch"],
    ["Swiss team", { type: "SWISS_TEAM" }, {}, "requiresSwissDutch"],
    ["Burstein with bbpPairings", {}, { pairingAlgorithm: "BURSTEIN" }, "needsDutchAlgorithm"],
    ["Burstein with JaVaFo", {}, { pairingAlgorithm: "BURSTEIN", pairingEngine: "JAVAFO" }, "needsDutchAlgorithmJavafo"],
    ["club protection", {}, { clubProtection: true }, "fideModeEnableRequirements"],
    ["standard acceleration", {}, { accelerationType: "STANDARD" }, "fideModeEnableRequirements"],
    ["a knockout stage", { stages: [{ name: "KO", pairingSystem: "KNOCKOUT" }] }, {}, "fideModeNonSwissStage"],
  ] as const)("%s -> %s", (_label, over, v, reason) => {
    expect(lock(over as never, v as never)).toBe(reason);
  });

  it("a box ticked in this form (not saved) may always be unticked, even on a round robin", () => {
    expect(lock({ type: "ROUND_ROBIN", hasRounds: true }, { fideMode: "ACTIVE" })).toBeNull();
  });

  it("an algorithm not set counts as Dutch", () => {
    expect(lock({}, { pairingAlgorithm: undefined })).toBeNull();
  });

  it.each([
    ["NONE", "ACTIVE", true],
    ["NONE", "NONE", false],
    ["ACTIVE", "ACTIVE", false],
    ["REVOKED", "ACTIVE", false],
  ] as const)("fideModeBeingEnabled(stored %s, form %s) = %s", (stored, fideMode, expected) => {
    expect(fideModeBeingEnabled(stored, { fideMode } as never)).toBe(expected);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe("set-status: the manual finish / reopen", () => {
  it.each([
    ["COMPLETED", true],
    ["IN_PROGRESS", true],
    ["SETUP", false],
    ["completed", false],
    ["", false],
    [null, false],
    [undefined, false],
    [1, false],
    [{ status: "COMPLETED" }, false],
  ])("isManualTournamentStatus(%j) = %s", (value, expected) => {
    expect(isManualTournamentStatus(value)).toBe(expected);
  });

  it.each([
    ["COMPLETED", true, null],
    ["COMPLETED", false, { code: "completeNeedsPlayedRound" }],
    ["IN_PROGRESS", false, null],
    ["IN_PROGRESS", true, null],
  ] as const)("%s with a played round %s -> %j", (requested, hasPlayedRound, expected) => {
    expect(checkManualStatusChange(requested, { hasPlayedRound })).toEqual(expected);
  });

  it("a played round: COMPLETED, or an entered individual / board result, or a forfeited team match; byes do not count", () => {
    const where = playedRoundWhere("t1");
    expect(where.tournamentId).toBe("t1");
    const entered = { result: { notIn: ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] } };
    expect(where.OR).toEqual([
      { status: "COMPLETED" },
      { pairings: { some: entered } },
      { teamPairings: { some: { OR: [{ isForfeit: true }, { boardPairings: { some: entered } }] } } },
    ]);
  });
});

describe("round facts", () => {
  it("counts only rounds that are not PENDING placeholders", () => {
    expect(settingsLockRoundsWhere("t1")).toEqual({ tournamentId: "t1", status: { not: "PENDING" } });
  });

  it("readSettingsRoundFacts maps no round to latest null", async () => {
    const aggregate = vi.fn().mockResolvedValue({ _count: { _all: 0 }, _max: { roundNumber: null } });
    expect(await readSettingsRoundFacts({ round: { aggregate } }, "t1")).toEqual({ roundCount: 0, latestRoundNumber: null });
    expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { tournamentId: "t1", status: { not: "PENDING" } } }));
  });

  it("readSettingsRoundFacts carries count and latest", async () => {
    const aggregate = vi.fn().mockResolvedValue({ _count: { _all: 3 }, _max: { roundNumber: 7 } });
    expect(await readSettingsRoundFacts({ round: { aggregate } }, "t1")).toEqual({ roundCount: 3, latestRoundNumber: 7 });
  });

  it.each([
    [{ roundCount: 1, latestRoundNumber: 1 }, { roundCount: 1, latestRoundNumber: 1 }, true],
    [{ roundCount: 1, latestRoundNumber: 1 }, { roundCount: 2, latestRoundNumber: 2 }, false],
    [{ roundCount: 2, latestRoundNumber: 3 }, { roundCount: 2, latestRoundNumber: 2 }, false],
    [{ roundCount: 0, latestRoundNumber: null }, { roundCount: 0, latestRoundNumber: null }, true],
  ])("sameSettingsRoundFacts(%j, %j) = %s", (a, b, expected) => {
    expect(sameSettingsRoundFacts(a, b)).toBe(expected);
  });
});

describe("PENDING rounds above a lowered round count", () => {
  const p = (roundNumber: number, exclusions = 0, otherRows = 0): PendingRoundAbove => ({ id: `r${roundNumber}`, roundNumber, exclusions, otherRows });

  it("none above: nothing to delete", () => {
    expect(checkPendingRoundsAbove(5, [])).toEqual({ deleteIds: [] });
  });

  it("empty placeholders above are deleted silently", () => {
    expect(checkPendingRoundsAbove(5, [p(6), p(7)])).toEqual({ deleteIds: ["r6", "r7"] });
  });

  it("a placeholder holding a bye request blocks, naming the highest one that holds something", () => {
    expect(checkPendingRoundsAbove(5, [p(6, 1), p(7), p(8, 0, 2)])).toEqual({
      block: {
        code: "ROUNDS_BELOW_PENDING_ROUND",
        error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowPendingRound" },
        params: { rounds: 5, round: 8, exclusions: 0, otherRows: 2 },
      },
    });
  });

  it("one bye request in round 6 is enough to block", () => {
    const r = checkPendingRoundsAbove(5, [p(6, 1)]);
    expect("block" in r && r.block.params).toEqual({ rounds: 5, round: 6, exclusions: 1, otherRows: 0 });
  });
});
