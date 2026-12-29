/**
 * Arbiter cases for "why can't I pair the next round?" — the blockers the
 * round-generation prelude and the readiness panel share
 * (`explainGenerationBlockers`), the schedule rule (`isScheduleAlreadyGenerated`),
 * the generator refusals and the round-1 rating preflight block.
 *
 * Expected values come from docs/plans/arbiter-flexibility.md and the doc
 * comments of src/lib/blocks/generation.ts: an unfinished round blocks every
 * system; a round robin / WAM creates its whole schedule at once; brackets
 * have no round budget; a hand-made round turns the open-round and finished-
 * schedule blocks into acceptable ones and nothing else.
 */
import { describe, expect, test } from "vitest";
import type { StagePairingSystem } from "@/generated/prisma/client";
import { isAcknowledged, pickBlockToAnswer } from "../acks";
import { BLOCKS } from "../definitions";
import {
  GENERATOR_REFUSALS,
  GENERATOR_REFUSAL_KEYS,
  explainGenerationBlockers,
  generatorRefusalBlock,
  isScheduleAlreadyGenerated,
  unratedLotteryNotApplicableBlock,
  unratedPreflightBlock,
  unsupportedTeamOptionBlock,
  type GenerationState,
  type SortCheckFinding,
} from "../generation";

const SYSTEMS: { system: StagePairingSystem; bracket: boolean; schedule: boolean; team: boolean }[] = [
  { system: "SWISS", bracket: false, schedule: false, team: false },
  { system: "ROUND_ROBIN", bracket: false, schedule: true, team: false },
  { system: "WAM", bracket: false, schedule: true, team: false },
  { system: "KNOCKOUT", bracket: true, schedule: false, team: false },
  { system: "SWISS_TEAM", bracket: false, schedule: false, team: true },
  { system: "RR_TEAM", bracket: false, schedule: true, team: true },
  { system: "KNOCKOUT_TEAM", bracket: true, schedule: false, team: true },
];

function state(system: StagePairingSystem, overrides: Partial<GenerationState> = {}): GenerationState {
  const rr = system === "ROUND_ROBIN" || system === "RR_TEAM";
  const bracket = system === "KNOCKOUT" || system === "KNOCKOUT_TEAM" || system === "PLACEMENT_BRACKET";
  return {
    tournamentStatus: "IN_PROGRESS",
    stageError: null,
    stageSystem: system,
    stageNotWired: false,
    stageTransitionPending: false,
    rrMode: rr ? "standard" : null,
    isPlayoffRoundRobin: false,
    incompleteRound: null,
    nextRoundNumber: 1,
    sortCheck: null,
    roundsLimit: bracket ? null : { limit: 7, reached: false },
    manual: false,
    ...overrides,
  };
}

const codes = (s: GenerationState) => explainGenerationBlockers(s).map((b) => b.code);

const SORT: SortCheckFinding = {
  violations: [{ playerId: "p3" }],
  criterion: "NATIONAL_RATING",
  fideRatingType: null,
  fideRelevant: true,
  fideModeActive: false,
};

describe.each(SYSTEMS)("$system — a normal tournament day", ({ system, bracket, schedule }) => {
  test("round 1 of a fresh tournament: nothing blocks", () => {
    expect(codes(state(system))).toEqual([]);
  });

  test("round 3 while round 2 still has open boards: PREVIOUS_ROUND_INCOMPLETE naming round 2", () => {
    const blocks = explainGenerationBlockers(
      state(system, {
        nextRoundNumber: 3,
        incompleteRound: { roundNumber: 2 },
        ...(schedule ? { rrMode: "manual" } : {}),
      }),
    );
    // WAM is always a finished schedule after round 1; the open round still answers first.
    const expected = system === "WAM" ? ["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED"] : ["PREVIOUS_ROUND_INCOMPLETE"];
    expect(blocks.map((b) => b.code)).toEqual(expected);
    expect(blocks[0].params).toEqual({ roundNumber: 2 });
    expect(blocks[0].workaroundParams).toEqual({ enterResults: { roundNumber: 2 }, forceCompleteRound: { roundNumber: 2 } });
    expect(blocks[0].manual).toBeUndefined();
  });

  test("the open round is class ii for an engine round: accepting it does not let the round through", () => {
    const blocks = explainGenerationBlockers(state(system, { nextRoundNumber: 2, incompleteRound: { roundNumber: 1 } }));
    expect(pickBlockToAnswer(blocks, new Set(["PREVIOUS_ROUND_INCOMPLETE"]))?.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
  });

  test("a hand-made round over an open round: acceptable, params name the open and the next round", () => {
    const blocks = explainGenerationBlockers(
      state(system, { manual: true, nextRoundNumber: 4, incompleteRound: { roundNumber: 3 }, rrMode: schedule && system !== "WAM" ? "manual" : null }),
    );
    const open = blocks.find((b) => b.code === "PREVIOUS_ROUND_INCOMPLETE")!;
    expect(open.manual).toBe(true);
    expect(open.params).toEqual({ roundNumber: 3, next: 4 });
    expect(isAcknowledged(open, new Set(["PREVIOUS_ROUND_INCOMPLETE"]))).toBe(true);
  });

  test("a finished tournament: TOURNAMENT_COMPLETED is class i (accepting reopens it)", () => {
    const blocks = explainGenerationBlockers(state(system, { tournamentStatus: "COMPLETED" }));
    expect(blocks.map((b) => b.code)).toEqual(["TOURNAMENT_COMPLETED"]);
    expect(pickBlockToAnswer(blocks, new Set(["TOURNAMENT_COMPLETED"]))).toBeNull();
  });

  test.each(["SETUP", "REGISTRATION", "IN_PROGRESS", "PAUSED"])("status %s is never TOURNAMENT_COMPLETED", (status) => {
    expect(codes(state(system, { tournamentStatus: status }))).not.toContain("TOURNAMENT_COMPLETED");
  });

  test("all stages completed: only the completed-tournament blocks, nothing judged after", () => {
    expect(
      codes(
        state(system, {
          tournamentStatus: "COMPLETED",
          stageError: { code: "ALL_STAGES_COMPLETED" },
          incompleteRound: { roundNumber: 1 },
          nextRoundNumber: 9,
          roundsLimit: { limit: 1, reached: true },
        }),
      ),
    ).toEqual(["TOURNAMENT_COMPLETED", "STAGES_ALL_COMPLETED"]);
  });

  test("the stage error's legacy code is prefixed STAGE_", () => {
    const [block] = explainGenerationBlockers(state(system, { stageError: { code: "ALL_STAGES_COMPLETED" } }));
    expect(block.legacyCode).toBe("STAGE_ALL_STAGES_COMPLETED");
  });

  test("the round budget spent", () => {
    const blocks = codes(
      state(system, {
        nextRoundNumber: 8,
        roundsLimit: bracket ? null : { limit: 7, reached: true },
      }),
    );
    if (bracket) expect(blocks).toEqual([]);
    else if (schedule) expect(blocks).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
    else expect(blocks).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });
});

describe("the round budget (ROUNDS_LIMIT_REACHED)", () => {
  test("a one-round Swiss after round 1: next = 2", () => {
    const [block] = explainGenerationBlockers(
      state("SWISS", { nextRoundNumber: 2, roundsLimit: { limit: 1, reached: true } }),
    );
    expect(block).toMatchObject({ code: "ROUNDS_LIMIT_REACHED", params: { rounds: 1, next: 2 } });
  });

  test("a limit that is not reached is silent even on the last planned round", () => {
    expect(codes(state("SWISS", { nextRoundNumber: 7, roundsLimit: { limit: 7, reached: false } }))).toEqual([]);
  });

  test("next = limit + 1 even when the arbiter already went past the budget once (9 of 7)", () => {
    // `reached` is the loader's judgement; the block names the stored limit.
    const [block] = explainGenerationBlockers(state("SWISS_TEAM", { nextRoundNumber: 9, roundsLimit: { limit: 7, reached: true } }));
    expect(block.params).toEqual({ rounds: 7, next: 8 });
  });

  test("a manual round robin has no schedule: the budget block answers", () => {
    expect(
      codes(state("ROUND_ROBIN", { rrMode: "manual", nextRoundNumber: 6, roundsLimit: { limit: 5, reached: true } })),
    ).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test("a playoff round robin judges its own stage: the budget block, never the schedule block", () => {
    expect(
      codes(
        state("ROUND_ROBIN", { isPlayoffRoundRobin: true, nextRoundNumber: 4, roundsLimit: { limit: 3, reached: true } }),
      ),
    ).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test("it is class i: the arbiter may accept one more round", () => {
    const blocks = explainGenerationBlockers(state("SWISS", { nextRoundNumber: 8, roundsLimit: { limit: 7, reached: true } }));
    expect(pickBlockToAnswer(blocks, new Set(["ROUNDS_LIMIT_REACHED"]))).toBeNull();
  });
});

describe("a finished schedule (SCHEDULE_ALREADY_GENERATED)", () => {
  test.each(["standard", "double", "scheveningen", "simultaneous", "random", null])(
    "round robin in rrMode %s, round 2: schedule block",
    (rrMode) => {
      expect(codes(state("ROUND_ROBIN", { rrMode, nextRoundNumber: 2 }))).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
    },
  );

  test("a hand-made round after a schedule of 7 rounds: the planned rounds grow to 8", () => {
    const [block] = explainGenerationBlockers(
      state("ROUND_ROBIN", { manual: true, nextRoundNumber: 8, roundsLimit: { limit: 7, reached: true } }),
    );
    expect(block).toMatchObject({ code: "SCHEDULE_ALREADY_GENERATED", manual: true, params: { next: 8, rounds: 8 } });
    expect(isAcknowledged(block, new Set(["SCHEDULE_ALREADY_GENERATED"]))).toBe(true);
  });

  test("a hand-made round while the schedule still has unplayed rounds keeps the planned length", () => {
    // 8 players, 7 rounds scheduled, rounds 1..7 exist; next would be 8. A
    // tournament budget raised to 9 earlier stays 9.
    const [block] = explainGenerationBlockers(
      state("RR_TEAM", { manual: true, nextRoundNumber: 8, roundsLimit: { limit: 9, reached: false } }),
    );
    expect(block.params).toEqual({ next: 8, rounds: 9 });
  });

  test("a hand-made round without a stored budget: the planned rounds are the next round", () => {
    const [block] = explainGenerationBlockers(state("WAM", { manual: true, nextRoundNumber: 5, roundsLimit: null }));
    expect(block.params).toEqual({ next: 5, rounds: 5 });
  });

  test("a schedule format never shows the budget block next to the schedule block", () => {
    for (const system of ["ROUND_ROBIN", "WAM", "RR_TEAM"] as const) {
      expect(codes(state(system, { nextRoundNumber: 12, roundsLimit: { limit: 11, reached: true } })), system).toEqual([
        "SCHEDULE_ALREADY_GENERATED",
      ]);
    }
  });

  test("the WAM message names the WAM rounds, the team round robin the round robin", () => {
    expect(explainGenerationBlockers(state("WAM", { nextRoundNumber: 2 }))[0].error).toEqual({
      ns: "tournamentApi",
      key: "wamRoundsAlreadyGenerated",
    });
    expect(explainGenerationBlockers(state("RR_TEAM", { nextRoundNumber: 2 }))[0].error).toEqual({
      ns: "tournamentApi",
      key: "roundRobinAlreadyGenerated",
    });
  });

  test("a converted round robin back in an automatic mode: rematches block, not acceptable", () => {
    const blocks = explainGenerationBlockers(state("RR_TEAM", { nextRoundNumber: 4, mixedHistory: true }));
    expect(blocks.map((b) => b.code)).toEqual(["RR_SCHEDULE_FORCES_REMATCHES"]);
    expect(pickBlockToAnswer(blocks, new Set(["RR_SCHEDULE_FORCES_REMATCHES"]))?.code).toBe("RR_SCHEDULE_FORCES_REMATCHES");
  });

  test("mixed history in round 1 is no schedule yet: nothing blocks", () => {
    expect(codes(state("ROUND_ROBIN", { nextRoundNumber: 1, mixedHistory: true }))).toEqual([]);
  });

  test("mixed history of a Swiss tournament is irrelevant", () => {
    expect(codes(state("SWISS", { nextRoundNumber: 4, mixedHistory: true }))).toEqual([]);
  });
});

describe("isScheduleAlreadyGenerated — edge values", () => {
  const s = (stageSystem: StagePairingSystem | null, nextRoundNumber: number, rrMode: string | null = null, isPlayoffRoundRobin = false) => ({
    stageSystem,
    nextRoundNumber,
    rrMode,
    isPlayoffRoundRobin,
  });

  test.each([
    ["WAM round 2", s("WAM", 2), true],
    ["WAM round 100", s("WAM", 100), true],
    ["RR_TEAM standard round 2", s("RR_TEAM", 2, "standard"), true],
    ["RR_TEAM manual round 2", s("RR_TEAM", 2, "manual"), false],
    ["RR_TEAM manual playoff", s("RR_TEAM", 3, "manual", true), false],
    ["ROUND_ROBIN playoff standard", s("ROUND_ROBIN", 3, "standard", true), false],
    ["WAM flagged as playoff still a schedule", s("WAM", 3, null, true), true],
    ["SWISS_TEAM round 5", s("SWISS_TEAM", 5), false],
    ["KNOCKOUT_TEAM round 2", s("KNOCKOUT_TEAM", 2), false],
    ["KNOCKOUT round 2", s("KNOCKOUT", 2), false],
    ["PLACEMENT_BRACKET round 2", s("PLACEMENT_BRACKET", 2), false],
    ["null system round 2", s(null, 2), false],
    ["ROUND_ROBIN round 1 standard", s("ROUND_ROBIN", 1, "standard"), false],
  ] as const)("%s → %s", (_label, input, expected) => {
    expect(isScheduleAlreadyGenerated(input)).toBe(expected);
  });
});

describe("a stage plan the engines cannot pair", () => {
  test("not wired + engine round: the way out is a round by hand", () => {
    const [block] = explainGenerationBlockers(state("SWISS", { stageNotWired: true, nextRoundNumber: 1 }));
    expect(block).toMatchObject({ code: "STAGE_SYSTEM_NOT_WIRED", workarounds: ["pairManually"] });
    expect(block.manual).toBeUndefined();
    expect(pickBlockToAnswer([block], new Set(["STAGE_SYSTEM_NOT_WIRED"]))?.code).toBe("STAGE_SYSTEM_NOT_WIRED");
  });

  test("not wired + hand-made round: acceptable with no workaround buttons", () => {
    const [block] = explainGenerationBlockers(state("ROUND_ROBIN", { stageNotWired: true, manual: true, nextRoundNumber: 5 }));
    expect(block).toMatchObject({ code: "STAGE_SYSTEM_NOT_WIRED", manual: true, params: { next: 5 }, workarounds: [] });
    expect(pickBlockToAnswer([block], new Set(["STAGE_SYSTEM_NOT_WIRED"]))).toBeNull();
  });

  test("a pending transition is never lifted, even with every code accepted and a hand-made round", () => {
    const blocks = explainGenerationBlockers(
      state("KNOCKOUT", { stageTransitionPending: true, manual: true, nextRoundNumber: 4, incompleteRound: { roundNumber: 3 } }),
    );
    expect(blocks.map((b) => b.code)).toEqual(["STAGE_TRANSITION_PENDING", "PREVIOUS_ROUND_INCOMPLETE"]);
    const all = new Set(["STAGE_TRANSITION_PENDING", "PREVIOUS_ROUND_INCOMPLETE"]);
    expect(pickBlockToAnswer(blocks, all)?.code).toBe("STAGE_TRANSITION_PENDING");
  });
});

describe("the starting list is not sorted (round 1)", () => {
  test("the dialog fields travel at the top level of the answer", () => {
    const [block] = explainGenerationBlockers(state("SWISS", { sortCheck: { ...SORT, fideRatingType: "RAPID" } }));
    expect(block.extra).toEqual({
      violations: SORT.violations,
      criterion: "NATIONAL_RATING",
      fideRatingType: "RAPID",
      fideRelevant: true,
      fideModeActive: false,
    });
    expect(block.legacyCode).toBe("PARTICIPANTS_NOT_SORTED");
  });

  test("FIDE mode, forced start acknowledged: the sort block is accepted but FIDE_UNSORTED_START refuses", () => {
    const blocks = explainGenerationBlockers(
      state("SWISS_TEAM", {
        sortCheck: { ...SORT, fideModeActive: true, fideBlocksForcedStart: true },
        sortAcknowledged: true,
      }),
    );
    expect(blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED", "FIDE_UNSORTED_START"]);
    const answer = pickBlockToAnswer(blocks, new Set(["PARTICIPANTS_NOT_SORTED", "FIDE_MODE_LOCKED"]));
    expect(answer?.code).toBe("FIDE_UNSORTED_START");
    expect(answer?.legacyCode).toBe("FIDE_MODE_LOCKED");
  });

  test("an unsorted list of a round robin also blocks round 1 (its Berger numbers come from the list)", () => {
    expect(codes(state("ROUND_ROBIN", { sortCheck: SORT }))).toEqual(["PARTICIPANTS_NOT_SORTED"]);
  });

  test("an unsorted list with an exhausted budget: both, sort first", () => {
    expect(
      codes(state("SWISS", { sortCheck: SORT, nextRoundNumber: 1, roundsLimit: { limit: 0, reached: true } })),
    ).toEqual(["PARTICIPANTS_NOT_SORTED", "ROUNDS_LIMIT_REACHED"]);
  });
});

describe("the round-1 unrated lottery request", () => {
  test("not applicable under FIDE mode: only the not-applicable block (one way out: generate without it)", () => {
    expect(codes(state("SWISS", { unratedLottery: { applicable: false, fideModeActive: true } }))).toEqual([
      "UNRATED_LOTTERY_NOT_APPLICABLE",
    ]);
  });

  test("null lottery state: nothing", () => {
    expect(codes(state("SWISS", { unratedLottery: null }))).toEqual([]);
  });

  test("the lottery comes last, after the round budget", () => {
    expect(
      codes(
        state("SWISS", {
          roundsLimit: { limit: 0, reached: true },
          unratedLottery: { applicable: true, fideModeActive: true },
        }),
      ),
    ).toEqual(["ROUNDS_LIMIT_REACHED", "FIDE_UNRATED_LOTTERY"]);
  });

  test("unratedLotteryNotApplicableBlock: class ii, legacy code kept", () => {
    const block = unratedLotteryNotApplicableBlock();
    expect(block.legacyCode).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(BLOCKS[block.code].workarounds).toEqual(["generateWithoutLottery"]);
    expect(isAcknowledged(block, new Set([block.code]))).toBe(false);
  });
});

describe("team options a team system does not have", () => {
  test("KNOCKOUT_TEAM double elimination also blocks a hand-made round", () => {
    expect(
      codes(state("KNOCKOUT_TEAM", { manual: true, unsupportedTeamOption: { option: "DOUBLE_ELIMINATION" } })),
    ).toEqual(["KO_TEAM_DOUBLE_ELIMINATION"]);
  });

  test("RR_TEAM in Scheveningen mode blocks the engine round, names the mode", () => {
    const [block] = explainGenerationBlockers(
      state("RR_TEAM", { unsupportedTeamOption: { option: "RR_MODE", mode: "scheveningen" } }),
    );
    expect(block).toMatchObject({ code: "RR_TEAM_MODE_UNSUPPORTED", params: { mode: "scheveningen" } });
    expect(block.error).toEqual({ ns: "tournamentApi", key: "rrTeamModeNotSupported", params: { mode: "scheveningen" } });
  });

  test("an unsupported team option comes after a completed tournament and before an open round", () => {
    expect(
      codes(
        state("RR_TEAM", {
          tournamentStatus: "COMPLETED",
          nextRoundNumber: 3,
          rrMode: "manual",
          incompleteRound: { roundNumber: 2 },
          unsupportedTeamOption: { option: "RR_MODE", mode: "simultaneous" },
        }),
      ),
    ).toEqual(["TOURNAMENT_COMPLETED", "RR_TEAM_MODE_UNSUPPORTED", "PREVIOUS_ROUND_INCOMPLETE"]);
  });

  test("unsupportedTeamOptionBlock keeps an unusual mode string verbatim", () => {
    expect(unsupportedTeamOptionBlock({ option: "RR_MODE", mode: "" }).params).toEqual({ mode: "" });
  });
});

describe("type and stage system disagree", () => {
  test("a hand-made round is not stopped: the other blocks are judged as usual", () => {
    expect(
      codes(
        state("ROUND_ROBIN", {
          manual: true,
          typeMismatch: { tournamentType: "SWISS", stageSystem: "ROUND_ROBIN" },
          nextRoundNumber: 3,
          incompleteRound: { roundNumber: 2 },
        }),
      ),
    ).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED"]);
  });

  test("a stage error is judged before the mismatch", () => {
    expect(
      codes(
        state("SWISS", {
          stageError: { code: "ALL_STAGES_COMPLETED" },
          typeMismatch: { tournamentType: "ROUND_ROBIN", stageSystem: "SWISS" },
        }),
      ),
    ).toEqual(["STAGES_ALL_COMPLETED"]);
  });
});

describe("generator refusals — per type", () => {
  test.each([
    ["minOneActivePlayerRequired", "NOT_ENOUGH_PARTICIPANTS", ["openPlayers"]],
    ["minThreePlayersForRoundRobin", "NOT_ENOUGH_PARTICIPANTS", ["openPlayers"]],
    ["minTwoTeamsWithMembersRequired", "NOT_ENOUGH_PARTICIPANTS", ["openTeams"]],
    ["wamGroupTooSmall", "GROUPS_INCOMPLETE", ["openPlayers", "pairManually"]],
    ["wamNoGroupsFound", "GROUPS_INCOMPLETE", ["openPlayers", "pairManually"]],
    ["playersInGroupsRequired", "GROUPS_INCOMPLETE", ["openPlayers", "pairManually"]],
    ["hostPlayerNotInTournament", "RR_HOST_REQUIRED", ["chooseRrHost", "pairManually"]],
    ["noResultsToAdvance", "KO_NOTHING_TO_ADVANCE", ["openPairings", "pairManually"]],
    ["noCompletedRoundToAdvance", "KO_NOTHING_TO_ADVANCE", ["openPairings", "pairManually"]],
  ] as const)("%s → %s offering %j", (key, code, workarounds) => {
    const block = generatorRefusalBlock(key);
    expect(block.code).toBe(code);
    expect(block.workarounds).toEqual(workarounds);
    expect(block.error).toEqual({ ns: "tournamentApi", key });
  });

  test("every refusal key is its own tournamentApi message, and none can be accepted", () => {
    for (const key of GENERATOR_REFUSAL_KEYS) {
      const block = generatorRefusalBlock(key, { count: 0 });
      expect(block.error).toEqual({ ns: "tournamentApi", key, params: { count: 0 } });
      expect(isAcknowledged(block, new Set([block.code, "FIDE_MODE_LOCKED"]))).toBe(false);
      expect(block.workarounds).toEqual(GENERATOR_REFUSALS[key].workarounds);
    }
  });

  test("a team refusal never sends the arbiter to the player list", () => {
    for (const key of GENERATOR_REFUSAL_KEYS.filter((k) => k.includes("Team"))) {
      expect(generatorRefusalBlock(key).workarounds, key).not.toContain("openPlayers");
    }
  });
});

describe("unratedPreflightBlock — round 1 with unrated players", () => {
  const base = {
    count: 2,
    affectedNames: ["Müller, Jörg", "O'Neil, Seán"],
    message: "2 players without rating",
    details: ["Müller, Jörg", "O'Neil, Seán"],
  };

  test("rating required, lottery offered: the lottery first, then sort to end, rating display, ratings", () => {
    const block = unratedPreflightBlock({ ...base, code: "NO_RATING_FOR_DISPLAY", lotteryOffered: true });
    expect(block.workarounds).toEqual(["drawUnratedLottery", "sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]);
    expect(block.workaroundParams).toEqual({ drawUnratedLottery: { count: 2, details: "Müller, Jörg O'Neil, Seán" } });
    expect(block.detail).toBe("Müller, Jörg O'Neil, Seán");
  });

  test("rating required, lottery not offered (FIDE mode): no lottery button and no lottery params", () => {
    const block = unratedPreflightBlock({ ...base, code: "NO_RATING_FOR_DISPLAY", lotteryOffered: false });
    expect(block.workarounds).toEqual(["sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]);
    expect(block.workaroundParams).toBeUndefined();
  });

  test("uniform default without a value: the settings first, never a lottery", () => {
    const block = unratedPreflightBlock({ ...base, code: "BLANKET_DEFAULT_NOT_CONFIGURED", lotteryOffered: false });
    expect(block.workarounds).toEqual(["openSettings", "sortUnratedToEnd", "updateRatings"]);
  });

  test("no details: no detail line, lottery params carry only the count", () => {
    const block = unratedPreflightBlock({ ...base, details: [], code: "NO_RATING_FOR_DISPLAY", lotteryOffered: true });
    expect(block.detail).toBeUndefined();
    expect(block.workaroundParams).toEqual({ drawUnratedLottery: { count: 2 } });
  });

  test("the engine's own message is the legacy error text; count / names / details stay at the top level", () => {
    const block = unratedPreflightBlock({ ...base, code: "NO_RATING_FOR_DISPLAY", lotteryOffered: false });
    expect(block.error).toEqual({ text: "2 players without rating" });
    expect(block.params).toEqual({ count: 2 });
    expect(block.extra).toEqual({ count: 2, affectedNames: base.affectedNames, details: base.details });
  });

  test("every offered workaround belongs to the block's definition", () => {
    for (const code of ["NO_RATING_FOR_DISPLAY", "BLANKET_DEFAULT_NOT_CONFIGURED"] as const) {
      for (const lotteryOffered of [true, false]) {
        const block = unratedPreflightBlock({ ...base, code, lotteryOffered });
        for (const id of block.workarounds ?? []) expect(BLOCKS[code].workarounds, `${code} ${id}`).toContain(id);
      }
    }
  });
});
