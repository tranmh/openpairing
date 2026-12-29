/**
 * Arbiter cases: a late entrant's missed rounds (docs/plans/arbiter-flexibility.md,
 * Phase 4). Every expectation is derived from the module's documented rule:
 * only Swiss (individual / team) takes missed-round byes, only COMPLETED
 * rounds, each once, never where the entrant has a game; a team has no half
 * bye; FIDE mode allows zero or the requested-bye value (C.04).
 */
import { describe, expect, it } from "vitest";
import {
  buildLateEntryByeRows,
  fideAllowedLateEntryResults,
  fideLateEntryViolations,
  lateEntryNotice,
  lateEntrySituation,
  missedRoundEditSchema,
  missedRoundSchema,
  missedRoundsBodySchema,
  missedRoundsSchema,
  validateMissedRounds,
  type LateEntryKind,
  type LateEntryResult,
  type RoundState,
} from "../missed-rounds";

type Status = RoundState["status"];
const r = (roundNumber: number, status: Status): RoundState => ({ roundNumber, status });
const rounds = (...s: Status[]): RoundState[] => s.map((st, i) => r(i + 1, st));

const ALL_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

describe("lateEntrySituation — the kind per tournament type and entity (all seven types)", () => {
  const started = rounds("COMPLETED", "PAIRED");
  // Expected kind derived from the doc of LateEntryKind:
  // a player of a team system joins a roster; Swiss pairs from the scores; the rest has a fixed schedule.
  it.each([
    ["SWISS", "player", "byes"],
    ["ROUND_ROBIN", "player", "not-paired"],
    ["WAM", "player", "not-paired"],
    ["KNOCKOUT", "player", "not-paired"],
    ["SWISS_TEAM", "player", "roster"],
    ["RR_TEAM", "player", "roster"],
    ["KNOCKOUT_TEAM", "player", "roster"],
    ["SWISS_TEAM", "team", "team-byes"],
    ["RR_TEAM", "team", "not-paired"],
    ["KNOCKOUT_TEAM", "team", "not-paired"],
    ["PLACEMENT_BRACKET", "player", "not-paired"],
  ] as const)("%s, late %s → %s", (system, entity, kind) => {
    expect(lateEntrySituation({ entity, system, rounds: started }).kind).toBe(kind);
  });

  it.each(ALL_TYPES)("%s before the first round: before-start, nothing to fill in", (system) => {
    const entity = system.endsWith("TEAM") ? "team" : "player";
    expect(lateEntrySituation({ entity, system, rounds: [] })).toEqual({
      kind: "before-start",
      completedRounds: [],
      openRound: null,
    });
  });

  it("only PENDING placeholders (round 1 created but never paired): still before the start", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("PENDING", "PENDING") }).kind).toBe(
      "before-start",
    );
  });

  it("round 1 paired, nothing completed yet: byes kind, no completed round, the open round is 1", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("PAIRED") })).toEqual({
      kind: "byes",
      completedRounds: [],
      openRound: 1,
    });
  });

  it("an IN_PROGRESS round counts as the open round like a PAIRED one", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("COMPLETED", "IN_PROGRESS") }).openRound).toBe(2);
  });

  it("every round completed (last round done): no open round", () => {
    const s = lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("COMPLETED", "COMPLETED", "COMPLETED") });
    expect(s).toEqual({ kind: "byes", completedRounds: [1, 2, 3], openRound: null });
  });

  it("rounds arrive unordered: completed rounds come back ascending", () => {
    const s = lateEntrySituation({
      entity: "player",
      system: "SWISS",
      rounds: [r(5, "COMPLETED"), r(2, "COMPLETED"), r(4, "COMPLETED"), r(1, "COMPLETED"), r(3, "COMPLETED")],
    });
    expect(s.completedRounds).toEqual([1, 2, 3, 4, 5]);
  });

  it("a reopened round 2 (PAIRED again) below a completed round 3: open round is the LOWEST open one", () => {
    const s = lateEntrySituation({
      entity: "player",
      system: "SWISS",
      rounds: [r(3, "COMPLETED"), r(2, "PAIRED"), r(1, "COMPLETED"), r(4, "IN_PROGRESS")],
    });
    expect(s.completedRounds).toEqual([1, 3]);
    expect(s.openRound).toBe(2);
  });

  it("PENDING rounds after the started ones never count as completed or open", () => {
    const s = lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("COMPLETED", "PENDING", "PENDING") });
    expect(s).toEqual({ kind: "byes", completedRounds: [1], openRound: null });
  });

  it("started: true with no rounds in the stage (appended knockout stage waiting for round 1): not-paired, nothing listed", () => {
    expect(lateEntrySituation({ entity: "player", system: "KNOCKOUT", rounds: [], started: true })).toEqual({
      kind: "not-paired",
      completedRounds: [],
      openRound: null,
    });
  });

  it("started: true for a Swiss stage with no rounds yet: byes kind with nothing to fill in", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: [], started: true })).toEqual({
      kind: "byes",
      completedRounds: [],
      openRound: null,
    });
  });

  it("started: false overrides started rounds (the caller knows better): before-start", () => {
    expect(lateEntrySituation({ entity: "player", system: "SWISS", rounds: rounds("COMPLETED"), started: false }).kind).toBe(
      "before-start",
    );
  });

  it.each([null, undefined, "NOT_A_SYSTEM"])("an unknown system (%s) is never paired automatically", (system) => {
    expect(lateEntrySituation({ entity: "player", system, rounds: rounds("COMPLETED") }).kind).toBe("not-paired");
  });
});

describe("lateEntryNotice — what the arbiter is told after the add", () => {
  const sit = (kind: LateEntryKind, openRound: number | null = null) => ({ kind, completedRounds: [1], openRound });

  it.each(["ROUND_ROBIN", "WAM", "RR_TEAM"] as const)(
    "%s (fixed schedule): LATE_ENTRY_NOT_PAIRED with 'create a round by hand' and 'convert to Swiss'",
    (system) => {
      expect(lateEntryNotice(sit("not-paired"), { system })).toEqual({
        code: "LATE_ENTRY_NOT_PAIRED",
        params: {},
        workarounds: ["createRoundByHand", "convertToSwiss"],
      });
    },
  );

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"] as const)(
    "%s with round 1 still paired: a free bye slot is offered first",
    (system) => {
      expect(lateEntryNotice(sit("not-paired"), { system, koFirstRoundPaired: true })?.workarounds).toEqual([
        "placeInByeSlot",
        "createRoundByHand",
      ]);
    },
  );

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)("%s past round 1: never offered convert-to-Swiss, no bye slot", (system) => {
    const n = lateEntryNotice(sit("not-paired"), { system, koFirstRoundPaired: false });
    expect(n?.workarounds).toEqual(["createRoundByHand"]);
    expect(n?.workarounds).not.toContain("convertToSwiss");
  });

  it("koFirstRoundPaired is ignored for a round robin (no bracket slot exists)", () => {
    expect(lateEntryNotice(sit("not-paired"), { system: "ROUND_ROBIN", koFirstRoundPaired: true })?.workarounds).not.toContain(
      "placeInByeSlot",
    );
  });

  it.each([
    ["byes", 4],
    ["team-byes", 2],
  ] as const)("Swiss %s with round %i paired: LATE_ENTRY_OPEN_ROUND names that round", (kind, round) => {
    expect(lateEntryNotice(sit(kind, round), { system: kind === "byes" ? "SWISS" : "SWISS_TEAM" })).toEqual({
      code: "LATE_ENTRY_OPEN_ROUND",
      params: { round },
      workarounds: ["openPairings"],
    });
  });

  it.each([
    ["byes", null],
    ["team-byes", null],
    ["roster", 3],
    ["before-start", null],
  ] as const)("%s with open round %s: no notice", (kind, open) => {
    expect(lateEntryNotice(sit(kind, open), { system: "SWISS" })).toBeNull();
  });
});

describe("validateMissedRounds — the 400 an arbiter gets for a bad set", () => {
  const swiss = rounds("COMPLETED", "COMPLETED", "COMPLETED", "PAIRED", "PENDING");
  const v = (
    missedRounds: { roundNumber: number; result: LateEntryResult | null }[],
    opts: { kind?: LateEntryKind; gameRounds?: number[]; rounds?: RoundState[] } = {},
  ) =>
    validateMissedRounds({
      kind: opts.kind ?? "byes",
      rounds: opts.rounds ?? swiss,
      missedRounds,
      gameRounds: opts.gameRounds ? new Set(opts.gameRounds) : undefined,
    });

  it("a zero, a half and a full bye in three completed rounds: valid", () => {
    expect(
      v([
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
        { roundNumber: 3, result: "BYE" },
      ]),
    ).toBeNull();
  });

  it("no missed rounds at all is valid for every kind (a not-paired add sends none)", () => {
    for (const kind of ["before-start", "byes", "team-byes", "roster", "not-paired"] as const) {
      expect(v([], { kind })).toBeNull();
    }
  });

  it.each(["before-start", "roster", "not-paired"] as const)("%s refuses any missed round: not applicable", (kind) => {
    expect(v([{ roundNumber: 1, result: "ZERO_POINT_BYE" }], { kind })).toEqual({
      key: "missedRoundsNotApplicable",
      params: {},
    });
  });

  it.each([
    [4, "the PAIRED round"],
    [5, "a PENDING placeholder"],
    [6, "a round that does not exist"],
    [0, "round zero"],
  ])("round %i (%s) is not completed", (roundNumber) => {
    expect(v([{ roundNumber, result: "ZERO_POINT_BYE" }])).toEqual({
      key: "missedRoundNotCompleted",
      params: { round: roundNumber },
    });
  });

  it("an IN_PROGRESS round is not completed either", () => {
    expect(v([{ roundNumber: 2, result: "BYE" }], { rounds: rounds("COMPLETED", "IN_PROGRESS") })).toEqual({
      key: "missedRoundNotCompleted",
      params: { round: 2 },
    });
  });

  it("the same round twice is a duplicate, named by its number", () => {
    expect(
      v([
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "BYE" },
      ]),
    ).toEqual({ key: "missedRoundDuplicate", params: { round: 2 } });
  });

  it("a duplicated open round answers not-completed: its first entry already fails", () => {
    // first entry round 4 is not completed → that is the first reason (request order).
    expect(
      v([
        { roundNumber: 4, result: "BYE" },
        { roundNumber: 4, result: "BYE" },
      ]),
    ).toEqual({ key: "missedRoundNotCompleted", params: { round: 4 } });
  });

  it("the first offending entry in request order answers, not the lowest round", () => {
    expect(
      v([
        { roundNumber: 3, result: "BYE" },
        { roundNumber: 5, result: "BYE" },
        { roundNumber: 4, result: "BYE" },
      ]),
    ).toEqual({ key: "missedRoundNotCompleted", params: { round: 5 } });
  });

  it("a round where the entrant played an opponent is refused (edit / move back)", () => {
    expect(v([{ roundNumber: 2, result: "BYE" }], { gameRounds: [2] })).toEqual({
      key: "missedRoundHasGame",
      params: { round: 2 },
    });
  });

  it("removing the bye (null) of a round with a game is still refused: the game is not a bye", () => {
    expect(v([{ roundNumber: 1, result: null }], { gameRounds: [1] })).toEqual({
      key: "missedRoundHasGame",
      params: { round: 1 },
    });
  });

  it("a game in another round does not affect a bye in round 3", () => {
    expect(v([{ roundNumber: 3, result: "HALF_POINT_BYE" }], { gameRounds: [1, 2] })).toBeNull();
  });

  it("a Swiss team cannot get a half-point bye (a team bye scores whole boards)", () => {
    expect(v([{ roundNumber: 1, result: "HALF_POINT_BYE" }], { kind: "team-byes" })).toEqual({
      key: "missedRoundHalfByeTeam",
      params: { round: 1 },
    });
  });

  it.each(["ZERO_POINT_BYE", "BYE", null] as const)("a Swiss team takes %s", (result) => {
    expect(v([{ roundNumber: 2, result }], { kind: "team-byes" })).toBeNull();
  });

  it("a team's has-game check comes before the half-bye check", () => {
    expect(v([{ roundNumber: 1, result: "HALF_POINT_BYE" }], { kind: "team-byes", gameRounds: [1] })?.key).toBe(
      "missedRoundHasGame",
    );
  });

  it("an individual may take a half-point bye in every completed round (all draws-like start)", () => {
    expect(v([1, 2, 3].map((n) => ({ roundNumber: n, result: "HALF_POINT_BYE" as const })))).toBeNull();
  });

  it("late entry in round 30 of a long Swiss: 29 completed rounds are all valid", () => {
    const long = [...Array(29)].map((_, i) => r(i + 1, "COMPLETED")).concat([r(30, "PAIRED")]);
    const set = long.slice(0, 29).map((x) => ({ roundNumber: x.roundNumber, result: "ZERO_POINT_BYE" as const }));
    expect(v(set, { rounds: long })).toBeNull();
  });
});

describe("FIDE mode — the missed-round results C.04 allows", () => {
  it.each([
    [0, ["ZERO_POINT_BYE"]],
    [0.25, ["ZERO_POINT_BYE"]],
    [0.5, ["ZERO_POINT_BYE", "HALF_POINT_BYE"]],
    [0.75, ["ZERO_POINT_BYE", "HALF_POINT_BYE"]],
    [1, ["ZERO_POINT_BYE", "BYE"]],
    [-1, ["ZERO_POINT_BYE"]],
  ])("requested-bye value %s → %j", (points, allowed) => {
    expect(fideAllowedLateEntryResults(points)).toEqual(allowed);
  });

  it("zero is always allowed, whatever the requested-bye value", () => {
    for (const p of [0, 0.5, 1]) expect(fideAllowedLateEntryResults(p)).toContain("ZERO_POINT_BYE");
  });

  it("requested bye ½: a full-point bye violates, a half does not", () => {
    expect(
      fideLateEntryViolations(
        [
          { roundNumber: 1, result: "HALF_POINT_BYE" },
          { roundNumber: 2, result: "BYE" },
          { roundNumber: 3, result: "ZERO_POINT_BYE" },
        ],
        0.5,
      ),
    ).toEqual([2]);
  });

  it("requested bye 1: a half-point bye violates (only 0 or the requested value)", () => {
    expect(fideLateEntryViolations([{ roundNumber: 4, result: "HALF_POINT_BYE" }], 1)).toEqual([4]);
  });

  it("requested bye 0: half and full both violate, listed in request order", () => {
    expect(
      fideLateEntryViolations(
        [
          { roundNumber: 3, result: "BYE" },
          { roundNumber: 1, result: "HALF_POINT_BYE" },
        ],
        0,
      ),
    ).toEqual([3, 1]);
  });

  it("removing a bye (null) never violates FIDE mode", () => {
    expect(fideLateEntryViolations([{ roundNumber: 2, result: null }], 0)).toEqual([]);
  });

  it("no missed rounds: nothing violates", () => {
    expect(fideLateEntryViolations([], 0)).toEqual([]);
  });
});

describe("buildLateEntryByeRows — one bye row per missed round, after the round's last board", () => {
  const map = new Map([
    [1, { id: "r1", lastBoard: 7 }],
    [2, { id: "r2", lastBoard: 8 }],
    [3, { id: "r3", lastBoard: 0 }],
  ]);

  it("rows come in round order whatever the request order, each on lastBoard + 1", () => {
    const rows = buildLateEntryByeRows({
      playerId: "p",
      missedRounds: [
        { roundNumber: 2, result: "BYE" },
        { roundNumber: 1, result: "HALF_POINT_BYE" },
      ],
      rounds: map,
    });
    expect(rows).toEqual([
      { roundId: "r1", boardNumber: 8, whitePlayerId: "p", blackPlayerId: null, result: "HALF_POINT_BYE" },
      { roundId: "r2", boardNumber: 9, whitePlayerId: "p", blackPlayerId: null, result: "BYE" },
    ]);
  });

  it("a round without boards yet gets board 1", () => {
    expect(
      buildLateEntryByeRows({ playerId: "p", missedRounds: [{ roundNumber: 3, result: "ZERO_POINT_BYE" }], rounds: map })[0]
        .boardNumber,
    ).toBe(1);
  });

  it("the entrant is always the white seat, never the black one (a bye has no opponent)", () => {
    const rows = buildLateEntryByeRows({
      playerId: "late",
      missedRounds: [1, 2, 3].map((n) => ({ roundNumber: n, result: "ZERO_POINT_BYE" as const })),
      rounds: map,
    });
    expect(rows.every((x) => x.whitePlayerId === "late" && x.blackPlayerId === null)).toBe(true);
  });

  it("does not mutate the caller's array (sorting a copy)", () => {
    const missed = [
      { roundNumber: 2, result: "BYE" as const },
      { roundNumber: 1, result: "BYE" as const },
    ];
    buildLateEntryByeRows({ playerId: "p", missedRounds: missed, rounds: map });
    expect(missed.map((m) => m.roundNumber)).toEqual([2, 1]);
  });

  it("an unresolved round throws instead of writing a row into nowhere", () => {
    expect(() =>
      buildLateEntryByeRows({ playerId: "p", missedRounds: [{ roundNumber: 9, result: "BYE" }], rounds: map }),
    ).toThrow(/round 9 not resolved/);
  });

  it("nothing missed: no rows", () => {
    expect(buildLateEntryByeRows({ playerId: "p", missedRounds: [], rounds: map })).toEqual([]);
  });
});

describe("schemas — what the API accepts", () => {
  it.each([
    [{ roundNumber: 1, result: "BYE" }, true],
    [{ roundNumber: 0, result: "BYE" }, false],
    [{ roundNumber: -3, result: "BYE" }, false],
    [{ roundNumber: 1.5, result: "BYE" }, false],
    [{ roundNumber: "1", result: "BYE" }, false],
    [{ roundNumber: 1, result: "NOT_PLAYED" }, false],
    [{ roundNumber: 1, result: "WHITE_WINS" }, false],
    [{ roundNumber: 1, result: null }, false],
    [{ roundNumber: 1 }, false],
  ])("missedRoundSchema %j → %s", (value, ok) => {
    expect(missedRoundSchema.safeParse(value).success).toBe(ok);
  });

  it("missedRoundEditSchema takes null (remove the bye), the creation schema does not", () => {
    expect(missedRoundEditSchema.safeParse({ roundNumber: 2, result: null }).success).toBe(true);
    expect(missedRoundSchema.safeParse({ roundNumber: 2, result: null }).success).toBe(false);
  });

  it("at creation 200 missed rounds pass, 201 fail; an empty list passes", () => {
    const many = (n: number) => [...Array(n)].map((_, i) => ({ roundNumber: i + 1, result: "ZERO_POINT_BYE" }));
    expect(missedRoundsSchema.safeParse(many(200)).success).toBe(true);
    expect(missedRoundsSchema.safeParse(many(201)).success).toBe(false);
    expect(missedRoundsSchema.safeParse([]).success).toBe(true);
  });

  it("the edit body needs at least one round; acknowledge and breakGlass are optional", () => {
    expect(missedRoundsBodySchema.safeParse({ missedRounds: [] }).success).toBe(false);
    expect(missedRoundsBodySchema.safeParse({ missedRounds: [{ roundNumber: 1, result: null }] }).success).toBe(true);
    expect(
      missedRoundsBodySchema.safeParse({
        missedRounds: [{ roundNumber: 1, result: "BYE" }],
        acknowledge: ["FIDE_MODE_LOCKED"],
        breakGlass: true,
      }).success,
    ).toBe(true);
    expect(missedRoundsBodySchema.safeParse({ missedRounds: [{ roundNumber: 1, result: "BYE" }], breakGlass: "yes" }).success).toBe(
      false,
    );
  });
});
