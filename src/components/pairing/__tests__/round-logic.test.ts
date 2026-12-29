import { describe, it, expect, test } from "vitest";
import {
  chess960BannerSp,
  computeRoundGates,
  isConcurrentChangeRefusal,
  isRrAuto,
  deletesWholeSchedule,
  keepListedRounds,
  rollbackKnockoutResult,
  beginKoResultEntry,
  settleKoResultEntry,
  withRoundStatus,
  unlistedRoundNumbers,
  unratedWarningFromResponse,
  unratedWarningFromWorkaround,
  offersUnratedLottery,
} from "../round-logic";

const ALL_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const;

const summary = (roundNumber: number, status: string) => ({ id: `r${roundNumber}`, roundNumber, status });
const shown = (roundNumber: number, status: string, results: string[] = ["NOT_PLAYED"]) => ({
  roundNumber,
  status,
  pairings: results.map((result) => ({ result })),
});

function gates(overrides: Partial<Parameters<typeof computeRoundGates>[0]> = {}) {
  return computeRoundGates({
    tournamentType: "SWISS",
    rrMode: "standard",
    rounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")],
    roundData: shown(2, "PAIRED"),
    readOnly: false,
    canReopenRound: true,
    totalRounds: 5,
    ...overrides,
  });
}

describe("isRrAuto", () => {
  test.each(ALL_TYPES)("%s with an automatic rrMode", (type) => {
    expect(isRrAuto(type, "standard")).toBe(type === "ROUND_ROBIN");
    expect(isRrAuto(type, "scheveningen")).toBe(type === "ROUND_ROBIN");
    expect(isRrAuto(type, "simultaneous")).toBe(type === "ROUND_ROBIN");
  });

  test.each(ALL_TYPES)("%s with rrMode manual is never automatic", (type) => {
    expect(isRrAuto(type, "manual")).toBe(false);
  });
});

describe("computeRoundGates — canGenerateNext", () => {
  // Every type, three round-list states: none yet, last round open, last round done.
  const cases: Record<(typeof ALL_TYPES)[number], [boolean, boolean, boolean]> = {
    SWISS: [true, false, true],
    ROUND_ROBIN: [true, false, false],
    WAM: [true, false, false],
    KNOCKOUT: [true, false, true],
    SWISS_TEAM: [true, false, true],
    RR_TEAM: [true, false, true],
    KNOCKOUT_TEAM: [true, false, true],
  };
  test.each(ALL_TYPES)("%s (rrMode standard)", (type) => {
    const [none, open, done] = cases[type];
    expect(gates({ tournamentType: type, rounds: [], roundData: null }).canGenerateNext).toBe(none);
    expect(gates({ tournamentType: type, rounds: [summary(1, "PAIRED")] }).canGenerateNext).toBe(open);
    expect(gates({ tournamentType: type, rounds: [summary(1, "COMPLETED")] }).canGenerateNext).toBe(done);
  });

  // D4 Q7: `rrMode` only means something for a round-robin system; elsewhere
  // a stale stored "manual" changes nothing (the standard cases above).
  test("rrMode manual only checks the round budget (ROUND_ROBIN, RR_TEAM)", () => {
    for (const type of ["ROUND_ROBIN", "RR_TEAM"] as const) {
      expect(gates({ tournamentType: type, rrMode: "manual", rounds: [summary(1, "PAIRED")] }).canGenerateNext).toBe(true);
      expect(
        gates({ tournamentType: type, rrMode: "manual", rounds: [summary(1, "COMPLETED")], totalRounds: 1 }).canGenerateNext,
      ).toBe(false);
    }
  });

  test("a stage-scoped round budget replaces the pipeline-wide totalRounds", () => {
    const rounds = [summary(1, "COMPLETED"), summary(2, "COMPLETED")];
    expect(gates({ rounds, totalRounds: 9 }).canGenerateNext).toBe(true);
    expect(gates({ rounds, totalRounds: 9, stageRoundBudget: 2 }).canGenerateNext).toBe(false);
  });
});

describe("computeRoundGates — latest round and delete", () => {
  it("the newest round is the latest; an earlier one is not", () => {
    expect(gates().isLatestRound).toBe(true);
    expect(gates({ roundData: shown(1, "COMPLETED") }).isLatestRound).toBe(false);
  });

  it("keeps the original falsy values (null without a round, false otherwise)", () => {
    expect(gates({ roundData: null }).isLatestRound).toBeNull();
    expect(gates({ roundData: null }).canDelete).toBeNull();
    expect(gates({ rounds: [], roundData: shown(1, "PAIRED") }).isLatestRound).toBe(false);
  });

  it("only the latest, not completed round can be deleted", () => {
    expect(gates().canDelete).toBe(true);
    expect(gates({ roundData: shown(2, "IN_PROGRESS") }).canDelete).toBe(true);
    expect(gates({ rounds: [summary(1, "COMPLETED"), summary(2, "COMPLETED")], roundData: shown(2, "COMPLETED") }).canDelete).toBe(false);
    expect(gates({ roundData: shown(1, "COMPLETED") }).canDelete).toBe(false);
  });
});

describe("computeRoundGates — editor and colour swap", () => {
  test.each(["PAIRED", "IN_PROGRESS", "COMPLETED"])("round %s", (status) => {
    const g = gates({ roundData: shown(2, status) });
    // Final review, finding 5: a round under way stays editable (games with a result locked).
    expect(g.canEdit).toBe(status !== "COMPLETED");
    expect(g.canSwapColors).toBe(status !== "COMPLETED");
  });

  it("colour swap needs canReopenRound and is never offered read-only", () => {
    expect(gates({ canReopenRound: false }).canSwapColors).toBe(false);
    expect(gates({ readOnly: true }).canSwapColors).toBe(false);
    expect(gates({ roundData: null }).canSwapColors).toBe(false);
    expect(gates({ roundData: null }).canEdit).toBe(false);
  });

  it("the swap re-locks only when every game has a result and the round is not completed", () => {
    expect(gates({ roundData: shown(2, "IN_PROGRESS", ["WHITE_WIN", "DRAW"]) }).colorSwapWouldRelock).toBe(true);
    expect(gates({ roundData: shown(2, "IN_PROGRESS", ["WHITE_WIN", "NOT_PLAYED"]) }).colorSwapWouldRelock).toBe(false);
    expect(gates({ roundData: shown(2, "COMPLETED", ["WHITE_WIN"]) }).colorSwapWouldRelock).toBe(false);
    expect(gates({ roundData: null }).colorSwapWouldRelock).toBe(false);
  });
});

describe("computeRoundGates — regenerate and pair-remaining", () => {
  const expected: Record<(typeof ALL_TYPES)[number], { regenerate: boolean; pairRemaining: boolean }> = {
    SWISS: { regenerate: true, pairRemaining: true },
    ROUND_ROBIN: { regenerate: false, pairRemaining: false }, // rrMode standard → automatic RR
    WAM: { regenerate: false, pairRemaining: false },
    KNOCKOUT: { regenerate: true, pairRemaining: false },
    SWISS_TEAM: { regenerate: true, pairRemaining: false },
    RR_TEAM: { regenerate: true, pairRemaining: false },
    KNOCKOUT_TEAM: { regenerate: true, pairRemaining: false },
  };
  test.each(ALL_TYPES)("%s on a PAIRED round", (type) => {
    const g = gates({ tournamentType: type });
    expect(g.canRegenerate).toBe(expected[type].regenerate);
    expect(g.canPairRemaining).toBe(expected[type].pairRemaining);
  });

  it("manual round-robin can regenerate a PAIRED round", () => {
    expect(gates({ tournamentType: "ROUND_ROBIN", rrMode: "manual" }).canRegenerate).toBe(true);
  });

  it("never once games are played", () => {
    expect(gates({ roundData: shown(2, "IN_PROGRESS") }).canRegenerate).toBe(false);
    expect(gates({ roundData: shown(2, "IN_PROGRESS") }).canPairRemaining).toBe(false);
    expect(gates({ roundData: null }).canRegenerate).toBe(false);
  });
});

describe("computeRoundGates — exclusions (announced byes)", () => {
  // Offered only where the server reads them: a PAIRED Swiss round, or a
  // round robin in manual mode (regenerate). EXCLUSIONS_NOT_SWISS otherwise.
  const expected: Record<(typeof ALL_TYPES)[number], boolean> = {
    SWISS: true,
    ROUND_ROBIN: false, // rrMode standard
    WAM: false,
    KNOCKOUT: false,
    SWISS_TEAM: false,
    RR_TEAM: false,
    KNOCKOUT_TEAM: false,
  };
  test.each(ALL_TYPES)("%s on a PAIRED round", (type) => {
    expect(gates({ tournamentType: type }).canManageExclusions).toBe(expected[type]);
  });

  it("a round robin in manual mode", () => {
    expect(gates({ tournamentType: "ROUND_ROBIN", rrMode: "manual" }).canManageExclusions).toBe(true);
  });

  it("the system that paired the round wins over the type (a converted tournament)", () => {
    const rounds = [summary(1, "COMPLETED"), { ...summary(2, "PAIRED"), pairingSystem: "ROUND_ROBIN" }];
    expect(gates({ tournamentType: "SWISS", rounds }).canManageExclusions).toBe(false);
    const swissRound = [summary(1, "COMPLETED"), { ...summary(2, "PAIRED"), pairingSystem: "SWISS" }];
    expect(gates({ tournamentType: "ROUND_ROBIN", rounds: swissRound }).canManageExclusions).toBe(true);
  });

  it("never once the round started", () => {
    expect(gates({ roundData: shown(2, "IN_PROGRESS") }).canManageExclusions).toBe(false);
    expect(gates({ roundData: null }).canManageExclusions).toBe(false);
  });
});

describe("chess960BannerSp", () => {
  const round = { chess960Sp: 42 };
  it("TOURNAMENT mode shows the tournament position", () => {
    expect(chess960BannerSp({ mode: "TOURNAMENT", tournamentSp: 518 }, round)).toBe(518);
    expect(chess960BannerSp({ mode: "TOURNAMENT", tournamentSp: null }, round)).toBeNull();
  });
  it("ROUND mode shows the round's position", () => {
    expect(chess960BannerSp({ mode: "ROUND", tournamentSp: 518 }, round)).toBe(42);
    expect(chess960BannerSp({ mode: "ROUND", tournamentSp: 518 }, {})).toBeNull();
  });
  it("GAME mode, a classical tournament or no round shows no banner", () => {
    expect(chess960BannerSp({ mode: "GAME", tournamentSp: 518 }, round)).toBeNull();
    expect(chess960BannerSp(null, round)).toBeNull();
    expect(chess960BannerSp({ mode: "TOURNAMENT", tournamentSp: 518 }, null)).toBeNull();
  });
});

describe("unratedWarningFromResponse", () => {
  it("copies count, names and details", () => {
    expect(unratedWarningFromResponse({ count: 3, affectedNames: ["A", "B"], details: ["x"] })).toEqual({
      count: 3,
      affectedNames: ["A", "B"],
      details: ["x"],
    });
  });
  it("defaults a missing count and name list", () => {
    expect(unratedWarningFromResponse({})).toEqual({ count: 0, affectedNames: [], details: undefined });
  });
});

// altbach-day FINDING-03 / 34: the refusal is an explained block; the draw is one of its ways out.
describe("offersUnratedLottery", () => {
  const block = (ids: string[]) => ({
    code: "NO_RATING_FOR_DISPLAY",
    reason: "r",
    consequence: null,
    overridable: false,
    ack: null,
    workarounds: ids.map((id) => ({ id, kind: id === "drawUnratedLottery" ? "action" : "link", label: id })),
  });
  it("the 409 block offering the draw opens the lottery dialog", () => {
    expect(offersUnratedLottery(409, { code: "NO_RATING_FOR_DISPLAY", block: block(["drawUnratedLottery", "updateRatings"]) } as never)).toBe(true);
  });
  it("FIDE mode (no draw among the ways out): the blocked-action dialog instead", () => {
    expect(offersUnratedLottery(409, { code: "NO_RATING_FOR_DISPLAY", block: block(["sortUnratedToEnd", "updateRatings"]) } as never)).toBe(false);
  });
  it("the plain 400 of an older server still opens it; any other code never", () => {
    expect(offersUnratedLottery(400, { code: "NO_RATING_FOR_DISPLAY" })).toBe(true);
    expect(offersUnratedLottery(400, { code: "BLANKET_DEFAULT_NOT_CONFIGURED" })).toBe(false);
    expect(offersUnratedLottery(409, { code: "GROUPS_INCOMPLETE" })).toBe(false);
  });
});

describe("unratedWarningFromWorkaround", () => {
  it("the panel's / preview's draw button: count and the server's names line", () => {
    expect(unratedWarningFromWorkaround({ params: { count: 14, details: "Affected: A, B" } })).toEqual({
      count: 14,
      affectedNames: [],
      details: ["Affected: A, B"],
    });
    expect(unratedWarningFromWorkaround({})).toEqual({ count: 0, affectedNames: [] });
  });
});

/*
 * R4 (second review of 14b): TeamPairingsView's re-sync from `initialRounds`
 * (router.refresh() after a reset or a deletion) kept the round cache and the
 * per-round team scores of rounds that were gone. When the same round number
 * came back, load(n) re-showed the cached old round with its old board-pairing
 * ids. The re-sync now drops every round number the new list no longer has.
 */
describe("pruning rounds no longer listed (team view re-sync)", () => {
  const listed = (...numbers: number[]) => numbers.map((n) => summary(n, "PAIRED"));

  it("unlistedRoundNumbers names the known rounds the list lost", () => {
    const cache = new Map([[1, "r1"], [2, "r2"], [3, "r3"]]);
    expect(unlistedRoundNumbers(cache.keys(), listed(1, 3))).toEqual([2]);
    expect(unlistedRoundNumbers(cache.keys(), listed(1, 2, 3, 4))).toEqual([]);
  });

  it("an emptied list drops every known round", () => {
    expect(unlistedRoundNumbers([1, 2, 3], [])).toEqual([1, 2, 3]);
  });

  it("keepListedRounds drops the scores of unlisted rounds and keeps the others", () => {
    const scores = { 1: { a: 0 }, 2: { a: 1 }, 3: { a: 2 } };
    expect(keepListedRounds(scores, listed(1, 3))).toEqual({ 1: { a: 0 }, 3: { a: 2 } });
    expect(keepListedRounds(scores, [])).toEqual({});
  });

  it("keepListedRounds returns the same object when nothing is dropped (no needless re-render)", () => {
    const scores = { 1: { a: 0 }, 2: { a: 1 } };
    expect(keepListedRounds(scores, listed(1, 2, 3))).toBe(scores);
  });
});

describe("withRoundStatus — the status chip of a round taken from the server", () => {
  const list = [
    { id: "a", roundNumber: 1, status: "IN_PROGRESS" },
    { id: "b", roundNumber: 2, status: "PAIRED" },
  ];

  it("sets the round's status and keeps the other entries", () => {
    expect(withRoundStatus(list, { roundNumber: 1, status: "COMPLETED" })).toEqual([
      { id: "a", roundNumber: 1, status: "COMPLETED" },
      { id: "b", roundNumber: 2, status: "PAIRED" },
    ]);
  });

  it("returns the same array when the status is unchanged or the round is not listed", () => {
    expect(withRoundStatus(list, { roundNumber: 2, status: "PAIRED" })).toBe(list);
    expect(withRoundStatus(list, { roundNumber: 3, status: "COMPLETED" })).toBe(list);
  });
});

describe("deletesWholeSchedule", () => {
  const round = (manual: boolean[]) => ({ pairings: manual.map((isManual) => ({ isManual })) });
  it("an automatic round robin resets the whole schedule from a schedule round", () => {
    expect(deletesWholeSchedule(true, round([false, false]))).toBe(true);
    expect(deletesWholeSchedule(true, round([true, false]))).toBe(true);
  });
  it("a round made by hand after the schedule is deleted on its own", () => {
    expect(deletesWholeSchedule(true, round([true, true]))).toBe(false);
    expect(deletesWholeSchedule(true, round([]))).toBe(false);
  });
  it("never outside an automatic round robin", () => {
    expect(deletesWholeSchedule(false, round([false]))).toBe(false);
  });
});

// R4: KnockoutView's failed result PATCH restored the whole pairings
// snapshot taken before its optimistic update, blanking the optimistic value
// of another game whose PATCH overlapped it until the next router.refresh().
// The rollback now touches only the failed game (the rule of result-entry.ts:
// a failure rolls back only its own cell). KNOCKOUT in every bracket
// configuration (single elimination; double elimination with either grand
// final mode) enters individual results here; KNOCKOUT_TEAM enters board
// results through TeamPairingsView (createResultEntry), which already rolls
// back per cell.
describe("rollbackKnockoutResult", () => {
  const game = (id: string, result: string) => ({ id, result, koBracketSlot: 1 });
  const before = () => [
    { roundId: "r1", pairings: [game("g0", "WHITE_WIN")] },
    { roundId: "r2", pairings: [game("a", "NOT_PLAYED"), game("b", "NOT_PLAYED")] },
  ];

  test("a failed PATCH on game a keeps game b's optimistic value (overlapping entry) on show", () => {
    const shownNow = before();
    shownNow[1].pairings = [game("a", "WHITE_WIN"), game("b", "BLACK_WIN")]; // both optimistic

    const next = rollbackKnockoutResult(shownNow, "r2", "a", "WHITE_WIN", "NOT_PLAYED");

    expect(next[1].pairings).toEqual([game("a", "NOT_PLAYED"), game("b", "BLACK_WIN")]);
    expect(next[0]).toBe(shownNow[0]);
  });

  test("a later entry of the same game replaced the value meanwhile: it stays", () => {
    const shownNow = before();
    shownNow[1].pairings = [game("a", "DRAW"), game("b", "NOT_PLAYED")];

    const next = rollbackKnockoutResult(shownNow, "r2", "a", "WHITE_WIN", "NOT_PLAYED");

    expect(next[1].pairings[0]).toEqual(game("a", "DRAW"));
  });

  test("a round that is not the failed game's round is never touched", () => {
    const shownNow = before();
    const next = rollbackKnockoutResult(shownNow, "r1", "a", "WHITE_WIN", "NOT_PLAYED");
    expect(next[1]).toBe(shownNow[1]);
    expect(next[0].pairings).toEqual([game("g0", "WHITE_WIN")]);
  });
});

// P5: two stacked entries on one game (A, then B over A's optimistic value)
// that both fail must end at the value the server has — the one shown before
// A — whichever fails first. `previous` used to be the value on show when an
// entry started, so B rolled back to A's optimistic value when A failed first.
describe("KnockoutView result-entry ledger (beginKoResultEntry / settleKoResultEntry)", () => {
  const game = (id: string, result: string) => ({ id, result });
  function shown(result: string) {
    return [{ roundId: "r2", pairings: [game("a", result)] }];
  }
  /** Runs entries A (WHITE_WIN) then B (DRAW) on game a, starting from NOT_PLAYED. */
  function stacked() {
    const ledger = new Map<string, { base: string; inFlight: number }>();
    beginKoResultEntry(ledger, "a", "NOT_PLAYED"); // A starts
    beginKoResultEntry(ledger, "a", "WHITE_WIN"); // B starts while A is in flight
    return ledger;
  }

  test("A fails first, then B: the game ends at the original value", () => {
    const ledger = stacked();
    let view = shown("DRAW");
    view = rollbackKnockoutResult(view, "r2", "a", "WHITE_WIN", settleKoResultEntry(ledger, "a", null));
    expect(view[0].pairings[0].result).toBe("DRAW"); // B still on show
    view = rollbackKnockoutResult(view, "r2", "a", "DRAW", settleKoResultEntry(ledger, "a", null));
    expect(view[0].pairings[0].result).toBe("NOT_PLAYED");
    expect(ledger.size).toBe(0);
  });

  test("B fails first, then A: the game ends at the original value", () => {
    const ledger = stacked();
    let view = shown("DRAW");
    view = rollbackKnockoutResult(view, "r2", "a", "DRAW", settleKoResultEntry(ledger, "a", null));
    view = rollbackKnockoutResult(view, "r2", "a", "WHITE_WIN", settleKoResultEntry(ledger, "a", null));
    expect(view[0].pairings[0].result).toBe("NOT_PLAYED");
  });

  test("A saved, then B fails: the game ends at A's saved value", () => {
    const ledger = stacked();
    let view = shown("DRAW");
    settleKoResultEntry(ledger, "a", "WHITE_WIN");
    view = rollbackKnockoutResult(view, "r2", "a", "DRAW", settleKoResultEntry(ledger, "a", null));
    expect(view[0].pairings[0].result).toBe("WHITE_WIN");
  });

  test("a single entry rolls back to the value shown when it started", () => {
    const ledger = new Map<string, { base: string; inFlight: number }>();
    expect(beginKoResultEntry(ledger, "a", "BLACK_WIN")).toBe("BLACK_WIN");
    expect(settleKoResultEntry(ledger, "a", null)).toBe("BLACK_WIN");
    expect(ledger.size).toBe(0);
  });
});

describe("isConcurrentChangeRefusal", () => {
  test.each([
    [409, "PARTICIPANTS_CHANGED_DURING_GENERATION", true],
    [409, "ROUNDS_CHANGED_DURING_GENERATION", true],
    [409, "TOURNAMENT_TYPE_CHANGED", true],
    [409, "ENTRANTS_CHANGED_DURING_GENERATION", true],
    [409, "PARTICIPANTS_NOT_SORTED", false],
    [409, "FIDE_MODE_LOCKED", false],
    [409, undefined, false],
    [400, "ROUNDS_CHANGED_DURING_GENERATION", false],
    [500, "TOURNAMENT_TYPE_CHANGED", false],
  ])("%s %s → %s", (status, code, expected) => {
    expect(isConcurrentChangeRefusal(status, code)).toBe(expected);
  });
});
