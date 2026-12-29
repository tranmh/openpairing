import { describe, expect, it } from "vitest";
import {
  LATE_ENTRY_MESSAGE_KEYS,
  LATE_ENTRY_RESULTS,
  buildLateEntryByeRows,
  fideAllowedLateEntryResults,
  lateEntryNotice,
  lateEntrySituation,
  missedRoundsBodySchema,
  missedRoundsSchema,
  validateMissedRounds,
} from "../missed-rounds";

const round = (roundNumber: number, status: "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED") => ({
  roundNumber,
  status,
});

describe("lateEntrySituation", () => {
  it("before any started round: nothing to do (PENDING placeholders do not count)", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: [round(1, "PENDING")] })).toEqual({
      kind: "before-start",
      completedRounds: [],
      openRound: null,
    });
  });

  it("individual Swiss after rounds: bye rows for the completed rounds; the open round is named", () => {
    const s = lateEntrySituation({
      entity: "player",
      system: "SWISS",
      rounds: [round(1, "COMPLETED"), round(2, "COMPLETED"), round(3, "PAIRED")],
    });
    expect(s).toEqual({ kind: "byes", completedRounds: [1, 2], openRound: 3 });
  });

  it("Swiss team: a late team gets team bye rows; a late player joins a roster (no rows)", () => {
    const rounds = [round(1, "COMPLETED"), round(2, "IN_PROGRESS")];
    expect(lateEntrySituation({ entity: "team", system: "SWISS_TEAM", rounds }).kind).toBe("team-byes");
    expect(lateEntrySituation({ entity: "player", system: "SWISS_TEAM", rounds }).kind).toBe("roster");
    expect(lateEntrySituation({ entity: "player", system: "RR_TEAM", rounds }).kind).toBe("roster");
    expect(lateEntrySituation({ entity: "player", system: "KNOCKOUT_TEAM", rounds }).kind).toBe("roster");
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT", "PLACEMENT_BRACKET"] as const)(
    "%s: a late player is not paired automatically",
    (system) => {
      const s = lateEntrySituation({ entity: "player", system, rounds: [round(1, "COMPLETED")] });
      expect(s.kind).toBe("not-paired");
    },
  );

  it.each(["RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: a late team is not paired automatically", (system) => {
    expect(lateEntrySituation({ entity: "team", system, rounds: [round(1, "PAIRED")] }).kind).toBe("not-paired");
  });
});

describe("lateEntryNotice", () => {
  it("Swiss before start or with everything completed: no notice", () => {
    expect(lateEntryNotice({ kind: "before-start", completedRounds: [], openRound: null }, { system: "SWISS" })).toBeNull();
    expect(lateEntryNotice({ kind: "byes", completedRounds: [1], openRound: null }, { system: "SWISS" })).toBeNull();
    expect(lateEntryNotice({ kind: "roster", completedRounds: [1], openRound: 2 }, { system: "SWISS_TEAM" })).toBeNull();
  });

  it("Swiss with a paired round: the entrant is not in that round", () => {
    const n = lateEntryNotice({ kind: "byes", completedRounds: [1], openRound: 2 }, { system: "SWISS" });
    expect(n).toMatchObject({ code: "LATE_ENTRY_OPEN_ROUND", params: { round: 2 }, workarounds: ["openPairings"] });
  });

  it("round robin / WAM: create a round by hand or convert to Swiss", () => {
    const n = lateEntryNotice({ kind: "not-paired", completedRounds: [1], openRound: 2 }, { system: "ROUND_ROBIN" });
    expect(n).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED", workarounds: ["createRoundByHand", "convertToSwiss"] });
    const w = lateEntryNotice({ kind: "not-paired", completedRounds: [], openRound: 1 }, { system: "WAM" });
    expect(w?.workarounds).toEqual(["createRoundByHand", "convertToSwiss"]);
  });

  it("knockout: a free bye slot while bracket round 1 is still paired; never convert to Swiss", () => {
    const paired = lateEntryNotice(
      { kind: "not-paired", completedRounds: [], openRound: 1 },
      { system: "KNOCKOUT", koFirstRoundPaired: true },
    );
    expect(paired?.workarounds).toEqual(["placeInByeSlot", "createRoundByHand"]);
    const later = lateEntryNotice(
      { kind: "not-paired", completedRounds: [1], openRound: 2 },
      { system: "KNOCKOUT_TEAM", koFirstRoundPaired: false },
    );
    expect(later?.workarounds).toEqual(["createRoundByHand"]);
  });
});

describe("validateMissedRounds", () => {
  const rounds = [round(1, "COMPLETED"), round(2, "COMPLETED"), round(3, "PAIRED")];

  it("accepts completed rounds once each", () => {
    expect(
      validateMissedRounds({
        kind: "byes",
        rounds,
        missedRounds: [
          { roundNumber: 1, result: "ZERO_POINT_BYE" },
          { roundNumber: 2, result: "HALF_POINT_BYE" },
        ],
      }),
    ).toBeNull();
  });

  it("refuses a round that is not completed or does not exist", () => {
    expect(
      validateMissedRounds({ kind: "byes", rounds, missedRounds: [{ roundNumber: 3, result: "BYE" }] }),
    ).toEqual({ key: "missedRoundNotCompleted", params: { round: 3 } });
    expect(
      validateMissedRounds({ kind: "byes", rounds, missedRounds: [{ roundNumber: 7, result: "BYE" }] }),
    ).toEqual({ key: "missedRoundNotCompleted", params: { round: 7 } });
  });

  it("refuses a round named twice", () => {
    expect(
      validateMissedRounds({
        kind: "byes",
        rounds,
        missedRounds: [
          { roundNumber: 1, result: "BYE" },
          { roundNumber: 1, result: "ZERO_POINT_BYE" },
        ],
      }),
    ).toEqual({ key: "missedRoundDuplicate", params: { round: 1 } });
  });

  it("refuses a round where the entrant has a game against an opponent", () => {
    expect(
      validateMissedRounds({
        kind: "byes",
        rounds,
        gameRounds: new Set([2]),
        missedRounds: [{ roundNumber: 2, result: "BYE" }],
      }),
    ).toEqual({ key: "missedRoundHasGame", params: { round: 2 } });
  });

  it("refuses missed rounds where none can be stored (round robin, knockout, a roster player)", () => {
    for (const kind of ["not-paired", "roster", "before-start"] as const) {
      expect(
        validateMissedRounds({ kind, rounds, missedRounds: [{ roundNumber: 1, result: "BYE" }] }),
      ).toEqual({ key: "missedRoundsNotApplicable", params: {} });
      expect(validateMissedRounds({ kind, rounds, missedRounds: [] })).toBeNull();
    }
  });

  it("a late team takes a zero-point bye or the tournament's bye, never a half-point bye", () => {
    expect(
      validateMissedRounds({ kind: "team-byes", rounds, missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] }),
    ).toEqual({ key: "missedRoundHalfByeTeam", params: { round: 1 } });
    expect(
      validateMissedRounds({
        kind: "team-byes",
        rounds,
        missedRounds: [
          { roundNumber: 1, result: "BYE" },
          { roundNumber: 2, result: "ZERO_POINT_BYE" },
        ],
      }),
    ).toBeNull();
  });

  it("an edit may remove a bye (result null)", () => {
    expect(
      validateMissedRounds({ kind: "byes", rounds, missedRounds: [{ roundNumber: 1, result: null }] }),
    ).toBeNull();
  });

  it("every key it can answer is exported for the i18n test", () => {
    expect([...LATE_ENTRY_MESSAGE_KEYS].sort()).toEqual(
      ["missedRoundDuplicate", "missedRoundHalfByeTeam", "missedRoundHasGame", "missedRoundNotCompleted", "missedRoundsNotApplicable"].sort(),
    );
  });
});

describe("fideAllowedLateEntryResults", () => {
  it("zero points or the requested-bye value", () => {
    expect(fideAllowedLateEntryResults(0.5)).toEqual(["ZERO_POINT_BYE", "HALF_POINT_BYE"]);
    expect(fideAllowedLateEntryResults(1)).toEqual(["ZERO_POINT_BYE", "BYE"]);
    expect(fideAllowedLateEntryResults(0)).toEqual(["ZERO_POINT_BYE"]);
  });
});

describe("buildLateEntryByeRows", () => {
  it("one bye row per missed round, on the board after the round's last board", () => {
    const rows = buildLateEntryByeRows({
      playerId: "late",
      missedRounds: [
        { roundNumber: 2, result: "HALF_POINT_BYE" },
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
      ],
      rounds: new Map([
        [1, { id: "r1", lastBoard: 5 }],
        [2, { id: "r2", lastBoard: 0 }],
      ]),
    });
    expect(rows).toEqual([
      { roundId: "r1", boardNumber: 6, whitePlayerId: "late", blackPlayerId: null, result: "ZERO_POINT_BYE" },
      { roundId: "r2", boardNumber: 1, whitePlayerId: "late", blackPlayerId: null, result: "HALF_POINT_BYE" },
    ]);
  });

  it("throws on a round it does not know (the writer checks first)", () => {
    expect(() =>
      buildLateEntryByeRows({ playerId: "p", missedRounds: [{ roundNumber: 4, result: "BYE" }], rounds: new Map() }),
    ).toThrow();
  });
});

describe("schemas", () => {
  it("results are the three byes", () => {
    expect(LATE_ENTRY_RESULTS).toEqual(["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"]);
    expect(missedRoundsSchema.safeParse([{ roundNumber: 1, result: "WHITE_WIN" }]).success).toBe(false);
    expect(missedRoundsSchema.safeParse([{ roundNumber: 0, result: "BYE" }]).success).toBe(false);
    expect(missedRoundsSchema.safeParse([{ roundNumber: 1, result: null }]).success).toBe(false);
  });

  it("the edit body allows null (remove) and acknowledgements", () => {
    const parsed = missedRoundsBodySchema.parse({
      missedRounds: [{ roundNumber: 1, result: null }],
      acknowledge: ["FIDE_MODE_LOCKED"],
    });
    expect(parsed.missedRounds[0].result).toBeNull();
    expect(missedRoundsBodySchema.safeParse({ missedRounds: [] }).success).toBe(false);
  });
});
