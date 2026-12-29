import { describe, expect, test } from "vitest";
import type { StagePairingSystem } from "@/generated/prisma/client";
import {
  GENERATOR_REFUSALS,
  GENERATOR_REFUSAL_KEYS,
  explainGenerationBlockers,
  generatorRefusalBlock,
  isScheduleAlreadyGenerated,
  type GenerationState,
} from "../generation";
import { BLOCKS } from "../definitions";

/**
 * Every tournament type, KNOCKOUT in its three configurations (single
 * elimination; double elimination with a single final or a bracket reset).
 * The prelude's state does not depend on the bracket format — the
 * configurations pin that it stays so.
 */
const CONFIGS: { label: string; system: StagePairingSystem; bracketed: boolean; schedule: boolean }[] = [
  { label: "SWISS", system: "SWISS", bracketed: false, schedule: false },
  { label: "ROUND_ROBIN", system: "ROUND_ROBIN", bracketed: false, schedule: true },
  { label: "WAM", system: "WAM", bracketed: false, schedule: true },
  { label: "KNOCKOUT single elimination", system: "KNOCKOUT", bracketed: true, schedule: false },
  { label: "KNOCKOUT double elimination, single final", system: "KNOCKOUT", bracketed: true, schedule: false },
  { label: "KNOCKOUT double elimination, bracket reset", system: "KNOCKOUT", bracketed: true, schedule: false },
  { label: "SWISS_TEAM", system: "SWISS_TEAM", bracketed: false, schedule: false },
  { label: "RR_TEAM", system: "RR_TEAM", bracketed: false, schedule: true },
  { label: "KNOCKOUT_TEAM", system: "KNOCKOUT_TEAM", bracketed: true, schedule: false },
];

function stateFor(
  config: (typeof CONFIGS)[number],
  overrides: Partial<GenerationState> = {},
): GenerationState {
  const roundRobin = config.system === "ROUND_ROBIN" || config.system === "RR_TEAM";
  return {
    tournamentStatus: "IN_PROGRESS",
    stageError: null,
    stageSystem: config.system,
    stageNotWired: false,
    stageTransitionPending: false,
    rrMode: roundRobin ? "standard" : null,
    isPlayoffRoundRobin: false,
    incompleteRound: null,
    nextRoundNumber: 1,
    sortCheck: null,
    roundsLimit: config.bracketed ? null : { limit: 7, reached: false },
    manual: false,
    ...overrides,
  };
}

const codes = (state: GenerationState) => explainGenerationBlockers(state).map((b) => b.code);

// docs/plans/arbiter-flexibility.md, Phase 3: a round robin converted from
// another system (rounds stamped with that system) set back to an automatic
// mode would pair a Berger schedule from round 1 — rematches.
describe("a converted round robin in an automatic mode", () => {
  for (const system of ["ROUND_ROBIN", "RR_TEAM"] as const) {
    const config = CONFIGS.find((c) => c.system === system)!;
    test(`${system}: RR_SCHEDULE_FORCES_REMATCHES instead of the schedule block`, () => {
      const blocks = explainGenerationBlockers(stateFor(config, { nextRoundNumber: 3, mixedHistory: true }));
      expect(blocks.map((b) => b.code)).toEqual(["RR_SCHEDULE_FORCES_REMATCHES"]);
      expect(blocks[0].error).toEqual({ ns: "tournamentApi", key: "rrScheduleForcesRematches" });
      expect(BLOCKS.RR_SCHEDULE_FORCES_REMATCHES.overridable).toBe(false);
    });
    test(`${system}: a round made by hand is still offered (the schedule block, acceptable)`, () => {
      const blocks = explainGenerationBlockers(stateFor(config, { nextRoundNumber: 3, mixedHistory: true, manual: true }));
      expect(blocks.map((b) => b.code)).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
    });
    test(`${system}: in manual mode nothing blocks`, () => {
      expect(codes(stateFor(config, { nextRoundNumber: 3, mixedHistory: true, rrMode: "manual" }))).toEqual([]);
    });
  }
});

// Final review of docs/plans/arbiter-flexibility.md, finding 10: the bare
// FIDE-mode / unrated-lottery refusals of the prelude are explained blocks.
describe("FIDE mode and the unrated lottery", () => {
  const swiss = CONFIGS[0];
  const fideSort = {
    violations: { players: true },
    criterion: "NATIONAL_RATING",
    fideRatingType: "STANDARD",
    fideRelevant: true,
    fideModeActive: true,
    fideBlocksForcedStart: true,
  };
  const defs = BLOCKS as unknown as Record<string, { overridable: boolean; workarounds: readonly string[] }>;
  const withState = (o: Record<string, unknown>) => stateFor(swiss, o as Partial<GenerationState>);

  test("an unsorted start acknowledged under FIDE mode → FIDE_UNSORTED_START (class ii, legacy FIDE_MODE_LOCKED)", () => {
    const blocks = explainGenerationBlockers(withState({ sortCheck: fideSort, sortAcknowledged: true }));
    expect(blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED", "FIDE_UNSORTED_START"]);
    expect(blocks[1]).toMatchObject({
      legacyCode: "FIDE_MODE_LOCKED",
      error: { ns: "tournamentApi", key: "fideModeUnsortedStartBlocked" },
    });
    expect(defs.FIDE_UNSORTED_START).toMatchObject({ overridable: false, workarounds: ["openPlayers"] });
  });

  test("not acknowledged (the request without force): only the sort block, so the sort dialog opens", () => {
    expect(codes(withState({ sortCheck: fideSort, sortAcknowledged: false }))).toEqual(["PARTICIPANTS_NOT_SORTED"]);
  });

  test("the readiness answer (no request): both, accepting the sort block would end in FIDE_UNSORTED_START", () => {
    expect(codes(withState({ sortCheck: fideSort }))).toEqual(["PARTICIPANTS_NOT_SORTED", "FIDE_UNSORTED_START"]);
  });

  test("a board-order-only finding or FIDE mode off: no FIDE block", () => {
    expect(codes(withState({ sortCheck: { ...fideSort, fideBlocksForcedStart: false }, sortAcknowledged: true }))).toEqual([
      "PARTICIPANTS_NOT_SORTED",
    ]);
  });

  test("the lottery where it does not apply → UNRATED_LOTTERY_NOT_APPLICABLE (class ii: generate without it)", () => {
    const blocks = explainGenerationBlockers(withState({ unratedLottery: { applicable: false, fideModeActive: false } }));
    expect(blocks).toEqual([
      expect.objectContaining({
        code: "UNRATED_LOTTERY_NOT_APPLICABLE",
        error: { ns: "tournamentApi", key: "unratedLotteryNotApplicable" },
      }),
    ]);
    expect(defs.UNRATED_LOTTERY_NOT_APPLICABLE).toMatchObject({ overridable: false, workarounds: ["generateWithoutLottery"] });
  });

  test("the lottery under FIDE mode → FIDE_UNRATED_LOTTERY (class ii, legacy FIDE_MODE_LOCKED)", () => {
    const blocks = explainGenerationBlockers(withState({ unratedLottery: { applicable: true, fideModeActive: true } }));
    expect(blocks).toEqual([
      expect.objectContaining({
        code: "FIDE_UNRATED_LOTTERY",
        legacyCode: "FIDE_MODE_LOCKED",
        error: { ns: "tournamentApi", key: "fideModeActionBlocked" },
      }),
    ]);
    expect(defs.FIDE_UNRATED_LOTTERY).toMatchObject({ overridable: false, workarounds: ["openPlayers"] });
  });

  test("an applicable lottery without FIDE mode: nothing", () => {
    expect(codes(withState({ unratedLottery: { applicable: true, fideModeActive: false } }))).toEqual([]);
  });

  test("an unfinished round still answers before the lottery (prelude order)", () => {
    const blocks = codes(
      withState({ incompleteRound: { roundNumber: 1 }, nextRoundNumber: 2, unratedLottery: { applicable: false, fideModeActive: false } }),
    );
    expect(blocks).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "UNRATED_LOTTERY_NOT_APPLICABLE"]);
  });
});

describe.each(CONFIGS)("explainGenerationBlockers — $label", (config) => {
  test("nothing blocks a fresh round 1", () => {
    expect(codes(stateFor(config))).toEqual([]);
  });

  test("a completed tournament → TOURNAMENT_COMPLETED (class i)", () => {
    const blocks = explainGenerationBlockers(stateFor(config, { tournamentStatus: "COMPLETED" }));
    expect(blocks.map((b) => b.code)).toEqual(["TOURNAMENT_COMPLETED"]);
    expect(blocks[0].error).toEqual({ ns: "tournamentApi", key: "tournamentAlreadyCompleted" });
  });

  test("a stage error stops the judgement after it", () => {
    const blocks = explainGenerationBlockers(
      stateFor(config, {
        stageError: { code: "ALL_STAGES_COMPLETED" },
        stageSystem: null,
        incompleteRound: { roundNumber: 2 },
      }),
    );
    expect(blocks.map((b) => b.code)).toEqual(["STAGES_ALL_COMPLETED"]);
    expect(blocks[0].legacyCode).toBe("STAGE_ALL_STAGES_COMPLETED");
  });

  test("a stage that is not wired → STAGE_SYSTEM_NOT_WIRED with its legacy code", () => {
    const [block] = explainGenerationBlockers(stateFor(config, { stageNotWired: true }));
    expect(block.code).toBe("STAGE_SYSTEM_NOT_WIRED");
    expect(block.legacyCode).toBe("STAGE_SYSTEM_NOT_WIRED");
    expect(block.error).toEqual({ ns: "stagesApi", key: "stageSystemNotYetSupported" });
  });

  test("a hand-made round makes STAGE_SYSTEM_NOT_WIRED acknowledgeable (final review, finding 11)", () => {
    const [block] = explainGenerationBlockers(stateFor(config, { stageNotWired: true, manual: true, nextRoundNumber: 3 }));
    expect(block).toMatchObject({ code: "STAGE_SYSTEM_NOT_WIRED", manual: true, params: { next: 3 } });
    const [engine] = explainGenerationBlockers(stateFor(config, { stageNotWired: true }));
    expect(engine.manual).toBeFalsy();
    const def = BLOCKS.STAGE_SYSTEM_NOT_WIRED;
    expect(def.overridable).toBe(false);
    expect(def.manualConsequenceKey).toBe("consequenceManual.STAGE_SYSTEM_NOT_WIRED");
    expect(def.workarounds).toEqual(["pairManually", "openPairings"]);
  });

  test("a cut-seeded stage never had a schedule: no SCHEDULE_ALREADY_GENERATED, the stage budget stays the limit", () => {
    expect(codes(stateFor(config, { stageNotWired: true, manual: true, nextRoundNumber: 3 }))).toEqual([
      "STAGE_SYSTEM_NOT_WIRED",
    ]);
    const limit = codes(
      stateFor(config, {
        stageNotWired: true,
        manual: true,
        nextRoundNumber: 5,
        roundsLimit: config.bracketed ? null : { limit: 2, reached: true },
      }),
    );
    expect(limit).toEqual(["STAGE_SYSTEM_NOT_WIRED", ...(config.bracketed ? [] : ["ROUNDS_LIMIT_REACHED"])]);
  });

  test("a pending stage transition → STAGE_TRANSITION_PENDING", () => {
    const [block] = explainGenerationBlockers(stateFor(config, { stageTransitionPending: true }));
    expect(block.code).toBe("STAGE_TRANSITION_PENDING");
    expect(block.error).toEqual({ ns: "stagesApi", key: "stageTransitionPending" });
  });

  test("an unfinished round → PREVIOUS_ROUND_INCOMPLETE with the round in the workarounds", () => {
    const [block] = explainGenerationBlockers(
      stateFor(config, { incompleteRound: { roundNumber: 3 }, nextRoundNumber: 4 }),
    );
    expect(block.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(block.error).toEqual({
      ns: "tournamentApi",
      key: "roundNotCompletedYet",
      params: { roundNumber: 3 },
    });
    expect(block.workaroundParams).toEqual({
      enterResults: { roundNumber: 3 },
      forceCompleteRound: { roundNumber: 3 },
    });
  });

  test("a postponed open match adds its note (team leagues, Phase 3)", () => {
    const [block] = explainGenerationBlockers(
      stateFor(config, { incompleteRound: { roundNumber: 2, postponed: 1 }, nextRoundNumber: 3 }),
    );
    expect(block.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(block.note).toBe("postponedMatch");
    expect(block.params).toEqual({ roundNumber: 2, postponed: 1 });
    // Without a postponed match: no note.
    const [plain] = explainGenerationBlockers(stateFor(config, { incompleteRound: { roundNumber: 2 }, nextRoundNumber: 3 }));
    expect(plain.note).toBeUndefined();
  });

  test("a hand-made round makes PREVIOUS_ROUND_INCOMPLETE acknowledgeable", () => {
    const [block] = explainGenerationBlockers(
      stateFor(config, { incompleteRound: { roundNumber: 1 }, nextRoundNumber: 2, manual: true }),
    );
    expect(block).toMatchObject({ code: "PREVIOUS_ROUND_INCOMPLETE", manual: true });
    expect(block.params).toEqual({ roundNumber: 1, next: 2 });
    // An engine round keeps it class ii.
    const [engine] = explainGenerationBlockers(stateFor(config, { incompleteRound: { roundNumber: 1 } }));
    expect(engine.manual).toBeFalsy();
  });

  test("a hand-made round past the schedule is an acknowledgeable extra round", () => {
    const blocks = explainGenerationBlockers(
      stateFor(config, {
        nextRoundNumber: 8,
        roundsLimit: config.bracketed ? null : { limit: 7, reached: true },
        manual: true,
      }),
    );
    if (config.bracketed) {
      expect(blocks).toEqual([]);
    } else if (config.schedule) {
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toMatchObject({ code: "SCHEDULE_ALREADY_GENERATED", manual: true });
      expect(blocks[0].params).toEqual({ next: 8, rounds: 8 });
    } else {
      // The round budget stays the ordinary class-i block.
      expect(blocks.map((b) => b.code)).toEqual(["ROUNDS_LIMIT_REACHED"]);
    }
  });

  test("a stage owing its transition is never lifted for a hand-made round", () => {
    const [block] = explainGenerationBlockers(stateFor(config, { stageTransitionPending: true, manual: true }));
    expect(block.code).toBe("STAGE_TRANSITION_PENDING");
    expect(block.manual).toBeFalsy();
  });

  test("an unsorted list → PARTICIPANTS_NOT_SORTED carrying the dialog fields", () => {
    const sortCheck = {
      violations: { players: true },
      criterion: "NATIONAL_RATING",
      fideRatingType: "STANDARD",
      fideRelevant: config.system === "SWISS",
      fideModeActive: false,
    };
    const [block] = explainGenerationBlockers(stateFor(config, { sortCheck }));
    expect(block.code).toBe("PARTICIPANTS_NOT_SORTED");
    expect(block.legacyCode).toBe("PARTICIPANTS_NOT_SORTED");
    expect(block.extra).toEqual(sortCheck);
  });

  test("the round budget: limit block for budgeted systems, schedule block for round robin / WAM, none for brackets", () => {
    const blocks = explainGenerationBlockers(
      stateFor(config, {
        nextRoundNumber: 8,
        roundsLimit: config.bracketed ? null : { limit: 7, reached: true },
      }),
    );
    if (config.bracketed) {
      expect(blocks).toEqual([]);
    } else if (config.schedule) {
      expect(blocks.map((b) => b.code)).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
    } else {
      expect(blocks.map((b) => b.code)).toEqual(["ROUNDS_LIMIT_REACHED"]);
      expect(blocks[0].params).toEqual({ rounds: 7, next: 8 });
      expect(blocks[0].error).toEqual({
        ns: "tournamentApi",
        key: "tournamentRoundsLimit",
        params: { rounds: 7 },
      });
    }
  });

  test("round 2 of a schedule format → SCHEDULE_ALREADY_GENERATED, others nothing", () => {
    const blocks = explainGenerationBlockers(stateFor(config, { nextRoundNumber: 2 }));
    if (config.schedule) {
      expect(blocks.map((b) => b.code)).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
      expect(blocks[0].error).toEqual({
        ns: "tournamentApi",
        key: config.system === "WAM" ? "wamRoundsAlreadyGenerated" : "roundRobinAlreadyGenerated",
      });
    } else {
      expect(blocks).toEqual([]);
    }
  });

  test("every blocker at once comes back in prelude order", () => {
    const all = codes(
      stateFor(config, {
        tournamentStatus: "COMPLETED",
        stageNotWired: true,
        stageTransitionPending: true,
        incompleteRound: { roundNumber: 2 },
        nextRoundNumber: 3,
        sortCheck: {
          violations: {},
          criterion: "NATIONAL_RATING",
          fideRatingType: null,
          fideRelevant: false,
          fideModeActive: false,
        },
        roundsLimit: config.bracketed ? null : { limit: 2, reached: true },
      }),
    );
    const expected = [
      "TOURNAMENT_COMPLETED",
      "STAGE_SYSTEM_NOT_WIRED",
      "STAGE_TRANSITION_PENDING",
      "PREVIOUS_ROUND_INCOMPLETE",
      "PARTICIPANTS_NOT_SORTED",
      // A stage that is not wired never had a schedule (its rounds are made
      // by hand): the round budget answers, also for the schedule formats.
      ...(config.bracketed ? [] : ["ROUNDS_LIMIT_REACHED"]),
    ];
    expect(all).toEqual(expected);
  });
});

describe("isScheduleAlreadyGenerated", () => {
  const base = { stageSystem: "ROUND_ROBIN" as StagePairingSystem, rrMode: "standard", isPlayoffRoundRobin: false, nextRoundNumber: 2 };

  test("round robin in every automatic mode", () => {
    for (const rrMode of ["standard", "scheveningen", "simultaneous"]) {
      expect(isScheduleAlreadyGenerated({ ...base, rrMode })).toBe(true);
    }
  });

  test("a manual round robin adds rounds one by one", () => {
    expect(isScheduleAlreadyGenerated({ ...base, rrMode: "manual" })).toBe(false);
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: "RR_TEAM", rrMode: "manual" })).toBe(false);
  });

  test("the playoff round robin judges its own stage", () => {
    expect(isScheduleAlreadyGenerated({ ...base, isPlayoffRoundRobin: true })).toBe(false);
  });

  test("round 1 is never already generated", () => {
    expect(isScheduleAlreadyGenerated({ ...base, nextRoundNumber: 1 })).toBe(false);
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: "WAM", rrMode: null, nextRoundNumber: 1 })).toBe(false);
  });

  test("WAM whatever rrMode says", () => {
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: "WAM", rrMode: null })).toBe(true);
  });

  test("no system (stage error) is never a schedule", () => {
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: null })).toBe(false);
  });

  test("placement brackets and Swiss never", () => {
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: "PLACEMENT_BRACKET", rrMode: null })).toBe(false);
    expect(isScheduleAlreadyGenerated({ ...base, stageSystem: "SWISS", rrMode: null })).toBe(false);
  });
});

describe("generator refusals", () => {
  test.each(GENERATOR_REFUSAL_KEYS)("%s maps to a class-ii block whose workarounds it may offer", (key) => {
    const refusal = GENERATOR_REFUSALS[key];
    const def = BLOCKS[refusal.code];
    expect(def.overridable).toBe(false);
    for (const id of refusal.workarounds) expect(def.workarounds).toContain(id);
  });

  test("groups and a missing host offer a round made by hand", () => {
    expect(generatorRefusalBlock("wamPlayersNeedGroup").workarounds).toEqual(["openPlayers", "pairManually"]);
    expect(generatorRefusalBlock("hostPlayerRequired").workarounds).toEqual(["chooseRrHost", "pairManually"]);
  });

  test("participants: players vs teams decide the list the workaround opens", () => {
    expect(generatorRefusalBlock("minTwoActivePlayersRequired").workarounds).toEqual(["openPlayers"]);
    expect(generatorRefusalBlock("minTwoTeamsRequired").workarounds).toEqual(["openTeams"]);
    expect(generatorRefusalBlock("minThreeTeamsForRoundRobin").code).toBe("NOT_ENOUGH_PARTICIPANTS");
  });

  test("the legacy message and its params are kept", () => {
    expect(generatorRefusalBlock("playersWithoutGroup", { count: 3 })).toEqual({
      code: "GROUPS_INCOMPLETE",
      error: { ns: "tournamentApi", key: "playersWithoutGroup", params: { count: 3 } },
      workarounds: ["openPlayers", "pairManually"],
    });
    expect(generatorRefusalBlock("hostPlayerRequired")).toEqual({
      code: "RR_HOST_REQUIRED",
      error: { ns: "tournamentApi", key: "hostPlayerRequired" },
      workarounds: ["chooseRrHost", "pairManually"],
    });
  });
});

// Final review, finding 1: the "Saturday state" — a started single-stage
// tournament whose type differs from its stage's system (a conversion that
// rewrote only the type, or a restored backup taken in that state). The
// explanation names both systems and wins over every schedule block (they are
// judged against a system the repair replaces); a round made by hand is not
// stopped by it.
describe("type and stage system disagree (STAGE_TYPE_MISMATCH)", () => {
  const rr = CONFIGS.find((c) => c.system === "ROUND_ROBIN")!;
  const mismatch = { tournamentType: "SWISS", stageSystem: "ROUND_ROBIN" as StagePairingSystem };

  test("the only block, even with a finished schedule, an open round and the round budget spent", () => {
    const blocks = explainGenerationBlockers(
      stateFor(rr, {
        typeMismatch: mismatch,
        nextRoundNumber: 8,
        incompleteRound: { roundNumber: 3 },
        roundsLimit: { limit: 7, reached: true },
      }),
    );
    expect(blocks.map((b) => b.code)).toEqual(["STAGE_TYPE_MISMATCH"]);
    expect(blocks[0]).toMatchObject({
      error: { ns: "tournamentApi", key: "stageTypeMismatch" },
      params: { type: "SWISS", system: "ROUND_ROBIN" },
    });
  });

  test("class ii, its ways out: the repair in the convert dialog, a round by hand", () => {
    const def = BLOCKS.STAGE_TYPE_MISMATCH;
    expect(def.overridable).toBe(false);
    expect(def.workarounds).toEqual(["repairTypeMismatch", "pairManually"]);
  });

  test.each(CONFIGS.map((c) => [c.label, c] as const))(
    "%s: reported for every stage system of a started tournament",
    (_label, config) => {
      const blocks = explainGenerationBlockers(
        stateFor(config, {
          typeMismatch: { tournamentType: "SWISS_TEAM", stageSystem: config.system },
          nextRoundNumber: 3,
        }),
      );
      expect(blocks.map((b) => b.code)).toEqual(["STAGE_TYPE_MISMATCH"]);
    },
  );

  test("a round made by hand is not stopped by it (the stage's system makes it, as before)", () => {
    const blocks = explainGenerationBlockers(
      stateFor(rr, { typeMismatch: mismatch, nextRoundNumber: 8, manual: true }),
    );
    expect(blocks.map((b) => b.code)).not.toContain("STAGE_TYPE_MISMATCH");
    expect(blocks.map((b) => b.code)).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
  });

  test("no mismatch: nothing changes", () => {
    expect(codes(stateFor(rr, { typeMismatch: null, nextRoundNumber: 8 }))).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
  });
});

// altbach-day FINDING-17 / FINDING-18: a team system stored with an option it
// does not have (before the settings refused it) meets an explained block at
// generation and in the readiness answer, instead of a bare 400 or a schedule
// paired in another mode than the one shown.
describe("a team option the team system does not have", () => {
  const koTeam = CONFIGS.find((c) => c.system === "KNOCKOUT_TEAM")!;
  const rrTeam = CONFIGS.find((c) => c.system === "RR_TEAM")!;

  test("KNOCKOUT_TEAM with double elimination: KO_TEAM_DOUBLE_ELIMINATION, also for a round made by hand", () => {
    for (const manual of [false, true]) {
      const blocks = explainGenerationBlockers(
        stateFor(koTeam, { unsupportedTeamOption: { option: "DOUBLE_ELIMINATION" }, manual }),
      );
      expect(blocks.map((b) => b.code)).toEqual(["KO_TEAM_DOUBLE_ELIMINATION"]);
      expect(blocks[0]).toMatchObject({
        error: { ns: "tournamentApi", key: "doubleEliminationTeamNotImplemented" },
      });
    }
  });

  test("RR_TEAM in the Scheveningen / simultaneous mode: RR_TEAM_MODE_UNSUPPORTED; a round made by hand goes ahead", () => {
    for (const mode of ["scheveningen", "simultaneous"]) {
      const state = stateFor(rrTeam, { rrMode: mode, unsupportedTeamOption: { option: "RR_MODE", mode } });
      const blocks = explainGenerationBlockers(state);
      expect(blocks.map((b) => b.code)).toEqual(["RR_TEAM_MODE_UNSUPPORTED"]);
      expect(blocks[0]).toMatchObject({
        error: { ns: "tournamentApi", key: "rrTeamModeNotSupported" },
        params: { mode },
      });
      expect(codes({ ...state, manual: true })).not.toContain("RR_TEAM_MODE_UNSUPPORTED");
    }
  });

  test("class ii; the way out is the settings (and a round by hand for the round robin)", () => {
    expect(BLOCKS.KO_TEAM_DOUBLE_ELIMINATION.overridable).toBe(false);
    expect(BLOCKS.KO_TEAM_DOUBLE_ELIMINATION.workarounds).toEqual(["openSettings"]);
    expect(BLOCKS.RR_TEAM_MODE_UNSUPPORTED.overridable).toBe(false);
    expect(BLOCKS.RR_TEAM_MODE_UNSUPPORTED.workarounds).toEqual(["openSettings", "pairManually"]);
  });

  test.each(CONFIGS.map((c) => [c.label, c] as const))("%s: nothing without the option", (_label, config) => {
    const blocks = codes(stateFor(config, { unsupportedTeamOption: null }));
    expect(blocks).not.toContain("KO_TEAM_DOUBLE_ELIMINATION");
    expect(blocks).not.toContain("RR_TEAM_MODE_UNSUPPORTED");
  });
});
