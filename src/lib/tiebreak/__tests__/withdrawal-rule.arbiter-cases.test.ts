import { describe, it, expect } from "vitest";
import {
  creditCutoffsMatter,
  creditsRow,
  creditsUnplayed,
  entrantCreditCutoffs,
  entrantCreditCutoffsMatter,
  isScheduledRound,
  isUnplayed,
  unplayedCreditCutoffs,
  type CreditRound,
  type EntrantCreditRound,
} from "../withdrawal";

/**
 * The withdrawal rule as the arbiter meets it (tiebreak/CLAUDE.md,
 * withdrawal.ts header): a withdrawn entrant keeps everything scored before
 * the withdrawal; in a round of a schedule written in one go (round-robin
 * family unless rrMode manual, WAM group phase, not made by hand) a bye /
 * forfeit after its last appearance at the board credits nothing. Rounds
 * paired one at a time (Swiss, knockout, Swiss team, knockout team, manual
 * round robin, rounds made by hand) never seat a withdrawn entrant, so every
 * row of theirs counts.
 */

const g = (whitePlayerId: string, blackPlayerId: string | null, result: string) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

describe("isUnplayed — which results were not won at the board", () => {
  it.each([
    ["BYE", true],
    ["HALF_POINT_BYE", true],
    ["ZERO_POINT_BYE", true],
    ["WHITE_WIN_FORFEIT", true],
    ["BLACK_WIN_FORFEIT", true],
    ["DOUBLE_FORFEIT", true],
    ["DRAW_FORFEIT", true],
    ["WHITE_WIN", false],
    ["BLACK_WIN", false],
    ["DRAW", false],
    // NOT_PLAYED scores nothing for anyone; it is neither a bye nor a forfeit.
    ["NOT_PLAYED", false],
    // A string the enum does not know (an old export) is not an unplayed result.
    ["UNKNOWN_RESULT", false],
  ])("%s → %s", (result, expected) => {
    expect(isUnplayed(result)).toBe(expected);
  });
});

describe("isScheduledRound — which rounds are a schedule written in one go", () => {
  const T = (type: string | null | undefined, rrMode: string | null | undefined = null) => ({ type, rrMode });

  it.each([
    // [label, round, tournament, expected]
    ["ROUND_ROBIN standard mode", {}, T("ROUND_ROBIN", "standard"), true],
    ["ROUND_ROBIN mode null (older row)", {}, T("ROUND_ROBIN", null), true],
    ["ROUND_ROBIN mode undefined", {}, T("ROUND_ROBIN", undefined), true],
    ["ROUND_ROBIN manual mode", {}, T("ROUND_ROBIN", "manual"), false],
    ["RR_TEAM standard", {}, T("RR_TEAM", "standard"), true],
    ["RR_TEAM manual", {}, T("RR_TEAM", "manual"), false],
    ["RR_TEAM round made by hand", { handMade: true }, T("RR_TEAM", "standard"), false],
    ["RR_TEAM handMade explicitly false", { handMade: false }, T("RR_TEAM", "standard"), true],
    ["WAM type, no phase on the round", {}, T("WAM"), true],
    ["WAM group phase", { wamPhase: "GROUP" }, T("WAM"), true],
    ["WAM knockout phase", { wamPhase: "KO" }, T("WAM"), false],
    ["WAM any non-GROUP phase string", { wamPhase: "FINAL" }, T("WAM"), false],
    ["WAM group phase, rrMode manual is ignored", { wamPhase: "GROUP" }, T("WAM", "manual"), true],
    ["WAM group round made by hand", { wamPhase: "GROUP", handMade: true }, T("WAM"), false],
    ["SWISS", {}, T("SWISS"), false],
    ["KNOCKOUT", {}, T("KNOCKOUT"), false],
    ["SWISS_TEAM", {}, T("SWISS_TEAM"), false],
    ["KNOCKOUT_TEAM", {}, T("KNOCKOUT_TEAM"), false],
    ["type null, no system anywhere", {}, T(null), false],
    ["type not a tournament type", {}, T("BLITZ_ARENA"), false],
    ["round stamped RR_TEAM in a SWISS_TEAM event", { pairingSystem: "RR_TEAM" }, T("SWISS_TEAM"), true],
    ["round stamped SWISS_TEAM in a RR_TEAM event", { pairingSystem: "SWISS_TEAM" }, T("RR_TEAM"), false],
    ["round stamped KNOCKOUT_TEAM in a RR_TEAM event", { pairingSystem: "KNOCKOUT_TEAM" }, T("RR_TEAM"), false],
    ["PLACEMENT_BRACKET round", { pairingSystem: "PLACEMENT_BRACKET" }, T("KNOCKOUT"), false],
    ["round system null falls back to the stage's (RR_TEAM)", { pairingSystem: null, stagePairingSystem: "RR_TEAM" }, T("SWISS_TEAM"), true],
    ["round system null, stage null → the type (RR_TEAM)", { pairingSystem: null, stagePairingSystem: null }, T("RR_TEAM"), true],
    ["stage KNOCKOUT_TEAM in a RR_TEAM tournament", { stagePairingSystem: "KNOCKOUT_TEAM" }, T("RR_TEAM"), false],
    ["stage WAM in a SWISS tournament", { stagePairingSystem: "WAM" }, T("SWISS"), true],
    ["round stamped WAM in a ROUND_ROBIN manual tournament (WAM ignores rrMode)", { pairingSystem: "WAM" }, T("ROUND_ROBIN", "manual"), true],
    ["round stamped ROUND_ROBIN in a WAM tournament, rrMode manual", { pairingSystem: "ROUND_ROBIN" }, T("WAM", "manual"), false],
    ["GROUP phase with a SWISS round system is not a schedule", { wamPhase: "GROUP", pairingSystem: "SWISS" }, T("WAM"), false],
    ["KO phase wins over a round-robin round system", { wamPhase: "KO", pairingSystem: "ROUND_ROBIN" }, T("ROUND_ROBIN"), false],
    ["rrMode scheveningen (a team round robin) is a schedule", {}, T("RR_TEAM", "scheveningen"), true],
  ])("%s", (_label, round, tournament, expected) => {
    expect(isScheduledRound(round, tournament)).toBe(expected);
  });
});

describe("creditsRow — the one credit decision", () => {
  it.each([
    // [unplayed, round, cutoff, expected]
    [true, 5, undefined, true], // active entrant: everything counts
    [false, 5, undefined, true],
    [false, 9, 0, true], // played at the board: always counts, even with cutoff 0
    [true, 1, 0, false], // cutoff 0: no unplayed row counts, not even round 1
    [true, 3, 3, true], // the cutoff round itself counts (inclusive)
    [true, 4, 3, false], // the round after it does not
    [true, 2, 3, true], // a round before it does
    [false, 4, 3, true], // a played game after the cutoff still counts
  ])("unplayed=%s round=%s cutoff=%s → %s", (unplayed, round, cutoff, expected) => {
    expect(creditsRow(unplayed, round, cutoff)).toBe(expected);
  });
});

describe("creditsUnplayed — per result", () => {
  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"])(
    "%s after the cutoff credits nothing, at the cutoff it does",
    (result) => {
      expect(creditsUnplayed(result, 4, 3)).toBe(false);
      expect(creditsUnplayed(result, 3, 3)).toBe(true);
    },
  );

  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "NOT_PLAYED"])("%s credits after the cutoff (no unplayed points)", (result) => {
    expect(creditsUnplayed(result, 7, 2)).toBe(true);
  });
});

describe("entrantCreditCutoffs — the rule over entrant rows", () => {
  const e = (entrantId: string, appeared: boolean, unplayed = !appeared) => ({ entrantId, appeared, unplayed });

  it("no withdrawn entrant: an empty map, whatever the rounds", () => {
    const rounds: EntrantCreditRound[] = [{ roundNumber: 1, scheduled: true, entries: [e("a", true), e("b", false)] }];
    expect(entrantCreditCutoffs([], rounds).size).toBe(0);
  });

  it("a withdrawn entrant with no row at all: cutoff 0 (nothing unplayed counts)", () => {
    expect(entrantCreditCutoffs(["w"], []).get("w")).toBe(0);
    expect(
      entrantCreditCutoffs(["w"], [{ roundNumber: 1, scheduled: true, entries: [e("a", true)] }]).get("w"),
    ).toBe(0);
  });

  it("only the withdrawn ids get a cutoff; active entrants stay absent (= full credit)", () => {
    const rounds: EntrantCreditRound[] = [{ roundNumber: 1, scheduled: true, entries: [e("a", true), e("w", true)] }];
    const cut = entrantCreditCutoffs(["w"], rounds);
    expect(cut.has("a")).toBe(false);
    expect(cut.get("w")).toBe(1);
  });

  it("a withdrawn id listed twice is one entry", () => {
    const cut = entrantCreditCutoffs(["w", "w"], [{ roundNumber: 2, scheduled: true, entries: [e("w", true)] }]);
    expect([...cut.entries()]).toEqual([["w", 2]]);
  });

  it("schedule: the last round with an appearance, gaps in between do not matter", () => {
    const rounds: EntrantCreditRound[] = [
      { roundNumber: 1, scheduled: true, entries: [e("w", true)] },
      { roundNumber: 2, scheduled: true, entries: [e("w", false)] },
      { roundNumber: 3, scheduled: true, entries: [e("w", true)] },
      { roundNumber: 4, scheduled: true, entries: [e("w", false)] },
      { roundNumber: 5, scheduled: true, entries: [e("w", false)] },
    ];
    expect(entrantCreditCutoffs(["w"], rounds).get("w")).toBe(3);
  });

  it("schedule: never appeared at all (withdrew before round 1 was played) → 0", () => {
    const rounds: EntrantCreditRound[] = [1, 2, 3].map((roundNumber) => ({
      roundNumber,
      scheduled: true,
      entries: [e("w", false)],
    }));
    expect(entrantCreditCutoffs(["w"], rounds).get("w")).toBe(0);
  });

  it("rounds paired one at a time: a row moves the cutoff whether or not the entrant appeared", () => {
    const rounds: EntrantCreditRound[] = [
      { roundNumber: 1, entries: [e("w", true)] },
      { roundNumber: 2, scheduled: false, entries: [e("w", false)] },
    ];
    expect(entrantCreditCutoffs(["w"], rounds).get("w")).toBe(2);
  });

  it("mixed pipeline: a later Swiss stage row (paired one at a time) moves the cutoff past an earlier scheduled bye", () => {
    const rounds: EntrantCreditRound[] = [
      { roundNumber: 1, scheduled: true, entries: [e("w", true)] },
      { roundNumber: 2, scheduled: true, entries: [e("w", false)] }, // bye of the schedule
      { roundNumber: 3, scheduled: false, entries: [e("w", false)] }, // Swiss stage pairs w → present then
    ];
    expect(entrantCreditCutoffs(["w"], rounds).get("w")).toBe(3);
  });

  it("rounds given out of order: the cutoff is the highest qualifying round, not the last one read", () => {
    const rounds: EntrantCreditRound[] = [
      { roundNumber: 4, scheduled: true, entries: [e("w", true)] },
      { roundNumber: 2, scheduled: true, entries: [e("w", true)] },
      { roundNumber: 5, scheduled: true, entries: [e("w", false)] },
    ];
    expect(entrantCreditCutoffs(["w"], rounds).get("w")).toBe(4);
  });

  it("two withdrawn entrants are cut independently", () => {
    const rounds: EntrantCreditRound[] = [
      { roundNumber: 1, scheduled: true, entries: [e("w1", true), e("w2", true)] },
      { roundNumber: 2, scheduled: true, entries: [e("w1", false), e("w2", true)] },
      { roundNumber: 3, scheduled: true, entries: [e("w1", false), e("w2", false)] },
    ];
    const cut = entrantCreditCutoffs(["w1", "w2"], rounds);
    expect(cut.get("w1")).toBe(1);
    expect(cut.get("w2")).toBe(2);
  });

  it("an iterable (a Set) of ids works like an array", () => {
    const cut = entrantCreditCutoffs(new Set(["w"]), [{ roundNumber: 6, entries: [e("w", false)] }]);
    expect(cut.get("w")).toBe(6);
  });
});

describe("entrantCreditCutoffsMatter — when the cutoffs can change a total", () => {
  const e = (entrantId: string, appeared: boolean, unplayed: boolean) => ({ entrantId, appeared, unplayed });

  it("no withdrawn entrant → false without reading the rounds", () => {
    expect(entrantCreditCutoffsMatter(new Set(), [{ roundNumber: 1, scheduled: true, entries: [e("a", false, true)] }])).toBe(false);
  });

  it("an unplayed row of a withdrawn entrant in a scheduled round → true", () => {
    expect(entrantCreditCutoffsMatter(new Set(["w"]), [{ roundNumber: 1, scheduled: true, entries: [e("w", false, true)] }])).toBe(true);
  });

  it("the same row in a round paired one at a time → false (every row counts there)", () => {
    expect(entrantCreditCutoffsMatter(new Set(["w"]), [{ roundNumber: 1, entries: [e("w", false, true)] }])).toBe(false);
    expect(entrantCreditCutoffsMatter(new Set(["w"]), [{ roundNumber: 1, scheduled: false, entries: [e("w", false, true)] }])).toBe(false);
  });

  it("an unplayed row of an ACTIVE entrant in a scheduled round → false", () => {
    expect(entrantCreditCutoffsMatter(new Set(["w"]), [{ roundNumber: 1, scheduled: true, entries: [e("a", false, true)] }])).toBe(false);
  });

  it("only played rows of the withdrawn entrant → false", () => {
    expect(entrantCreditCutoffsMatter(new Set(["w"]), [{ roundNumber: 1, scheduled: true, entries: [e("w", true, false)] }])).toBe(false);
  });
});

describe("unplayedCreditCutoffs — the player adapter: who appeared", () => {
  /** One scheduled round 1 holding `row`, w withdrawn: the cutoff says whether w appeared. */
  const cutoffOf = (row: ReturnType<typeof g>) =>
    unplayedCreditCutoffs(["w"], [{ roundNumber: 1, scheduled: true, pairings: [row] }]).get("w");

  it.each([
    ["w white, WHITE_WIN", g("w", "x", "WHITE_WIN"), 1],
    ["w white, BLACK_WIN (lost at the board, still there)", g("w", "x", "BLACK_WIN"), 1],
    ["w black, DRAW", g("x", "w", "DRAW"), 1],
    ["w white, won by forfeit (was present)", g("w", "x", "WHITE_WIN_FORFEIT"), 1],
    ["w black, won by forfeit (was present)", g("x", "w", "BLACK_WIN_FORFEIT"), 1],
    ["w white, lost by forfeit (absent)", g("w", "x", "BLACK_WIN_FORFEIT"), 0],
    ["w black, lost by forfeit (absent)", g("x", "w", "WHITE_WIN_FORFEIT"), 0],
    ["w in a double forfeit (absent)", g("w", "x", "DOUBLE_FORFEIT"), 0],
    ["w in a draw by forfeit (no game)", g("x", "w", "DRAW_FORFEIT"), 0],
    ["w holds the full-point bye", g("w", null, "BYE"), 0],
    ["w holds a requested half-point bye", g("w", null, "HALF_POINT_BYE"), 0],
    ["w holds a zero-point bye", g("w", null, "ZERO_POINT_BYE"), 0],
    ["w's game not played", g("w", "x", "NOT_PLAYED"), 0],
    ["a forfeit win with no opponent seated proves nothing", g("w", null, "WHITE_WIN_FORFEIT"), 0],
  ])("%s → cutoff %s", (_label, row, expected) => {
    expect(cutoffOf(row)).toBe(expected);
  });
});

describe("unplayedCreditCutoffs — small events worked by hand", () => {
  it("ROUND_ROBIN of 5 (odd): W plays R1-R2, is absent in R3 and holds the R4 bye → cutoff 2; R4 bye credits nothing", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w", "a", "DRAW"), g("b", "c", "WHITE_WIN"), g("d", null, "BYE")] },
      { roundNumber: 2, scheduled: true, pairings: [g("a", "w", "WHITE_WIN"), g("c", "d", "DRAW"), g("b", null, "BYE")] },
      { roundNumber: 3, scheduled: true, pairings: [g("w", "b", "BLACK_WIN_FORFEIT"), g("a", "d", "DRAW"), g("c", null, "BYE")] },
      { roundNumber: 4, scheduled: true, pairings: [g("w", null, "BYE"), g("a", "b", "DRAW"), g("c", "d", "DRAW")] },
    ];
    const cut = unplayedCreditCutoffs(["w"], rounds);
    expect(cut.get("w")).toBe(2);
    expect(creditsUnplayed("BYE", 4, cut.get("w"))).toBe(false);
    // The opponent's forfeit win in R3 is untouched: b is active (no cutoff).
    expect(creditsUnplayed("BLACK_WIN_FORFEIT", 3, cut.get("b"))).toBe(true);
  });

  it("ROUND_ROBIN: a bye BEFORE the withdrawal stays (R1 bye, R2 game, then gone)", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w", null, "BYE")] },
      { roundNumber: 2, scheduled: true, pairings: [g("w", "a", "BLACK_WIN")] },
      { roundNumber: 3, scheduled: true, pairings: [g("a", "w", "WHITE_WIN_FORFEIT")] },
    ];
    const cut = unplayedCreditCutoffs(["w"], rounds).get("w");
    expect(cut).toBe(2);
    expect(creditsUnplayed("BYE", 1, cut)).toBe(true);
  });

  it("ROUND_ROBIN: a forfeit WIN in the last round W came to moves the cutoff there", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w", "a", "DRAW")] },
      { roundNumber: 2, scheduled: true, pairings: [g("b", "w", "BLACK_WIN_FORFEIT")] },
      { roundNumber: 3, scheduled: true, pairings: [g("w", null, "BYE")] },
    ];
    const cut = unplayedCreditCutoffs(["w"], rounds).get("w");
    expect(cut).toBe(2);
    expect(creditsUnplayed("BLACK_WIN_FORFEIT", 2, cut)).toBe(true);
    expect(creditsUnplayed("BYE", 3, cut)).toBe(false);
  });

  it("SWISS: a bye made by hand after the withdrawal still counts (paired one at a time)", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, pairings: [g("w", "a", "DRAW")] },
      { roundNumber: 2, pairings: [g("b", "w", "WHITE_WIN_FORFEIT")] },
      { roundNumber: 3, pairings: [g("w", null, "HALF_POINT_BYE")] },
    ];
    const cut = unplayedCreditCutoffs(["w"], rounds).get("w");
    expect(cut).toBe(3);
    expect(creditsUnplayed("HALF_POINT_BYE", 3, cut)).toBe(true);
  });

  it("a late entrant's missed-round byes before the first game stay when they later withdraw (schedule)", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w", null, "HALF_POINT_BYE")] },
      { roundNumber: 2, scheduled: true, pairings: [g("w", null, "HALF_POINT_BYE")] },
      { roundNumber: 3, scheduled: true, pairings: [g("w", "a", "DRAW")] },
      { roundNumber: 4, scheduled: true, pairings: [g("w", null, "BYE")] },
    ];
    const cut = unplayedCreditCutoffs(["w"], rounds).get("w");
    expect(cut).toBe(3);
    expect([1, 2, 4].map((r) => creditsUnplayed(r === 4 ? "BYE" : "HALF_POINT_BYE", r, cut))).toEqual([true, true, false]);
  });

  it("two withdrawn players meet after both withdrew (double forfeit): neither appeared", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w1", "a", "DRAW"), g("w2", "b", "DRAW")] },
      { roundNumber: 2, scheduled: true, pairings: [g("w1", "w2", "DOUBLE_FORFEIT")] },
    ];
    const cut = unplayedCreditCutoffs(["w1", "w2"], rounds);
    expect(cut.get("w1")).toBe(1);
    expect(cut.get("w2")).toBe(1);
  });

  it("withdrawal in round 1 of a single-round event: no game, a bye → cutoff 0, the bye is not credited", () => {
    const rounds: CreditRound[] = [{ roundNumber: 1, scheduled: true, pairings: [g("w", null, "BYE")] }];
    const cut = unplayedCreditCutoffs(["w"], rounds).get("w");
    expect(cut).toBe(0);
    expect(creditsUnplayed("BYE", 1, cut)).toBe(false);
  });
});

describe("creditCutoffsMatter — the player adapter", () => {
  it.each([
    ["a scheduled bye of the withdrawn player", [{ roundNumber: 1, scheduled: true, pairings: [g("w", null, "BYE")] }], true],
    ["a scheduled forfeit loss of the withdrawn player", [{ roundNumber: 1, scheduled: true, pairings: [g("w", "a", "BLACK_WIN_FORFEIT")] }], true],
    ["a scheduled forfeit where the withdrawn player is black", [{ roundNumber: 1, scheduled: true, pairings: [g("a", "w", "WHITE_WIN_FORFEIT")] }], true],
    ["a scheduled game played at the board", [{ roundNumber: 1, scheduled: true, pairings: [g("w", "a", "DRAW")] }], false],
    ["a scheduled NOT_PLAYED row (no points either way)", [{ roundNumber: 1, scheduled: true, pairings: [g("w", "a", "NOT_PLAYED")] }], false],
    ["a Swiss bye (paired on its own)", [{ roundNumber: 1, pairings: [g("w", null, "BYE")] }], false],
    ["an active player's scheduled bye", [{ roundNumber: 1, scheduled: true, pairings: [g("a", null, "BYE")] }], false],
  ] as [string, CreditRound[], boolean][])("%s → %s", (_label, rounds, expected) => {
    expect(creditCutoffsMatter(new Set(["w"]), rounds)).toBe(expected);
  });
});
