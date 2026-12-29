/**
 * Arbiter cases: which round controls the pairing views offer (edit, swap
 * colours, regenerate, pair the rest, exclusions, delete, next round), for
 * all seven tournament types, and the client-side bookkeeping around refused
 * generations and knockout result entry. Rules from round-logic.ts doc
 * comments and docs/plans/arbiter-flexibility.md.
 */
import { describe, expect, it } from "vitest";
import {
  beginKoResultEntry,
  chess960BannerSp,
  classifyGenerationRefusal,
  computeRoundGates,
  deletedWholeSchedule,
  deletesWholeSchedule,
  isConcurrentChangeRefusal,
  isRrAuto,
  keepListedRounds,
  offersUnratedLottery,
  readinessKey,
  rollbackKnockoutResult,
  roundSystemLabels,
  settleKoResultEntry,
  unlistedRoundNumbers,
  unratedWarningFromResponse,
  unratedWarningFromWorkaround,
  withRoundStatus,
  type KoResultLedger,
} from "../round-logic";
import type { RoundSummary } from "../pairing-types";

const TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

const summary = (n: number, status: string, pairingSystem?: string): RoundSummary => ({
  id: `r${n}`,
  roundNumber: n,
  status,
  ...(pairingSystem ? { pairingSystem } : {}),
});

function gates(over: Partial<Parameters<typeof computeRoundGates>[0]> & { status?: string; results?: string[] } = {}) {
  const { status = "PAIRED", results = ["NOT_PLAYED"], ...rest } = over;
  const rounds = rest.rounds ?? [summary(1, "COMPLETED"), summary(2, status)];
  return computeRoundGates({
    tournamentType: "SWISS",
    rrMode: "standard",
    rounds,
    roundData: { roundNumber: rounds.length ? rounds[rounds.length - 1].roundNumber : 1, status, pairings: results.map((result) => ({ result })) },
    readOnly: false,
    canReopenRound: true,
    totalRounds: 7,
    ...rest,
  });
}

describe("computeRoundGates — editing and colour swap", () => {
  it.each([
    ["PAIRED", true],
    ["IN_PROGRESS", true],
    ["COMPLETED", false],
    ["PENDING", false],
  ])("a %s round: editor %s", (status, canEdit) => {
    expect(gates({ status }).canEdit).toBe(canEdit);
  });

  it("swap colours needs the reopen permission tier (OPERATIONS collaborators get none)", () => {
    expect(gates({ canReopenRound: false }).canSwapColors).toBe(false);
  });

  it("a read-only viewer (foreign arbiter) never swaps colours", () => {
    expect(gates({ readOnly: true }).canSwapColors).toBe(false);
  });

  // D4 Q5: the round's own system decides, as on the server.
  it("a knockout round of a Swiss pipeline (round stamped KNOCKOUT) offers no colour swap; its Swiss rounds do", () => {
    const rounds = [summary(1, "COMPLETED", "SWISS"), summary(2, "PAIRED", "KNOCKOUT")];
    expect(gates({ rounds }).canSwapColors).toBe(false);
    const swissShown = [summary(1, "COMPLETED", "SWISS"), summary(2, "PAIRED", "SWISS")];
    expect(gates({ rounds: swissShown }).canSwapColors).toBe(true);
  });

  it("a reopened round (IN_PROGRESS) can have its colours corrected; a COMPLETED one must be reopened first", () => {
    expect(gates({ status: "IN_PROGRESS" }).canSwapColors).toBe(true);
    expect(gates({ status: "COMPLETED" }).canSwapColors).toBe(false);
  });

  it("every game resulted (byes count): the swap re-locks the round to COMPLETED", () => {
    expect(gates({ status: "IN_PROGRESS", results: ["WHITE_WIN", "BYE", "DOUBLE_FORFEIT"] }).colorSwapWouldRelock).toBe(true);
  });

  it("one game still open: no re-lock", () => {
    expect(gates({ status: "IN_PROGRESS", results: ["WHITE_WIN", "NOT_PLAYED"] }).colorSwapWouldRelock).toBe(false);
  });

  it("an already COMPLETED round is never 're-locked'", () => {
    expect(gates({ status: "COMPLETED", results: ["DRAW"] }).colorSwapWouldRelock).toBe(false);
  });

  it("no round on show: nothing offered", () => {
    const g = computeRoundGates({
      tournamentType: "SWISS",
      rrMode: "standard",
      rounds: [],
      roundData: null,
      readOnly: false,
      canReopenRound: true,
      totalRounds: 5,
    });
    expect([g.canEdit, g.canSwapColors, g.colorSwapWouldRelock, g.canRegenerate, g.canManageExclusions]).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(g.canGenerateNext).toBe(true);
  });
});

describe("computeRoundGates — regenerate / pair the rest per type", () => {
  it.each<[string, string, boolean, boolean]>([
    ["SWISS", "standard", true, true],
    ["ROUND_ROBIN", "standard", false, false],
    ["ROUND_ROBIN", "manual", true, false],
    ["WAM", "standard", false, false],
    ["KNOCKOUT", "standard", true, false],
    ["SWISS_TEAM", "standard", true, false],
    ["RR_TEAM", "standard", true, false],
    ["KNOCKOUT_TEAM", "standard", true, false],
  ])("%s (%s): regenerate %s, pair the rest %s", (type, rrMode, regen, rest) => {
    const g = gates({ tournamentType: type, rrMode });
    expect(g.canRegenerate).toBe(regen);
    expect(g.canPairRemaining).toBe(rest);
  });

  it("regenerate only on a PAIRED round (not once a result is in)", () => {
    expect(gates({ status: "IN_PROGRESS" }).canRegenerate).toBe(false);
    expect(gates({ status: "IN_PROGRESS" }).canPairRemaining).toBe(false);
  });
});

describe("computeRoundGates — exclusions (announced byes)", () => {
  it.each(TYPES)("%s: exclusions only where the server reads them", (type) => {
    expect(gates({ tournamentType: type }).canManageExclusions).toBe(type === "SWISS");
  });

  it("a manual round robin reads exclusions (regenerate runs the engine)", () => {
    expect(gates({ tournamentType: "ROUND_ROBIN", rrMode: "manual" }).canManageExclusions).toBe(true);
  });

  it("the system that paired the round wins: a Swiss round of a tournament converted to knockout", () => {
    expect(
      gates({ tournamentType: "KNOCKOUT", rounds: [summary(1, "COMPLETED", "SWISS"), summary(2, "PAIRED", "SWISS")] })
        .canManageExclusions,
    ).toBe(true);
  });

  it("a knockout round after Swiss rounds: no exclusions", () => {
    expect(
      gates({ tournamentType: "SWISS", rounds: [summary(1, "COMPLETED", "SWISS"), summary(2, "PAIRED", "KNOCKOUT")] })
        .canManageExclusions,
    ).toBe(false);
  });

  it("once the round has a result: no exclusions any more", () => {
    expect(gates({ status: "IN_PROGRESS" }).canManageExclusions).toBe(false);
  });
});

describe("computeRoundGates — delete and next round", () => {
  it("only the latest round can be deleted, and not once COMPLETED", () => {
    const rounds = [summary(1, "COMPLETED"), summary(2, "PAIRED")];
    const earlier = computeRoundGates({
      tournamentType: "SWISS",
      rrMode: "standard",
      rounds,
      roundData: { roundNumber: 1, status: "COMPLETED", pairings: [] },
      readOnly: false,
      canReopenRound: true,
      totalRounds: 5,
    });
    expect(earlier.canDelete).toBeFalsy();
    expect(gates({ status: "PAIRED" }).canDelete).toBe(true);
    expect(gates({ status: "COMPLETED" }).canDelete).toBe(false);
  });

  it("Swiss: next round only after the latest is COMPLETED", () => {
    expect(gates({ status: "IN_PROGRESS" }).canGenerateNext).toBe(false);
    expect(gates({ status: "COMPLETED" }).canGenerateNext).toBe(true);
  });

  it("Swiss: the last planned round done — no round 8 of 7", () => {
    const rounds = Array.from({ length: 7 }, (_, i) => summary(i + 1, "COMPLETED"));
    expect(gates({ rounds, status: "COMPLETED" }).canGenerateNext).toBe(false);
  });

  it("a stage's own round budget wins over the tournament's", () => {
    const rounds = [summary(1, "COMPLETED"), summary(2, "COMPLETED")];
    expect(gates({ rounds, status: "COMPLETED", totalRounds: 9, stageRoundBudget: 2 }).canGenerateNext).toBe(false);
    expect(gates({ rounds, status: "COMPLETED", totalRounds: 2, stageRoundBudget: 5 }).canGenerateNext).toBe(true);
  });

  it.each(["ROUND_ROBIN", "WAM"])("%s (automatic): the whole schedule at once — only while there are no rounds", (type) => {
    expect(gates({ tournamentType: type, rounds: [] }).canGenerateNext).toBe(true);
    expect(gates({ tournamentType: type, status: "COMPLETED" }).canGenerateNext).toBe(false);
  });

  it("manual round robin: the next round any time below the budget, even with the last one open", () => {
    expect(gates({ tournamentType: "ROUND_ROBIN", rrMode: "manual", status: "PAIRED" }).canGenerateNext).toBe(true);
    const full = Array.from({ length: 7 }, (_, i) => summary(i + 1, "COMPLETED"));
    expect(gates({ tournamentType: "ROUND_ROBIN", rrMode: "manual", rounds: full, status: "COMPLETED" }).canGenerateNext).toBe(false);
  });

  // D4 Q7: `rrMode` only means something for a round-robin system.
  it.each(["SWISS", "WAM", "KNOCKOUT", "SWISS_TEAM", "KNOCKOUT_TEAM"])(
    "%s with a stale rrMode \"manual\": waits for its open round like without it",
    (type) => {
      expect(gates({ tournamentType: type, rrMode: "manual", status: "PAIRED" }).canGenerateNext).toBe(false);
    },
  );

  it("RR_TEAM in manual mode: the next round any time below the budget", () => {
    expect(gates({ tournamentType: "RR_TEAM", rrMode: "manual", status: "PAIRED" }).canGenerateNext).toBe(true);
  });

  it("a single-round tournament: after round 1 no more", () => {
    expect(gates({ rounds: [summary(1, "COMPLETED")], status: "COMPLETED", totalRounds: 1 }).canGenerateNext).toBe(false);
  });

  it.each(["KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s: next round after a COMPLETED one within the budget", (type) => {
    expect(gates({ tournamentType: type, status: "COMPLETED" }).canGenerateNext).toBe(true);
    expect(gates({ tournamentType: type, status: "PAIRED" }).canGenerateNext).toBe(false);
  });
});

describe("schedule deletion", () => {
  it("isRrAuto: individual round robin not in manual mode only", () => {
    expect(isRrAuto("ROUND_ROBIN", "standard")).toBe(true);
    expect(isRrAuto("ROUND_ROBIN", "scheveningen")).toBe(true);
    expect(isRrAuto("ROUND_ROBIN", "manual")).toBe(false);
    expect(isRrAuto("RR_TEAM", "standard")).toBe(false);
    expect(isRrAuto("SWISS", "standard")).toBe(false);
  });

  it("an automatic round robin's schedule round deletes the whole schedule", () => {
    expect(deletesWholeSchedule(true, { pairings: [{ isManual: false }, { isManual: true }] })).toBe(true);
  });
  it("a round made by hand after the schedule (every row manual) is deleted alone", () => {
    expect(deletesWholeSchedule(true, { pairings: [{ isManual: true }, { isManual: true }] })).toBe(false);
  });
  it("an empty round is deleted alone", () => {
    expect(deletesWholeSchedule(true, { pairings: [] })).toBe(false);
  });
  it("rows without the isManual flag count as schedule rows", () => {
    expect(deletesWholeSchedule(true, { pairings: [{}] })).toBe(true);
  });
  it("never outside an automatic round robin", () => {
    expect(deletesWholeSchedule(false, { pairings: [{ isManual: false }] })).toBe(false);
  });
  it("the server's scope wins over the view's own rule", () => {
    expect(deletedWholeSchedule("package", false)).toBe(true);
    expect(deletedWholeSchedule("single", true)).toBe(false);
    expect(deletedWholeSchedule(undefined, true)).toBe(true);
  });
});

describe("refused generations", () => {
  const lotteryBlock = {
    code: "NO_RATING_FOR_DISPLAY",
    block: { code: "NO_RATING_FOR_DISPLAY", reason: "r", consequence: null, overridable: false, ack: null, workarounds: [{ id: "drawUnratedLottery", kind: "action", label: "x" }] },
  };

  it("the 409 with the draw among its ways out offers the lottery", () => {
    expect(offersUnratedLottery(409, lotteryBlock)).toBe(true);
  });
  it("under FIDE mode the 409 has no draw: no lottery (the block dialog explains)", () => {
    const fide: { code: string } = { ...lotteryBlock, block: { ...lotteryBlock.block, workarounds: [] } } as { code: string };
    expect(offersUnratedLottery(409, fide)).toBe(false);
  });
  it("an older server's plain 400 offers the lottery", () => {
    expect(offersUnratedLottery(400, { code: "NO_RATING_FOR_DISPLAY" })).toBe(true);
  });
  it("another code or status: no lottery", () => {
    expect(offersUnratedLottery(400, { code: "OTHER" })).toBe(false);
    expect(offersUnratedLottery(500, { code: "NO_RATING_FOR_DISPLAY" })).toBe(false);
  });

  it("sort warning first", () => {
    expect(classifyGenerationRefusal(409, { code: "PARTICIPANTS_NOT_SORTED" }, { lotteryOffered: true, pairManually: true })).toEqual({
      kind: "sortWarning",
    });
  });
  it("the lottery when offered, else the block dialog", () => {
    expect(classifyGenerationRefusal(409, lotteryBlock, { lotteryOffered: true, pairManually: true }).kind).toBe("unratedLottery");
    expect(classifyGenerationRefusal(409, lotteryBlock, { lotteryOffered: false, pairManually: true }).kind).toBe("blocked");
  });
  it("an engine failure (400) offers pairing by hand where the view can", () => {
    expect(classifyGenerationRefusal(400, { code: "ENGINE_FAILED" }, { lotteryOffered: false, pairManually: true })).toEqual({
      kind: "error",
      offerPairManually: true,
    });
    expect(classifyGenerationRefusal(400, {}, { lotteryOffered: false, pairManually: false })).toEqual({
      kind: "error",
      offerPairManually: false,
    });
  });
  it.each(["PARTICIPANTS_CHANGED_DURING_GENERATION", "ROUNDS_CHANGED_DURING_GENERATION", "TOURNAMENT_TYPE_CHANGED", "ENTRANTS_CHANGED_DURING_GENERATION"])(
    "a concurrent change (%s, 409 without a block) offers no pairing by hand",
    (code) => {
      expect(isConcurrentChangeRefusal(409, code)).toBe(true);
      expect(classifyGenerationRefusal(409, { code }, { lotteryOffered: false, pairManually: true })).toEqual({
        kind: "error",
        offerPairManually: false,
      });
    },
  );
  it("the same code with another status is not a concurrent change", () => {
    expect(isConcurrentChangeRefusal(400, "TOURNAMENT_TYPE_CHANGED")).toBe(false);
  });

  it("the lottery prompt from a body: defaults for missing fields", () => {
    expect(unratedWarningFromResponse({})).toEqual({ count: 0, affectedNames: [], details: undefined });
    expect(unratedWarningFromResponse({ count: 3, affectedNames: ["Ö"], details: ["d"] })).toEqual({
      count: 3,
      affectedNames: ["Ö"],
      details: ["d"],
    });
  });
  it("the lottery prompt from a workaround: typed params only, an empty detail dropped", () => {
    expect(unratedWarningFromWorkaround({ params: { count: 2, details: "x" } })).toEqual({ count: 2, affectedNames: [], details: ["x"] });
    expect(unratedWarningFromWorkaround({ params: { count: "2", details: "" } })).toEqual({ count: 0, affectedNames: [] });
    expect(unratedWarningFromWorkaround({})).toEqual({ count: 0, affectedNames: [] });
  });
});

describe("round list bookkeeping", () => {
  it("readinessKey changes when a status changes or a round appears", () => {
    const a = readinessKey([summary(1, "COMPLETED"), summary(2, "PAIRED")]);
    expect(a).toBe("1:COMPLETED,2:PAIRED");
    expect(readinessKey([summary(1, "COMPLETED"), summary(2, "IN_PROGRESS")])).not.toBe(a);
    expect(readinessKey([])).toBe("");
  });

  it("a deleted round's cache entries are dropped; a round number that comes back is a new round", () => {
    expect(unlistedRoundNumbers([1, 2, 3], [summary(1, "COMPLETED")])).toEqual([2, 3]);
    const cache = { 1: "a", 2: "b" };
    expect(keepListedRounds(cache, [summary(1, "COMPLETED")])).toEqual({ 1: "a" });
    expect(keepListedRounds(cache, [summary(1, "X"), summary(2, "Y")])).toBe(cache);
  });

  it("system labels only for a mixed tournament; rounds without a system show nothing", () => {
    expect(roundSystemLabels([summary(1, "C", "SWISS"), summary(2, "C", "SWISS")])).toEqual({});
    expect(roundSystemLabels([summary(1, "C", "SWISS"), summary(2, "C"), summary(3, "P", "KNOCKOUT")])).toEqual({
      1: "SWISS",
      3: "KNOCKOUT",
    });
  });

  it("withRoundStatus: the same array when nothing changes, a new one with the round's status otherwise", () => {
    const rounds = [summary(1, "COMPLETED"), summary(2, "PAIRED")];
    expect(withRoundStatus(rounds, { roundNumber: 2, status: "PAIRED" })).toBe(rounds);
    expect(withRoundStatus(rounds, { roundNumber: 9, status: "PAIRED" })).toBe(rounds);
    const out = withRoundStatus(rounds, { roundNumber: 2, status: "IN_PROGRESS" });
    expect(out.map((r) => r.status)).toEqual(["COMPLETED", "IN_PROGRESS"]);
    expect(out[0]).toBe(rounds[0]);
  });

  it("chess960 banner: tournament SP, round SP, none in GAME mode or classical", () => {
    expect(chess960BannerSp({ mode: "TOURNAMENT", tournamentSp: 518 }, { chess960Sp: 1 })).toBe(518);
    expect(chess960BannerSp({ mode: "ROUND", tournamentSp: null }, { chess960Sp: 0 })).toBe(0);
    expect(chess960BannerSp({ mode: "ROUND", tournamentSp: null }, {})).toBeNull();
    expect(chess960BannerSp({ mode: "GAME", tournamentSp: 5 }, { chess960Sp: 5 })).toBeNull();
    expect(chess960BannerSp(null, { chess960Sp: 5 })).toBeNull();
    expect(chess960BannerSp({ mode: "TOURNAMENT", tournamentSp: 5 }, null)).toBeNull();
  });
});

describe("knockout result entry ledger", () => {
  const data = (r1: string, r2 = "NOT_PLAYED") => [
    { roundId: "R1", pairings: [{ id: "g1", result: r1 }, { id: "g2", result: r2 }] },
    { roundId: "R2", pairings: [{ id: "g1", result: r1 }] },
  ];

  it("one failed entry rolls the game back to what it showed", () => {
    const ledger: KoResultLedger = new Map();
    const base = beginKoResultEntry(ledger, "g1", "NOT_PLAYED");
    expect(base).toBe("NOT_PLAYED");
    const back = settleKoResultEntry(ledger, "g1", null);
    expect(back).toBe("NOT_PLAYED");
    expect(ledger.size).toBe(0);
  });

  it("two stacked entries that both fail end at the server value", () => {
    const ledger: KoResultLedger = new Map();
    beginKoResultEntry(ledger, "g1", "NOT_PLAYED");
    expect(beginKoResultEntry(ledger, "g1", "WHITE_WIN")).toBe("NOT_PLAYED");
    expect(settleKoResultEntry(ledger, "g1", null)).toBe("NOT_PLAYED");
    expect(settleKoResultEntry(ledger, "g1", null)).toBe("NOT_PLAYED");
    expect(ledger.has("g1")).toBe(false);
  });

  it("the first entry saved, the second failed: back to the saved value", () => {
    const ledger: KoResultLedger = new Map();
    beginKoResultEntry(ledger, "g1", "NOT_PLAYED");
    beginKoResultEntry(ledger, "g1", "WHITE_WIN");
    expect(settleKoResultEntry(ledger, "g1", "WHITE_WIN")).toBe("WHITE_WIN");
    expect(settleKoResultEntry(ledger, "g1", null)).toBe("WHITE_WIN");
  });

  it("rollback touches only that game of that round, and only while it shows the optimistic value", () => {
    const all = data("DRAW", "BLACK_WIN");
    const out = rollbackKnockoutResult(all, "R1", "g1", "DRAW", "NOT_PLAYED");
    expect(out[0].pairings).toEqual([
      { id: "g1", result: "NOT_PLAYED" },
      { id: "g2", result: "BLACK_WIN" },
    ]);
    expect(out[1]).toBe(all[1]);
    // A later entry already shows another value: kept.
    const later = rollbackKnockoutResult(data("WHITE_WIN"), "R1", "g1", "DRAW", "NOT_PLAYED");
    expect(later[0].pairings[0].result).toBe("WHITE_WIN");
  });
});
