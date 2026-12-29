/**
 * Arbiter's view of the smaller pairing helpers: colour allocation of the
 * subgroup pass (FIDE C.04 absolute colour criteria: colour difference within
 * ±2, never three times the same colour in a row, only played games count),
 * acceleration virtual points, rematch warnings, the colour swap, unrated
 * policy, the rating snapshot, the round-1 rating preflight, which types read
 * announced byes, which order checks apply, result labels and the score map
 * that releases Vereinsschutz.
 */
import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  applySubgroupPreference,
  computeAccelerationVirtualPoints,
  orientPair,
  type PriorRound,
} from "../subgroup-preference";
import {
  buildOpponentHistory,
  deserializeOpponentHistory,
  findRematches,
  serializeOpponentHistory,
} from "../rematch-check";
import { mirrorResultForColorSwap, roundIsFullyResulted } from "../color-swap";
import { applyUnratedPolicy, isUnratedPolicyConfigured } from "../unrated";
import { effectiveRating, resolveStartRating, syncAtStartOnUpdate } from "../rating-snapshot";
import { validatePairingInput } from "../preflight-validation";
import { exclusionsRoundStarted, exclusionsTakeEffect } from "../exclusions-policy";
import { getSortCheckScope, hasStartingOrderViolation } from "../sort-check-scope";
import { getResultLabel, RESULT_DISPLAY, RESULT_OPTIONS } from "../result-display";
import { playerScoresFromRounds } from "../player-scores-from-rounds";
import { scoresBeforeKind } from "../scores-before";
import { getPairingEngine } from "../engine";
import { BbpPairingsEngine } from "../bbp-engine";
import { JaVaFoEngine } from "../javafo-engine";

type Col = "W" | "B";
const state = (history: Col[]) => ({
  diff: history.filter((c) => c === "W").length - history.filter((c) => c === "B").length,
  history,
});

describe("orientPair — C.04 colour rules for a re-matched pair", () => {
  it("WW last two: must get black (absolute)", () => {
    const s = new Map([["x", state(["B", "W", "W"])], ["y", state([])]]);
    expect(orientPair("x", "y", s)).toEqual({ white: "y", black: "x" });
  });

  it("colour difference +2 (WBWW…): cannot get white", () => {
    const s = new Map([["x", state(["W", "W", "B", "W"])], ["y", state(["W"])]]);
    expect(orientPair("x", "y", s)).toEqual({ white: "y", black: "x" });
  });

  it("both need white absolutely (both BB): no legal orientation", () => {
    const s = new Map([["x", state(["B", "B"])], ["y", state(["W", "B", "B"])]]);
    expect(orientPair("x", "y", s)).toBeNull();
  });

  it("an absolute preference (BB last two) beats a mild one, whoever is passed first", () => {
    // x: W B B → last two B, absolute white. y: B W → diff 0, mild black.
    const s = new Map([["y", state(["B", "W"])], ["x", state(["W", "B", "B"])]]);
    // x has an absolute preference (last two B) → white for x
    expect(orientPair("y", "x", s)).toEqual({ white: "x", black: "y" });
  });

  it("strong vs mild: the strong preference (diff −1) is honoured", () => {
    const s = new Map([["x", state(["B"])], ["y", state(["W", "B"])]]);
    // x diff −1 → strong W; y diff 0 last B → mild W. x wins.
    expect(orientPair("y", "x", s)).toEqual({ white: "x", black: "y" });
  });

  it("equal preferences: the first player passed is satisfied", () => {
    const s = new Map([["x", state(["B"])], ["y", state(["B"])]]);
    expect(orientPair("x", "y", s)).toEqual({ white: "x", black: "y" });
    expect(orientPair("y", "x", s)).toEqual({ white: "y", black: "x" });
  });

  it("one with a preference, one without history: the preference decides", () => {
    const s = new Map([["x", state(["W"])]]);
    expect(orientPair("x", "fresh", s)).toEqual({ white: "fresh", black: "x" });
  });
});

describe("applySubgroupPreference — soft re-matching inside a tied score group", () => {
  const played = (w: string, b: string, result: GameResult = "DRAW") => ({
    whitePlayerId: w,
    blackPlayerId: b,
    result,
  });

  it("4 tied players, two subgroups crossed: re-matched into same-subgroup pairs", () => {
    const out = applySubgroupPreference({
      pairings: [
        { white: "a1", black: "b1" },
        { white: "a2", black: "b2" },
      ],
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 1], ["a2", 1], ["b1", 1], ["b2", 1]]),
      priorRounds: [],
    });
    expect(out.swapsApplied).toBe(1);
    expect(out.sameSubgroupPairs).toBe(2);
    const pairs = out.pairings.map((p) => [p.white, p.black].sort().join("-")).sort();
    expect(pairs).toEqual(["a1-a2", "b1-b2"]);
  });

  it("no swap into a rematch: a1 and a2 already met", () => {
    const prior: PriorRound[] = [{ roundNumber: 1, pairings: [played("a1", "a2"), played("b1", "b2")] }];
    const out = applySubgroupPreference({
      pairings: [
        { white: "a1", black: "b1" },
        { white: "a2", black: "b2" },
      ],
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 0.5], ["a2", 0.5], ["b1", 0.5], ["b2", 0.5]]),
      priorRounds: prior,
    });
    expect(out.swapsApplied).toBe(0);
  });

  it("pairings across score groups (an engine float) are never touched", () => {
    const pairings = [
      { white: "a1", black: "b1" },
      { white: "a2", black: "b2" },
    ];
    const out = applySubgroupPreference({
      pairings,
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 2], ["b1", 1], ["a2", 1], ["b2", 1]]),
      priorRounds: [],
    });
    expect(out.pairings).toEqual(pairings);
  });

  it("no swap when it would give a player the same colour three times in a row", () => {
    // a1 and a2 both had white twice in a row: they cannot play each other.
    const prior: PriorRound[] = [
      { roundNumber: 1, pairings: [played("a1", "x1"), played("a2", "x2")] },
      { roundNumber: 2, pairings: [played("a1", "x3"), played("a2", "x4")] },
    ];
    const out = applySubgroupPreference({
      pairings: [
        { white: "b1", black: "a1" },
        { white: "b2", black: "a2" },
      ],
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 1], ["a2", 1], ["b1", 1], ["b2", 1]]),
      priorRounds: prior,
    });
    expect(out.swapsApplied).toBe(0);
  });

  it("forfeited games do not count as colour history (WW by forfeit does not block)", () => {
    const prior: PriorRound[] = [
      { roundNumber: 1, pairings: [played("a1", "x1", "WHITE_WIN_FORFEIT"), played("a2", "x2", "WHITE_WIN_FORFEIT")] },
      { roundNumber: 2, pairings: [played("a1", "x3", "WHITE_WIN_FORFEIT"), played("a2", "x4", "WHITE_WIN_FORFEIT")] },
    ];
    const out = applySubgroupPreference({
      pairings: [
        { white: "b1", black: "a1" },
        { white: "b2", black: "a2" },
      ],
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 2], ["a2", 2], ["b1", 2], ["b2", 2]]),
      priorRounds: prior,
    });
    expect(out.swapsApplied).toBe(1);
  });

  it("forbidden pairs are respected by the swap", () => {
    const out = applySubgroupPreference({
      pairings: [
        { white: "a1", black: "b1" },
        { white: "a2", black: "b2" },
      ],
      subgroupByPlayer: new Map([["a1", "A"], ["a2", "A"], ["b1", "B"], ["b2", "B"]]),
      scoreByPlayer: new Map([["a1", 0], ["a2", 0], ["b1", 0], ["b2", 0]]),
      priorRounds: [],
      forbiddenPairs: [["a2", "a1"]],
    });
    expect(out.swapsApplied).toBe(0);
  });

  it("fewer than two players with a subgroup: nothing to do", () => {
    const pairings = [{ white: "a", black: "b" }];
    const out = applySubgroupPreference({
      pairings,
      subgroupByPlayer: new Map([["a", "A"]]),
      scoreByPlayer: new Map([["a", 0], ["b", 0]]),
      priorRounds: [],
    });
    expect(out).toEqual({ pairings, swapsApplied: 0, sameSubgroupPairs: 0, ungroupedPairs: 0 });
  });
});

describe("computeAccelerationVirtualPoints — mirrors the TRF 250 line", () => {
  const ps = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}` }));

  it("BAKU 9 rounds, 6 players: GA = 2 × ceil(6/4) = 4; +0.5 in round 5, nothing in round 6", () => {
    expect([...computeAccelerationVirtualPoints("BAKU", 9, 5, ps(6))]).toEqual([
      ["p1", 0.5],
      ["p2", 0.5],
      ["p3", 0.5],
      ["p4", 0.5],
    ]);
    expect([...computeAccelerationVirtualPoints("BAKU", 9, 1, ps(6))].map(([, v]) => v)).toEqual([1, 1, 1, 1]);
    expect(computeAccelerationVirtualPoints("BAKU", 9, 6, ps(6)).size).toBe(0);
  });

  it("odd field of 7: top half is 3 players", () => {
    expect(computeAccelerationVirtualPoints("STANDARD", 7, 1, ps(7)).size).toBe(3);
  });

  it("a single player gets nothing (no top half)", () => {
    expect(computeAccelerationVirtualPoints("BAKU", 5, 1, ps(1)).size).toBe(0);
  });
});

describe("rematch warnings for manual pairing", () => {
  const history = buildOpponentHistory([
    { roundNumber: 3, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
    { roundNumber: 1, pairings: [{ whitePlayerId: "b", blackPlayerId: "a" }, { whitePlayerId: "c", blackPlayerId: null }] },
  ]);

  it("a pair that met twice lists both rounds in ascending order, whatever the colours", () => {
    expect(findRematches([{ whitePlayerId: "a", blackPlayerId: "b" }], history)).toEqual([
      { whiteId: "a", blackId: "b", rounds: [1, 3] },
    ]);
  });

  it("a bye is not an opponent and never a rematch", () => {
    expect(history.has("c")).toBe(false);
    expect(findRematches([{ whitePlayerId: "c", blackPlayerId: null }], history)).toEqual([]);
  });

  it("a fresh pair gives no warning", () => {
    expect(findRematches([{ whitePlayerId: "a", blackPlayerId: "c" }], history)).toEqual([]);
  });

  it("the history survives the trip over the API (serialize → deserialize)", () => {
    const back = deserializeOpponentHistory(JSON.parse(JSON.stringify(serializeOpponentHistory(history))));
    expect(findRematches([{ whitePlayerId: "b", blackPlayerId: "a" }], back)).toEqual([
      { whiteId: "b", blackId: "a", rounds: [1, 3] },
    ]);
  });

  it("an empty-string black id (legacy bye encoding) is no opponent", () => {
    const h = buildOpponentHistory([{ roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "" }] }]);
    expect(h.size).toBe(0);
  });
});

describe("colour swap", () => {
  it.each<[GameResult, GameResult]>([
    ["WHITE_WIN", "BLACK_WIN"],
    ["BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT"],
    ["DRAW", "DRAW"],
    ["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"],
    ["NOT_PLAYED", "NOT_PLAYED"],
  ])("%s becomes %s so the point stays with the same player", (r, expected) => {
    expect(mirrorResultForColorSwap(r)).toBe(expected);
  });

  it("swapping twice restores every result", () => {
    for (const r of Object.keys(RESULT_DISPLAY) as GameResult[]) {
      expect(mirrorResultForColorSwap(mirrorResultForColorSwap(r))).toBe(r);
    }
  });

  it("a round with only byes and results is fully resulted; one open game is not", () => {
    expect(roundIsFullyResulted([{ result: "BYE" }, { result: "DRAW" }, { result: "ZERO_POINT_BYE" }])).toBe(true);
    expect(roundIsFullyResulted([{ result: "DRAW" }, { result: "NOT_PLAYED" }])).toBe(false);
  });

  it("an empty round counts as fully resulted (nothing open)", () => {
    expect(roundIsFullyResulted([])).toBe(true);
  });
});

describe("unrated policy and rating snapshot", () => {
  it.each([
    [0, { unratedHandling: "BLANKET_DEFAULT" as const, unratedDefaultRating: 1200 }, 1200],
    [0, { unratedHandling: "BLANKET_DEFAULT" as const, unratedDefaultRating: 0 }, 0],
    [0, { unratedHandling: "BLANKET_DEFAULT" as const, unratedDefaultRating: null }, 0],
    [0, { unratedHandling: "ESTIMATE_REQUIRED" as const, unratedDefaultRating: 1200 }, 0],
    [1500, { unratedHandling: "BLANKET_DEFAULT" as const, unratedDefaultRating: 1200 }, 1500],
    [0, null, 0],
  ])("rating %i under %j → %i", (rating, policy, expected) => {
    expect(applyUnratedPolicy(rating, policy)).toBe(expected);
  });

  it("BLANKET_DEFAULT without a default is a configuration error; the other policies are fine", () => {
    expect(isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null })).toBe(false);
    expect(isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: -5 })).toBe(false);
    expect(isUnratedPolicyConfigured({ unratedHandling: "SORT_TO_END", unratedDefaultRating: null })).toBe(true);
    expect(isUnratedPolicyConfigured(undefined)).toBe(true);
  });

  it("start rating 0 or null falls back to the live rating", () => {
    expect(resolveStartRating(null, 1700)).toBe(1700);
    expect(resolveStartRating(0, 1700)).toBe(1700);
    expect(resolveStartRating(1650, 1700)).toBe(1650);
  });

  it("DWZ and Elo snapshots are resolved independently", () => {
    const p = { ratingNational: 1500, ratingInternational: 1900, ratingNationalAtStart: 0, ratingInternationalAtStart: 1800 };
    expect(effectiveRating(p, "NATIONAL_RATING")).toBe(1500);
    expect(effectiveRating(p, "INTERNATIONAL_RATING")).toBe(1800);
    expect(effectiveRating(p, "RATING_MAX")).toBe(1800);
  });

  it("a later rating update initialises an unset snapshot once, never overwrites a frozen one", () => {
    expect(
      syncAtStartOnUpdate({ ratingNationalAtStart: null, ratingInternationalAtStart: 2000 }, { ratingNational: 1450, ratingInternational: 2100 }),
    ).toEqual({ ratingNationalAtStart: 1450 });
    expect(
      syncAtStartOnUpdate({ ratingNationalAtStart: 0, ratingInternationalAtStart: 0 }, { ratingNational: 0, ratingInternational: 0 }),
    ).toEqual({});
  });
});

describe("round-1 rating preflight", () => {
  const raw = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `Spieler ${i}` }));
  const pp = (ratings: number[]) => ratings.map((r, i) => ({ id: `p${i}`, rating: r }));

  it("everybody rated → no error", () => {
    expect(validatePairingInput(pp([1500, 1400]), "NATIONAL_RATING", raw)).toBeNull();
  });

  it("7 unrated players under ESTIMATE_REQUIRED: 5 names listed, 2 more counted", () => {
    const err = validatePairingInput(pp([1500, 0, 0, 0, 0, 0, 0, 0]), "NATIONAL_RATING", raw);
    expect(err).toEqual({
      code: "NO_RATING_FOR_DISPLAY",
      count: 7,
      sortingDisplay: "NATIONAL_RATING",
      affectedNames: ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5"],
      remainingCount: 2,
    });
  });

  it("a negative rating counts as unrated", () => {
    expect(validatePairingInput(pp([-1]), "NATIONAL_RATING", raw)?.count).toBe(1);
  });

  it("SORT_TO_END accepts unrated players", () => {
    expect(
      validatePairingInput(pp([0, 0]), "NATIONAL_RATING", raw, { unratedHandling: "SORT_TO_END", unratedDefaultRating: null }),
    ).toBeNull();
  });

  it("BLANKET_DEFAULT without a default blocks with its own code", () => {
    expect(
      validatePairingInput(pp([0]), "NATIONAL_RATING", raw, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null })?.code,
    ).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
  });

  it("a player missing from the name list is reported by id", () => {
    expect(validatePairingInput([{ id: "ghost", rating: 0 }], "NATIONAL_RATING", raw)?.affectedNames).toEqual(["ghost"]);
  });
});

describe("announced byes (exclusions) — where they are read", () => {
  it.each([
    ["SWISS", null, true],
    ["ROUND_ROBIN", "manual", true],
    ["ROUND_ROBIN", "standard", false],
    ["ROUND_ROBIN", null, false],
    ["WAM", null, false],
    ["KNOCKOUT", null, false],
    ["SWISS_TEAM", null, false],
    ["RR_TEAM", "manual", false],
    ["KNOCKOUT_TEAM", null, false],
  ])("%s (rr mode %s) → %s", (type, mode, expected) => {
    expect(exclusionsTakeEffect(type as never, mode)).toBe(expected);
  });

  it.each([
    ["PENDING", false],
    ["PAIRED", false],
    ["IN_PROGRESS", true],
    ["COMPLETED", true],
  ])("a round in status %s is started: %s", (status, expected) => {
    expect(exclusionsRoundStarted(status)).toBe(expected);
  });
});

describe("which pre-round-1 order checks apply", () => {
  it.each([
    ["SWISS", {}, { order: true, boardOrder: false, fideRelevant: true }],
    ["SWISS_TEAM", {}, { order: true, boardOrder: true, fideRelevant: true }],
    ["WAM", {}, { order: true, boardOrder: false, fideRelevant: false }],
    ["KNOCKOUT", {}, { order: false, boardOrder: false, fideRelevant: false }],
    ["KNOCKOUT_TEAM", {}, { order: false, boardOrder: true, fideRelevant: false }],
    ["ROUND_ROBIN", { rrMode: "manual" }, { order: false, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrMode: "scheveningen", rrSortOrder: "rating" }, { order: true, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrMode: "scheveningen", rrSortOrder: "rating", grouped: true }, { order: false, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", { rrSortOrder: "random" }, { order: false, boardOrder: false, fideRelevant: false }],
    ["ROUND_ROBIN", {}, { order: true, boardOrder: false, fideRelevant: false }],
    ["RR_TEAM", { rrMode: "manual" }, { order: false, boardOrder: true, fideRelevant: false }],
    ["RR_TEAM", { rrSortOrder: "rank" }, { order: true, boardOrder: true, fideRelevant: false }],
    ["UNKNOWN", {}, { order: false, boardOrder: false, fideRelevant: false }],
  ])("%s %j", (type, settings, expected) => {
    expect(getSortCheckScope(type, settings)).toEqual(expected);
  });

  it("only player / team order violations count as starting-order violations", () => {
    expect(hasStartingOrderViolation({ players: true })).toBe(true);
    expect(hasStartingOrderViolation({ teamOrder: true })).toBe(true);
    expect(hasStartingOrderViolation({})).toBe(false);
  });
});

describe("result labels and options", () => {
  it("every stored result has a label; unknown and empty values degrade gracefully", () => {
    expect(getResultLabel("DOUBLE_FORFEIT")).toBe("0 - 0 ff");
    expect(getResultLabel(null)).toBe("—");
    expect(getResultLabel("")).toBe("—");
    expect(getResultLabel("WEIRD")).toBe("WEIRD");
  });

  it("the result menu offers every game result but no bye (byes are not entered by hand)", () => {
    const values = RESULT_OPTIONS.map((o) => o.value);
    expect(values).not.toContain("BYE");
    expect(values).not.toContain("HALF_POINT_BYE");
    expect(values).not.toContain("ZERO_POINT_BYE");
    expect(values).toHaveLength(8);
  });
});

describe("playerScoresFromRounds — the scores that release Vereinsschutz", () => {
  it("adds up wins, draws, byes and forfeits; a double forfeit gives nobody a point", () => {
    const s = playerScoresFromRounds([
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
          { whitePlayerId: "c", blackPlayerId: "d", result: "DOUBLE_FORFEIT" },
          { whitePlayerId: "e", blackPlayerId: null, result: "BYE" },
        ],
      },
      {
        pairings: [
          { whitePlayerId: "b", blackPlayerId: "c", result: "BLACK_WIN_FORFEIT" },
          { whitePlayerId: "d", blackPlayerId: "a", result: "DRAW" },
          { whitePlayerId: "e", blackPlayerId: null, result: "HALF_POINT_BYE" },
        ],
      },
    ]);
    expect(Object.fromEntries(s)).toEqual({ a: 1.5, b: 0, c: 1, d: 0.5, e: 1.5 });
  });

  it("a player never seen in a pairing is absent (not 0)", () => {
    expect(playerScoresFromRounds([]).size).toBe(0);
  });
});

describe("scores before a round and the engine factory", () => {
  it.each([
    ["SWISS", "individual"],
    ["ROUND_ROBIN", "individual"],
    ["WAM", "individual"],
    ["SWISS_TEAM", "team"],
    ["RR_TEAM", "team"],
    ["KNOCKOUT", null],
    ["KNOCKOUT_TEAM", null],
    ["PLACEMENT_BRACKET", null],
  ])("%s → %s", (system, expected) => {
    expect(scoresBeforeKind(system as never)).toBe(expected);
  });

  it("JAVAFO selects JaVaFo; bbpPairings is the default for anything else", () => {
    expect(getPairingEngine("JAVAFO")).toBeInstanceOf(JaVaFoEngine);
    expect(getPairingEngine("BBP_PAIRINGS")).toBeInstanceOf(BbpPairingsEngine);
    expect(getPairingEngine()).toBeInstanceOf(BbpPairingsEngine);
  });
});
